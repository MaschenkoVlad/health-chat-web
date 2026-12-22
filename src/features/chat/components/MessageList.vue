<script setup lang="ts">
import { useTemplateRef, watch, type VNode } from 'vue'
import type { ChatMessage } from '../types'
import MessageBubble from './MessageBubble.vue'

/** Stable message IDs belong to the owner; the page supplies the optional empty-state copy. */
const props = defineProps<{ messages: readonly ChatMessage[] }>()
defineSlots<{ empty?: () => VNode[] }>()
const viewport = useTemplateRef<HTMLDivElement>('viewport')
let nearBottom = true
function trackScroll() {
  const element = viewport.value
  if (element) nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 64
}
// Actual DOM timing requirement: measure only after Vue patches the displayed text.
watch(
  () =>
    props.messages.map((message) => [
      message.content,
      message.role === 'assistant' ? message.status : message.result.status,
    ]),
  () => {
    const element = viewport.value
    if (element && nearBottom) element.scrollTop = element.scrollHeight
  },
  { flush: 'post' },
)
</script>

<template>
  <div
    ref="viewport"
    class="conversation-body"
    tabindex="0"
    role="region"
    aria-label="Conversation history"
    @scroll="trackScroll"
  >
    <div v-if="messages.length === 0" class="conversation-empty">
      <slot name="empty"><p>No messages yet</p></slot>
    </div>
    <!-- The page announces concise status changes; history is available for normal reading. -->
    <ol class="message-list" aria-label="Messages">
      <MessageBubble v-for="message in messages" :key="message.id" :message="message" />
    </ol>
  </div>
</template>

<style scoped>
.conversation-body {
  max-height: 60vh;
  overflow-y: auto;
  scroll-behavior: auto;
  min-height: 18rem;
}
.conversation-empty {
  display: flex;
  min-height: 18rem;
  flex-direction: column;
  justify-content: center;
  padding: 2rem 1.5rem;
  text-align: center;
}
.message-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin: 0;
  padding: 1.5rem;
  list-style: none;
}
.message-list:empty {
  padding: 0;
}
@media (max-width: 36rem) {
  .message-list {
    padding: 1rem;
  }
  .conversation-empty,
  .conversation-body {
    min-height: 14rem;
  }
}
</style>
