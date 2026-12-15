import { computed, onMounted, onScopeDispose, readonly, ref } from 'vue'
import { chatApi, toChatError, type ChatApiError } from '../api/chat.api'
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
  const isPending = ref(false)
  const catalogError = ref<ChatApiError | null>(null)
  const error = ref<ChatApiError | null>(null)
  const isOffline = ref(false)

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

  function appendMessage(role: ChatMessage['role'], content: string, modelLabel?: string) {
    messages.value.push({
      id: crypto.randomUUID(),
      role,
      content,
      createdAt: new Date().toISOString(),
      modelLabel,
    })
  }

  /** Accept synchronously once; a later fresh submission is a new generation, never a retry. */
  async function sendMessage() {
    const model = selectedModel.value
    if (disposed || !canSend.value || !model) return
    const message = draft.value.trim()
    const modelId = model.id
    const modelLabel = model.label
    const request = new AbortController()
    generationRequest = request
    isPending.value = true
    error.value = null
    appendMessage('user', message)
    draft.value = ''

    try {
      const answer = await api.sendMessage({ message, modelId }, request.signal)
      if (generationRequest === request) appendMessage('assistant', answer, modelLabel)
    } catch (failure) {
      if (generationRequest === request) error.value = toChatError(failure)
    } finally {
      if (generationRequest === request) {
        generationRequest = undefined
        isPending.value = false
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
    error.value = null
    isPending.value = false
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
    isLoadingModels: readonly(isLoadingModels),
    isPending: readonly(isPending),
    catalogError: readonly(catalogError),
    error: readonly(error),
    isOffline: readonly(isOffline),
    loadModels,
    sendMessage,
    clearChat,
  }
}
