<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { MOCK_ERROR_COMMAND, requestMockReply } from '@/features/chat/mocks/mock-reply'

/** Runtime-only display record, not a backend DTO. See docs/features/chat.md. */
interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
}

const MAX_MESSAGE_LENGTH = 2_000
const draft = ref('')
const messages = ref<ChatMessage[]>([])
const isPending = ref(false)
const error = ref<string | null>(null)
const isComposing = ref(false)

const characterCount = computed(() => draft.value.length)
const isOverLimit = computed(() => characterCount.value > MAX_MESSAGE_LENGTH)
const canSend = computed(
  () =>
    !isPending.value && !isComposing.value && !isOverLimit.value && draft.value.trim().length > 0,
)

// This handle is not rendered; it identifies the one request owned by this page instance.
let activeRequest: AbortController | undefined

function appendMessage(role: ChatMessage['role'], content: string) {
  messages.value.push({
    id: crypto.randomUUID(),
    role,
    content,
    createdAt: new Date().toISOString(),
  })
}

/** Accept once, then ignore every completion whose owner was cleared or unmounted. */
async function sendMessage() {
  if (!canSend.value) return

  const content = draft.value.trim()
  const request = new AbortController()
  activeRequest = request
  isPending.value = true
  error.value = null
  appendMessage('user', content)
  draft.value = ''

  try {
    const reply = await requestMockReply(content, request.signal)
    if (activeRequest !== request) return
    appendMessage('assistant', reply)
  } catch {
    if (activeRequest !== request) return
    error.value =
      'The simulated reply failed. Your messages are still here. Send a new message to try again.'
  } finally {
    // An old request must not reset the pending state of a newer one, even on rejection.
    if (activeRequest === request) {
      activeRequest = undefined
      isPending.value = false
    }
  }
}

function handleEnter(event: KeyboardEvent) {
  // Some IMEs report the final confirmation key as 229 after compositionend.
  if (event.shiftKey || event.isComposing || isComposing.value || event.keyCode === 229) return
  event.preventDefault()
  if (!event.repeat) void sendMessage()
}

function cancelPendingReply() {
  const request = activeRequest
  activeRequest = undefined
  request?.abort()
}

function clearChat() {
  cancelPendingReply()
  messages.value = []
  draft.value = ''
  error.value = null
  isPending.value = false
  isComposing.value = false
}

onUnmounted(cancelPendingReply)
</script>

<template>
  <main class="chat-page">
    <header class="page-header">
      <h1 class="page-title">Health &amp; Beauty AI Assistant</h1>
      <p class="page-description">
        General information about health, skincare, beauty, nutrition, sleep and everyday wellbeing.
      </p>
    </header>

    <section class="chat-shell" aria-labelledby="conversation-heading">
      <header class="conversation-header">
        <h2 id="conversation-heading" class="conversation-heading">Conversation</h2>
        <p class="connection-label">Simulated replies · No LLM</p>
        <button
          class="clear-button"
          type="button"
          :disabled="messages.length === 0 && draft.length === 0"
          @click="clearChat"
        >
          Clear chat
        </button>
      </header>

      <div class="conversation-body">
        <div v-if="messages.length === 0" class="conversation-empty">
          <p class="empty-title">No messages yet</p>
          <p class="empty-description">Try “sleep” or “skincare” to explore a fictional sample.</p>
        </div>
        <ol
          v-else
          class="message-list"
          aria-label="Messages"
          aria-live="polite"
          aria-relevant="additions"
        >
          <li
            v-for="message in messages"
            :key="message.id"
            class="message"
            :class="{ 'message-user': message.role === 'user' }"
          >
            <p class="message-author">
              {{ message.role === 'user' ? 'You' : 'Assistant · Simulated' }}
            </p>
            <p class="message-content">{{ message.content }}</p>
            <time class="message-time" :datetime="message.createdAt">
              {{
                new Date(message.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              }}
            </time>
          </li>
        </ol>
      </div>

      <div class="reply-status" role="status" aria-live="polite" aria-atomic="true">
        <p v-if="isPending">Preparing a simulated reply…</p>
        <p v-else-if="error" class="error-text">{{ error }}</p>
        <p v-else>Temporary guest chat. Clearing or reloading removes all messages.</p>
      </div>

      <form class="composer" aria-label="Message composer" @submit.prevent="sendMessage">
        <label class="message-label" for="message">Message</label>
        <textarea
          id="message"
          v-model="draft"
          name="message"
          class="message-input"
          rows="3"
          placeholder="Write a message…"
          aria-describedby="composer-hint character-count length-error mock-hint"
          :aria-invalid="isOverLimit"
          @keydown.enter="handleEnter"
          @compositionstart="isComposing = true"
          @compositionend="isComposing = false"
        ></textarea>
        <div class="composer-footer">
          <div class="composer-help">
            <p id="composer-hint">Enter to send · Shift+Enter for a new line</p>
            <p id="character-count" :class="{ 'error-text': isOverLimit }">
              {{ characterCount }} / {{ MAX_MESSAGE_LENGTH }} characters
            </p>
          </div>
          <button class="send-button" type="submit" :disabled="!canSend">Send</button>
        </div>
        <p id="length-error" class="error-text" aria-live="polite">
          <template v-if="isOverLimit">Message is too long. Use at most 2,000 characters.</template>
        </p>
        <p id="mock-hint" class="mock-hint">
          Demo: send {{ MOCK_ERROR_COMMAND }} to try the recoverable error state.
        </p>
      </form>
    </section>

    <p class="information-note">For general information only. Not for diagnosis or treatment.</p>
  </main>
</template>

<style scoped>
.chat-page {
  width: min(100% - 2rem, 54rem);
  margin-inline: auto;
  padding-block: clamp(2rem, 6vw, 4rem) 2rem;
}

.page-header {
  margin-bottom: 2rem;
}

.page-title {
  margin: 0;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  line-height: 1.2;
  letter-spacing: -0.035em;
}

.page-description {
  max-width: 64ch;
  margin: 1rem 0 0;
  color: #50645e;
}

.chat-shell {
  overflow: hidden;
  border: 1px solid #d4e1db;
  border-radius: 1rem;
  background: #fff;
}

.conversation-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid #e1e9e5;
}

.conversation-heading {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.connection-label {
  margin: 0;
  padding: 0.25rem 0.75rem;
  border-radius: 2rem;
  color: #50645e;
  background: #edf3f0;
  font-size: 0.875rem;
}

.conversation-empty {
  display: flex;
  min-height: 18rem;
  flex-direction: column;
  justify-content: center;
  padding: 2rem 1.5rem;
  text-align: center;
}

.conversation-body {
  min-height: 18rem;
}

.message-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin: 0;
  padding: 1.5rem;
  list-style: none;
}

.message {
  width: fit-content;
  max-width: 90%;
  padding: 0.75rem 1rem;
  border-radius: 0.75rem;
  background: #f0f4f2;
  overflow-wrap: anywhere;
}

.message-user {
  align-self: flex-end;
  background: #e0f0e9;
}

.message-author {
  margin: 0;
  font-size: 0.875rem;
  font-weight: 600;
}

.message-content {
  margin: 0.25rem 0;
  white-space: pre-wrap;
}

.message-time {
  color: #50645e;
  font-size: 0.75rem;
}

.reply-status {
  padding: 0 1.5rem 1rem;
  color: #50645e;
  font-size: 0.875rem;
}

.reply-status p {
  margin: 0;
}

.empty-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
}

.empty-description {
  margin: 0.5rem 0 0;
  color: #50645e;
}

.composer {
  padding: 1.5rem;
  border-top: 1px solid #e1e9e5;
}

.message-label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 600;
}

.message-input {
  display: block;
  width: 100%;
  padding: 0.75rem 1rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  resize: vertical;
}

.message-input[aria-invalid='true'] {
  border-color: #a12d25;
}

.message-input::placeholder {
  color: #5c6d65;
  opacity: 1;
}

.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1rem;
}

.composer-help,
.mock-hint {
  color: #50645e;
  font-size: 0.875rem;
}

.composer-help p {
  margin: 0;
}

.error-text {
  color: #a12d25;
}

#length-error:empty {
  margin: 0;
}

.mock-hint {
  margin: 0.75rem 0 0;
}

.send-button,
.clear-button {
  min-height: 2.75rem;
  padding: 0.5rem 1.5rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  font-weight: 600;
  cursor: pointer;
}

.send-button {
  color: #fff;
  background: #176850;
}

.send-button:hover:not(:disabled) {
  background: #10533f;
}

.clear-button {
  padding-inline: 0.75rem;
  color: #203b34;
  background: #fff;
}

.send-button:disabled,
.clear-button:disabled {
  color: #50645e;
  background: #e3ece7;
  cursor: not-allowed;
  opacity: 1;
}

.information-note {
  margin: 1rem 0 0;
  color: #50645e;
  font-size: 0.875rem;
  text-align: center;
}

@media (max-width: 36rem) {
  .conversation-header,
  .composer,
  .message-list {
    padding: 1rem;
  }

  .conversation-empty,
  .conversation-body {
    min-height: 14rem;
  }

  .message {
    max-width: 100%;
  }

  .composer-footer {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
