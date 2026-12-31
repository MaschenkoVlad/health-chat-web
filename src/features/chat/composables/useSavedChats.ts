import { computed, onScopeDispose, readonly, ref } from 'vue'
import {
  createConversationsApi,
  conversationPath,
  type Summary,
  type SavedTurn,
} from '@/features/conversations/conversations.api'
import { HttpError, type Authorize } from '@/shared/api/http'
import { deliverMessage, ChatApiError } from '../api/chat.api'
import type { ChatMessage, ChatSubmission, MessageRequest } from '../types'
import type { useChat } from './useChat'

type Chat = ReturnType<typeof useChat>
/** Coordinates saved metadata with the existing chat's sole message owner.
 * Each read has an identity guard; switching invalidates before aborting, including finally.
 * A missing clientTurnId is inconclusive, so incomplete attempts survive page reloads.
 * @see docs/api/accounts-and-conversations.md
 */
export function useSavedChats(authorize: Authorize, chat: Chat) {
  const api = createConversationsApi(authorize)
  const summaries = ref<Summary[]>([])
  const active = ref<Summary | null>(null)
  const cursor = ref<string | null>(null)
  const olderTurnsBefore = ref<number | null>(null)
  const loadingList = ref(false)
  const loadingTurns = ref(false)
  const mutating = ref(false)
  const error = ref('')
  const listError = ref('')
  const needsReload = ref(false)
  const missingIds = new Set<string>()
  let savedChatsVersion = 0
  let isDisposed = false
  let listRequest: AbortController | undefined
  let turnRequest: AbortController | undefined
  let mutationRequest: AbortController | undefined
  const unresolved = computed(() =>
    chat.messages.value.some(
      (m) => m.role === 'user' && (m.result.status === 'failed' || m.result.status === 'cancelled'),
    ),
  )
  const blocked = computed(() => chat.isPending.value || mutating.value || loadingTurns.value)
  const canSend = computed(() => !!active.value && !blocked.value && !needsReload.value)
  const canNavigate = computed(() => !chat.isPending.value && !mutating.value && !unresolved.value)

  function reset() {
    savedChatsVersion++
    listRequest?.abort()
    turnRequest?.abort()
    mutationRequest?.abort()
    listRequest = undefined
    turnRequest = undefined
    mutationRequest = undefined
    missingIds.clear()
    summaries.value = []
    active.value = null
    cursor.value = null
    olderTurnsBefore.value = null
    loadingList.value = false
    loadingTurns.value = false
    mutating.value = false
    error.value = ''
    listError.value = ''
    needsReload.value = false
    chat.clearChat()
  }
  async function loadList(more = false) {
    if (isDisposed || (more && !cursor.value)) return
    listRequest?.abort()
    const request = new AbortController()
    listRequest = request
    loadingList.value = true
    listError.value = ''
    try {
      const page = await api.list(request.signal, more ? (cursor.value ?? undefined) : undefined)
      if (listRequest !== request) return
      const merged = new Map((more ? summaries.value : []).map((s) => [s.id, s]))
      for (const item of page.items) {
        if (missingIds.has(item.id)) continue
        const old = merged.get(item.id)
        if (!old || item.revision >= old.revision) merged.set(item.id, item)
      }
      summaries.value = [...merged.values()].sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
      )
      cursor.value = page.nextCursor
      if (!active.value && summaries.value[0]) await select(summaries.value[0])
    } catch (failure) {
      if (listRequest === request) listError.value = safeError(failure)
    } finally {
      if (listRequest === request) {
        listRequest = undefined
        loadingList.value = false
      }
    }
  }
  function safeError(failure: unknown) {
    return failure instanceof HttpError || failure instanceof ChatApiError
      ? failure.message
      : new HttpError(0).message
  }
  function display(turn: SavedTurn): ChatMessage[] {
    const metadata = {
      turnId: turn.clientTurnId,
      createdAt: turn.createdAt,
      modelLabel: turn.modelId,
      sequence: turn.sequence,
    }
    return [
      {
        ...metadata,
        id: turn.clientTurnId,
        role: 'user',
        modelId: turn.modelId,
        content: turn.message,
        result: { status: 'completed' },
      },
      {
        ...metadata,
        id: `${turn.clientTurnId}-answer`,
        role: 'assistant',
        content: turn.answer,
        status: 'completed',
        outcome: turn.outcome,
      },
    ]
  }
  async function loadTurns(older = false) {
    const selected = active.value
    if (
      !selected ||
      isDisposed ||
      chat.isPending.value ||
      (older && olderTurnsBefore.value === null)
    )
      return
    turnRequest?.abort()
    const request = new AbortController()
    turnRequest = request
    loadingTurns.value = true
    if (!older) error.value = ''
    try {
      const page = await api.load(
        selected.id,
        request.signal,
        older ? (olderTurnsBefore.value ?? undefined) : undefined,
      )
      if (turnRequest !== request || active.value?.id !== selected.id) return
      if (page.conversation.revision < active.value.revision) {
        needsReload.value = true
        error.value = 'The server returned an older revision. Reload before sending.'
        return
      }
      active.value = page.conversation
      const ids = new Set(page.turns.map((t) => t.clientTurnId))
      const combined = [
        ...chat.messages.value.filter((m) => !ids.has(m.turnId)),
        ...page.turns.flatMap(display),
      ]
      combined.sort(
        (a, b) =>
          (a.sequence ?? Infinity) - (b.sequence ?? Infinity) ||
          a.createdAt.localeCompare(b.createdAt) ||
          (a.turnId === b.turnId ? (a.role === 'user' ? -1 : 1) : a.turnId.localeCompare(b.turnId)),
      )
      chat.replaceMessages(combined)
      // A latest-page reload can leave unseen turns between loaded pages. Follow its
      // cursor through that gap; revisited turns are deduplicated by clientTurnId above.
      olderTurnsBefore.value = page.nextBefore
      // An older page can carry a current revision without showing the latest changes.
      if (!older) needsReload.value = false
    } catch (failure) {
      if (turnRequest !== request) return
      error.value = safeError(failure)
      if (failure instanceof HttpError && failure.status === 404) {
        missingIds.add(selected.id)
        active.value = null
        chat.clearChat()
        olderTurnsBefore.value = null
        void loadList()
      } else if (!older) needsReload.value = true
    } finally {
      if (turnRequest === request) {
        turnRequest = undefined
        loadingTurns.value = false
      }
    }
  }
  async function select(item: Summary) {
    if (!canNavigate.value || isDisposed) return
    turnRequest?.abort()
    turnRequest = undefined
    loadingTurns.value = false
    chat.clearChat()
    active.value = item
    olderTurnsBefore.value = null
    needsReload.value = true
    await loadTurns()
  }
  async function mutate(kind: 'create' | 'rename' | 'delete', title?: string) {
    if (!canNavigate.value || loadingTurns.value || isDisposed) return
    const selected = active.value
    if (kind !== 'create' && !selected) return
    if (kind === 'rename' && (needsReload.value || !title?.trim() || title.trim().length > 100))
      return
    const request = new AbortController()
    mutationRequest = request
    mutating.value = true
    error.value = ''
    try {
      if (kind === 'create') {
        const created = await api.create(request.signal)
        if (mutationRequest !== request) return
        chat.clearChat()
        active.value = created
        olderTurnsBefore.value = null
        needsReload.value = false
      } else if (kind === 'rename' && selected && title) {
        const renamed = await api.rename(selected.id, title, selected.revision, request.signal)
        if (mutationRequest !== request) return
        active.value = renamed
      } else if (selected) {
        await api.remove(selected.id, request.signal)
        if (mutationRequest !== request) return
        chat.clearChat()
        active.value = null
        olderTurnsBefore.value = null
        needsReload.value = false
        summaries.value = summaries.value.filter((item) => item.id !== selected.id)
      }
    } catch (failure) {
      if (mutationRequest !== request) return
      error.value = safeError(failure)
      if (failure instanceof HttpError && failure.status === 404) {
        if (selected) missingIds.add(selected.id)
        chat.clearChat()
        active.value = null
        olderTurnsBefore.value = null
      } else if (failure instanceof HttpError && failure.status === 409) {
        await loadTurns()
        if (mutationRequest === request)
          error.value =
            active.value?.id === selected?.id && !needsReload.value
              ? 'The conversation changed. The latest version was loaded; review it before retrying.'
              : 'The conversation changed, but its latest version could not be loaded. Reload before retrying.'
      }
    } finally {
      if (mutationRequest === request) {
        mutationRequest = undefined
        mutating.value = false
        await loadList()
      }
    }
  }
  /** Captures revision/model/message/turn ID synchronously, before the optimistic pair exists. */
  function submission(request: MessageRequest, clientTurnId: string): ChatSubmission | undefined {
    if (!canSend.value || !active.value) return
    const selected = active.value
    const capturedSavedChatsVersion = savedChatsVersion
    const body = {
      message: request.message,
      modelId: request.modelId,
      clientTurnId,
      expectedRevision: selected.revision,
    }
    const current = () =>
      !isDisposed &&
      capturedSavedChatsVersion === savedChatsVersion &&
      active.value?.id === selected.id
    return {
      send: (signal, onEvent) =>
        authorize('POST', signal, async (token, authorizedSignal) => {
          if (!current()) throw new HttpError(401)
          try {
            return await deliverMessage(
              `${conversationPath(selected.id)}/messages`,
              body,
              body.modelId,
              authorizedSignal,
              onEvent,
              token,
            )
          } catch (failure) {
            if (failure instanceof ChatApiError && failure.status === 401) throw new HttpError(401)
            throw failure
          }
        }),
      settled(completed) {
        if (!current()) return
        if (completed) active.value = { ...selected, revision: selected.revision + 1 }
        needsReload.value = true
        void loadTurns().then(() => {
          if (current()) void loadList()
        })
      },
    }
  }
  function dismissIncomplete() {
    if (blocked.value) return
    const ids = new Set(
      chat.messages.value
        .filter((m) => m.role === 'user' && m.result.status !== 'completed')
        .map((m) => m.turnId),
    )
    chat.replaceMessages(chat.messages.value.filter((m) => !ids.has(m.turnId)))
  }
  onScopeDispose(() => {
    isDisposed = true
    reset()
  })
  return {
    summaries: readonly(summaries),
    active: readonly(active),
    cursor: readonly(cursor),
    olderTurnsBefore: readonly(olderTurnsBefore),
    loadingList: readonly(loadingList),
    loadingTurns: readonly(loadingTurns),
    mutating: readonly(mutating),
    error: computed(() => error.value || listError.value),
    needsReload: readonly(needsReload),
    unresolved,
    canSend,
    canNavigate,
    loadList,
    loadTurns,
    select,
    mutate,
    reset,
    submission,
    dismissIncomplete,
  }
}
