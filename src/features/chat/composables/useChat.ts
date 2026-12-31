import { computed, onMounted, onScopeDispose, readonly, ref } from 'vue'
import { chatApi, toChatError, type ChatApiError } from '../api/chat.api'
import { buildConversationContext } from '../conversation-context'
import {
  MAX_MESSAGE_LENGTH,
  type ChatApi,
  type ChatOptions,
  type ChatMessage,
  type ModelCatalog,
  type TurnResult,
  type ChatOutcome,
} from '../types'

/**
 * One memory-only display history per invocation (guest or selected saved chat), called synchronously in setup.
 * Owns catalog/generation lifetimes independently; disposal invalidates before aborting.
 * Only draft and selectedModelId are writable by the page; other state changes via actions.
 * @see docs/learning/vue-composables.md
 */
export function useChat(api: ChatApi = chatApi, options: ChatOptions = {}) {
  const draft = ref('')
  const messages = ref<ChatMessage[]>([])
  const catalog = ref<ModelCatalog | null>(null)
  const selectedModelId = ref('')
  const isLoadingModels = ref(false)
  const catalogError = ref<ChatApiError | null>(null)
  const isOffline = ref(false)

  const lastMessage = computed(() => messages.value[messages.value.length - 1])
  const lastUser = computed(() => {
    const user = messages.value[messages.value.length - 2]
    return user?.role === 'user' ? user : undefined
  })
  const isPending = computed(() => lastUser.value?.result.status === 'pending')
  const isDelivering = computed(
    () => lastMessage.value?.role === 'assistant' && lastMessage.value.status === 'delivering',
  )
  const isCancelled = computed(() => lastUser.value?.result.status === 'cancelled')
  const error = computed(() => {
    const result = lastUser.value?.result
    return result?.status === 'failed' ? result.error : null
  })
  const isEmpty = computed(() => messages.value.length === 0)
  const canClear = computed(() => !isEmpty.value || draft.value.length > 0)
  const context = computed(() =>
    options.useGuestContext?.() === false ? [] : buildConversationContext(messages.value),
  )
  const contextPairCount = computed(() => context.value.length / 2)

  const models = computed(() => catalog.value?.models ?? [])
  const hasCatalog = computed(() => catalog.value !== null)
  const selectedModel = computed(() =>
    models.value.find((model) => model.id === selectedModelId.value),
  )
  const canUseModel = computed(
    () => !isLoadingModels.value && !catalogError.value && !!selectedModel.value,
  )
  const canSend = computed(
    () =>
      (options.canSend?.() ?? true) &&
      canUseModel.value &&
      !isPending.value &&
      draft.value.trim().length > 0 &&
      draft.value.length <= MAX_MESSAGE_LENGTH,
  )

  let catalogRequest: AbortController | undefined
  let generationRequest: { controller: AbortController; stop: () => void } | undefined
  let isDisposed = false

  /** Refresh manually; preserve a still-configured selection, otherwise use the valid default. */
  async function loadModels() {
    if (isDisposed || isPending.value) return
    const previous = catalogRequest
    const request = new AbortController()
    catalogRequest = request
    previous?.abort()
    isLoadingModels.value = true
    catalogError.value = null

    try {
      const next = await api.loadModels(request.signal)
      if (catalogRequest !== request) return
      catalog.value = next
      if (!next.models.some((model) => model.id === selectedModelId.value)) {
        selectedModelId.value = next.defaultModelId ?? ''
      }
    } catch (failure) {
      if (catalogRequest === request) catalogError.value = toChatError(failure)
    } finally {
      if (catalogRequest === request) {
        catalogRequest = undefined
        isLoadingModels.value = false
      }
    }
  }

  /**
   * Snapshot context/model before append. A request-local string batches deltas into one
   * reactive write per animation frame. Terminal/stop flushes immediately, even in background
   * tabs where RAF may pause. Identity guards cover callbacks, promise completion and finally.
   * @see docs/learning/vue-reactivity.md
   */
  async function sendMessage() {
    const model = selectedModel.value
    if (isDisposed || !canSend.value || !model) return
    const message = draft.value.trim()
    const modelId = model.id
    const modelLabel = model.label
    const history = context.value.map(({ role, content }) => ({ role, content }))
    const turnId = crypto.randomUUID()
    const submission = options.submission?.({ message, modelId, history }, turnId)
    if (options.submission && !submission) return
    const controller = new AbortController()
    let text = ''
    let cancelFrame: (() => void) | undefined
    const userIndex = messages.value.length
    const assistantIndex = userIndex + 1
    const request = { controller, stop }
    generationRequest = request
    const metadata = { turnId, modelLabel, createdAt: new Date().toISOString() }
    messages.value.push(
      {
        ...metadata,
        id: turnId,
        role: 'user',
        content: message,
        modelId,
        result: { status: 'pending' },
      },
      { ...metadata, id: crypto.randomUUID(), role: 'assistant', content: '', status: 'waiting' },
    )
    draft.value = ''

    function flush() {
      cancelFrame?.()
      cancelFrame = undefined
      if (generationRequest !== request) return
      const assistant = messages.value[assistantIndex]
      if (
        assistant?.role === 'assistant' &&
        assistant.turnId === turnId &&
        assistant.content !== text
      ) {
        messages.value[assistantIndex] = { ...assistant, content: text }
      }
    }
    function scheduleFlush() {
      if (cancelFrame) return
      if (typeof requestAnimationFrame === 'function') {
        const frame = requestAnimationFrame(flush)
        cancelFrame = () => cancelAnimationFrame(frame)
      } else {
        const timer = setTimeout(flush, 16)
        cancelFrame = () => clearTimeout(timer)
      }
    }
    function finish(result: TurnResult, outcome?: ChatOutcome) {
      flush()
      if (generationRequest !== request) return
      const user = messages.value[userIndex]
      const assistant = messages.value[assistantIndex]
      if (
        user?.role !== 'user' ||
        user.turnId !== turnId ||
        assistant?.role !== 'assistant' ||
        assistant.turnId !== turnId
      )
        return
      messages.value[userIndex] = { ...user, result }
      if (result.status === 'completed' && outcome) {
        messages.value[assistantIndex] = { ...assistant, status: 'completed', outcome }
      } else if (result.status === 'failed' || result.status === 'cancelled') {
        messages.value[assistantIndex] = { ...assistant, status: result.status, outcome: undefined }
      }
    }
    function stop() {
      if (generationRequest !== request) return
      finish({ status: 'cancelled' })
      generationRequest = undefined
      controller.abort()
      submission?.settled(false)
    }
    let completed = false
    try {
      const deliver =
        submission?.send ??
        ((signal, onEvent) => api.streamMessage({ message, modelId, history }, signal, onEvent))
      const response = await deliver(controller.signal, (event) => {
        if (generationRequest !== request || controller.signal.aborted) return
        const assistant = messages.value[assistantIndex]
        if (assistant?.role !== 'assistant' || assistant.turnId !== turnId) return
        if (event.type === 'start') {
          messages.value[assistantIndex] = {
            ...assistant,
            status: 'delivering',
            outcome: undefined,
          }
        } else {
          text += event.text
          scheduleFlush()
        }
      })
      if (generationRequest !== request) return
      text = response.answer
      finish({ status: 'completed' }, response.outcome)
      completed = true
    } catch (failure) {
      if (generationRequest !== request) return
      const error = toChatError(failure)
      finish(error.kind === 'aborted' ? { status: 'cancelled' } : { status: 'failed', error })
    } finally {
      cancelFrame?.()
      if (generationRequest === request) {
        generationRequest = undefined
        submission?.settled(completed)
      }
    }
  }

  /** Flush reviewed partial text and invalidate synchronously; a fresh explicit send is allowed. */
  function stopGeneration() {
    generationRequest?.stop()
  }

  function cancelRequests() {
    const catalogToAbort = catalogRequest
    catalogRequest = undefined
    stopGeneration()
    catalogToAbort?.abort()
  }

  /** Clear dialogue and invalidate both requests; keep the last catalog/selection for reuse. */
  function clearChat() {
    if (isDisposed) return
    cancelRequests()
    messages.value = []
    draft.value = ''
    isLoadingModels.value = false
  }

  function updateConnectivityHint() {
    isOffline.value = !navigator.onLine
  }

  onMounted(() => {
    updateConnectivityHint()
    window.addEventListener('online', updateConnectivityHint)
    window.addEventListener('offline', updateConnectivityHint)
    void loadModels()
  })
  onScopeDispose(() => {
    isDisposed = true
    cancelRequests()
    window.removeEventListener('online', updateConnectivityHint)
    window.removeEventListener('offline', updateConnectivityHint)
  })

  return {
    draft,
    selectedModelId,
    messages: readonly(messages),
    models,
    hasCatalog,
    canUseModel,
    canSend,
    isEmpty,
    canClear,
    context: readonly(context),
    contextPairCount,
    isLoadingModels: readonly(isLoadingModels),
    isPending,
    isDelivering,
    isCancelled,
    catalogError: readonly(catalogError),
    error: readonly(error),
    isOffline: readonly(isOffline),
    loadModels,
    sendMessage,
    clearChat,
    stopGeneration,
    /** Saved-chat coordinator merges validated pages here; this remains the only message owner. */
    replaceMessages(next: readonly ChatMessage[]) {
      if (!isPending.value) messages.value = [...next]
    },
  }
}
