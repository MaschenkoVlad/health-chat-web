<script setup lang="ts">
import type { VNode } from 'vue'
import type { ChatMessage } from '../types'
import MessageBubble from './MessageBubble.vue'

/** Stable message IDs belong to the owner; the page supplies the optional empty-state copy. */
defineProps<{ messages: readonly ChatMessage[] }>()
defineSlots<{ empty?: () => VNode[] }>()
</script>

<template>
  <div class="conversation-body">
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
