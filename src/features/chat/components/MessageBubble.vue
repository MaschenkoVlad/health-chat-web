<script setup lang="ts">
import { computed } from 'vue'
import { renderAssistantMarkdown } from '../markdown'
import type { ChatMessage, ChatOutcome } from '../types'

// Record makes adding a new server outcome a compile-time obligation for the UI.
const outcomeLabels: Record<ChatOutcome, string> = {
  answer: 'Answer',
  refusal: 'Scope guidance',
  clarification: 'Clarification',
  safety: 'Safety guidance',
}

/** Only assistant content passes through the sanitized HTML boundary. */
const props = defineProps<{ message: ChatMessage }>()
const safeHtml = computed(() =>
  props.message.role === 'assistant' ? renderAssistantMarkdown(props.message.content) : '',
)
</script>

<template>
  <li class="message" :class="{ 'message-user': message.role === 'user' }">
    <p class="message-author">
      {{ message.role === 'user' ? 'You' : `Assistant · ${message.modelLabel}` }}
    </p>
    <p
      v-if="message.role === 'assistant' && message.status === 'completed'"
      class="outcome-label"
      :class="{ 'outcome-safety': message.outcome === 'safety' }"
    >
      {{ outcomeLabels[message.outcome] }}
    </p>
    <p v-if="message.role === 'user'" class="message-content">{{ message.content }}</p>
    <template v-else>
      <div v-if="message.content" class="message-content markdown" v-html="safeHtml"></div>
      <p v-if="message.status !== 'completed'" class="delivery-label">
        {{
          message.status === 'waiting'
            ? 'Waiting for a reviewed response…'
            : message.status === 'delivering'
              ? 'Delivering reviewed response…'
              : message.content
                ? 'Incomplete response — excluded from future context.'
                : message.status === 'cancelled'
                  ? 'Stopped before any response text arrived.'
                  : 'No response received.'
        }}
      </p>
    </template>
    <p v-if="message.role === 'user' && message.result.status === 'failed'" class="turn-error">
      Response failed. {{ message.result.error.message }} Send a new message to try again; it may
      use additional quota.
    </p>
    <time class="message-time" :datetime="message.createdAt">
      {{
        new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }}
    </time>
  </li>
</template>

<style scoped>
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
.markdown {
  white-space: normal;
}
.markdown :deep(pre) {
  max-width: 100%;
  overflow-x: auto;
  white-space: pre;
}
.markdown :deep(code) {
  font-family: monospace;
}
.markdown :deep(a) {
  color: #176850;
  text-decoration: underline;
}
.markdown :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
}
.delivery-label {
  color: #50645e;
  font-size: 0.875rem;
}
.message-time {
  color: #50645e;
  font-size: 0.75rem;
}
.outcome-label {
  margin: 0.25rem 0;
  color: #50645e;
  font-size: 0.875rem;
}
.outcome-safety {
  font-weight: 700;
  color: #694600;
}
.turn-error {
  padding: 0.75rem;
  border-left: 3px solid #a12d25;
  color: #a12d25;
  background: #fff;
}
@media (max-width: 36rem) {
  .message {
    max-width: 100%;
  }
}
</style>
