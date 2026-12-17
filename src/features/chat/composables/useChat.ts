import { computed, onMounted, onScopeDispose, readonly, ref } from 'vue'
import { chatApi, toChatError, type ChatApiError } from '../api/chat.api'
import { buildConversationContext } from '../conversation-context'
import { MAX_MESSAGE_LENGTH, type ChatApi, type ChatMessage, type ModelCatalog } from '../types'

/**
 * One memory-only guest conversation per invocation, called synchronously in setup.
 * Owns catalog/generation lifetimes independently; disposal invalidates before aborting.
 * Only draft and selectedModelId are writable by the page; other state changes via actions.
 * @see docs/learning/vue-composables.md
 */
export function useChat(api: ChatApi = chatApi) {
  const draft = ref('')
  const messages = ref<ChatMessage[]>([])
  const catalog = ref<ModelCatalog | null>(null)
  const selectedModelId = ref('')
  const isLoadingModels = ref(false)
  const catalogError = ref<ChatApiError | null>(null)
  const isOffline = ref(false)

  const lastMessage = computed(() => messages.value[messages.value.length - 1])
  const isPending = computed(
    () => lastMessage.value?.role === 'user' && lastMessage.value.result.status === 'pending',
  )
  const error = computed(() => {
    const last = lastMessage.value
    return last?.role === 'user' && last.result.status === 'failed' ? last.result.error : null
  })
  const isEmpty = computed(() => messages.value.length === 0)
  const canClear = computed(() => !isEmpty.value || draft.value.length > 0)
  const context = computed(() => buildConversationContext(messages.value))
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
      canUseModel.value &&
      !isPending.value &&
      draft.value.trim().length > 0 &&
      draft.value.length <= MAX_MESSAGE_LENGTH,
  )

  let catalogRequest: AbortController | undefined
  let generationRequest: AbortController | undefined
  let disposed = false

  /** Refresh manually; preserve a still-configured selection, otherwise use the valid default. */
  async function loadModels() {
    if (disposed || isPending.value) return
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
   * Captures context before appending a pending user turn; accepts synchronously once.
   * Completion checks both request identity and turn ID. Later edits/selection cannot
   * change the request, and a fresh submission never retries or duplicates an old turn.
   * @see docs/learning/conversation-context.md
   */
  async function sendMessage() {
    const model = selectedModel.value
    if (disposed || !canSend.value || !model) return
    const message = draft.value.trim()
    const modelId = model.id
    const modelLabel = model.label
    const history = context.value.map(({ role, content }) => ({ role, content }))
    const turnId = crypto.randomUUID()
    const request = new AbortController()
    generationRequest = request
    messages.value.push({
      id: turnId,
      turnId,
      role: 'user',
      content: message,
      modelId,
      modelLabel,
      createdAt: new Date().toISOString(),
      result: { status: 'pending' },
    })
    draft.value = ''

    try {
      const response = await api.sendMessage({ message, modelId, history }, request.signal)
      if (generationRequest !== request) return
      const index = messages.value.findIndex((item) => item.id === turnId)
      const user = messages.value[index]
      if (user?.role !== 'user' || user.result.status !== 'pending') return
      messages.value[index] = { ...user, result: { status: 'completed' } }
      messages.value.push({
        id: crypto.randomUUID(),
        turnId,
        role: 'assistant',
        content: response.answer,
        outcome: response.outcome,
        modelLabel,
        createdAt: new Date().toISOString(),
      })
    } catch (failure) {
      if (generationRequest !== request) return
      const index = messages.value.findIndex((item) => item.id === turnId)
      const user = messages.value[index]
      if (user?.role === 'user' && user.result.status === 'pending') {
        messages.value[index] = {
          ...user,
          result: { status: 'failed', error: toChatError(failure) },
        }
      }
    } finally {
      if (generationRequest === request) {
        generationRequest = undefined
      }
    }
  }

  function cancelRequests() {
    const catalogToAbort = catalogRequest
    const generationToAbort = generationRequest
    catalogRequest = undefined
    generationRequest = undefined
    catalogToAbort?.abort()
    generationToAbort?.abort()
  }

  /** Clear dialogue and invalidate both requests; keep the last catalog/selection for reuse. */
  function clearChat() {
    if (disposed) return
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
    disposed = true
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
    catalogError: readonly(catalogError),
    error: readonly(error),
    isOffline: readonly(isOffline),
    loadModels,
    sendMessage,
    clearChat,
  }
}
