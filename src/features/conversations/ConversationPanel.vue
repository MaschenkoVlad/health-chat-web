<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Summary } from './conversations.api'
const props = defineProps<{
  items: readonly Summary[]
  active: Summary | null
  disabled: boolean
  reading: boolean
  revisionReady: boolean
  loading: boolean
  more: boolean
}>()
const emit = defineEmits<{
  select: [item: Summary]
  create: []
  rename: [title: string]
  delete: []
  more: []
  reload: []
}>()
const editing = ref(false)
const deleting = ref(false)
const title = ref('')
const validTitle = computed(() => title.value.trim().length > 0 && title.value.trim().length <= 100)
function startRename() {
  if (!props.active) return
  editing.value = true
  title.value = props.active.title
  deleting.value = false
}
function startDelete() {
  deleting.value = true
  editing.value = false
}
watch(
  () => props.active,
  () => {
    editing.value = false
    deleting.value = false
  },
)
</script>
<template>
  <section class="saved-panel" aria-label="Saved conversations">
    <button type="button" :disabled="disabled || reading" @click="emit('create')">New chat</button>
    <button type="button" :disabled="loading || disabled" @click="emit('reload')">
      Reload chats
    </button>
    <p v-if="loading" role="status">Loading conversations…</p>
    <p v-else-if="!items.length">No saved conversations. Choose New chat to create one.</p>
    <ul>
      <li v-for="item in items" :key="item.id">
        <button
          type="button"
          :aria-current="item.id === active?.id ? 'true' : undefined"
          :disabled="disabled"
          @click="emit('select', item)"
        >
          {{ item.title }}
        </button>
      </li>
    </ul>
    <button v-if="more" type="button" :disabled="loading || disabled" @click="emit('more')">
      More conversations
    </button>
    <template v-if="active">
      <button type="button" :disabled="disabled || reading" @click="startRename">
        Rename chat
      </button>
      <button type="button" :disabled="disabled || reading" @click="startDelete">
        Delete saved chat
      </button>
      <form
        v-if="editing"
        aria-label="Rename conversation"
        @submit.prevent="validTitle && emit('rename', title.trim())"
      >
        <label for="chat-title">Conversation title (1–100 characters)</label>
        <input id="chat-title" v-model="title" :aria-invalid="!validTitle" :disabled="disabled" />
        <button type="submit" :disabled="disabled || reading || !revisionReady || !validTitle">
          Save title
        </button>
        <button type="button" @click="editing = false">Cancel rename</button>
      </form>
      <div v-if="deleting" role="group" aria-label="Confirm deletion">
        <p>Permanently delete “{{ active.title }}” and its saved messages from the server?</p>
        <button type="button" :disabled="disabled || reading" @click="emit('delete')">
          Confirm permanent deletion
        </button>
        <button type="button" @click="deleting = false">Cancel deletion</button>
      </div>
    </template>
    <p v-if="disabled">
      Stop generation and resolve or dismiss incomplete attempts before changing chats.
    </p>
  </section>
</template>
<style scoped>
.saved-panel {
  padding: 1rem;
  border-bottom: 1px solid #d4e1db;
  overflow-wrap: anywhere;
}
ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding: 0;
  list-style: none;
  max-height: 12rem;
  overflow-y: auto;
}
button {
  min-height: 2.75rem;
  max-width: 100%;
  overflow-wrap: anywhere;
  padding: 0.5rem 0.75rem;
  margin: 0.2rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  background: #edf3f0;
  color: #203b34;
  cursor: pointer;
}
[aria-current='true'] {
  border: 2px solid #176850;
  font-weight: 700;
}
form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
input {
  max-width: 100%;
  min-width: 0;
}
</style>
