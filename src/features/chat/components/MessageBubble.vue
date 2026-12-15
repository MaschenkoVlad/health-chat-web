<script setup lang="ts">
import type { ChatMessage } from '../types'

/** A read-only display record; interpolation keeps user and model text inert. */
defineProps<{ message: ChatMessage }>()
</script>

<template>
  <li class="message" :class="{ 'message-user': message.role === 'user' }">
    <p class="message-author">
      {{ message.role === 'user' ? 'You' : `Assistant · ${message.modelLabel ?? 'AI'}` }}
    </p>
    <p class="message-content">{{ message.content }}</p>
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
.message-time {
  color: #50645e;
  font-size: 0.75rem;
}
@media (max-width: 36rem) {
  .message {
    max-width: 100%;
  }
}
</style>
