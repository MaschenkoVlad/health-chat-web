<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'

/** Parent owns the draft; assignment emits update:modelValue, never a local draft copy. */
const draft = defineModel<string>({ required: true })
const props = defineProps<{
  pending: boolean
  disabled: boolean
  maxLength: number
}>()
const emit = defineEmits<{ submit: []; stop: [] }>()
const isComposing = ref(false)
const input = useTemplateRef<HTMLTextAreaElement>('input')
const characterCount = computed(() => draft.value.length)
const isOverLimit = computed(() => characterCount.value > props.maxLength)
const canSubmit = computed(
  () =>
    !props.pending &&
    !props.disabled &&
    !isComposing.value &&
    !isOverLimit.value &&
    draft.value.trim().length > 0,
)

function submit() {
  if (canSubmit.value) emit('submit')
}

function handleEnter(event: KeyboardEvent) {
  // Some IMEs send keyCode 229 for confirmation after compositionend.
  if (event.shiftKey || event.isComposing || isComposing.value || event.keyCode === 229) return
  event.preventDefault()
  if (!event.repeat) submit()
}

/** Return focus after the explicit Clear action; async responses never call this. */
function focus() {
  input.value?.focus()
}
defineExpose({ focus })

onMounted(() => {
  // Focus once only, and do not override focus already placed elsewhere by the user.
  if (document.activeElement === document.body) input.value?.focus()
})
</script>

<template>
  <form class="composer" aria-label="Message composer" @submit.prevent="submit">
    <label class="message-label" for="message">Message</label>
    <textarea
      id="message"
      ref="input"
      v-model="draft"
      name="message"
      class="message-input"
      rows="3"
      placeholder="Write a synthetic example…"
      aria-describedby="composer-hint character-count length-error"
      :aria-invalid="isOverLimit"
      @keydown.enter="handleEnter"
      @compositionstart="isComposing = true"
      @compositionend="isComposing = false"
    ></textarea>
    <div class="composer-footer">
      <div class="composer-help">
        <p id="composer-hint">Enter to send · Shift+Enter for a new line</p>
        <p id="character-count" :class="{ 'error-text': isOverLimit }">
          {{ characterCount }} / {{ maxLength }} characters
        </p>
      </div>
      <button class="send-button" type="submit" :disabled="!canSubmit">Send</button>
      <button v-if="pending" class="send-button stop-button" type="button" @click="emit('stop')">
        Stop generation
      </button>
    </div>
    <p id="length-error" class="error-text" aria-live="polite">
      <template v-if="isOverLimit">
        Message is too long. Use at most {{ maxLength.toLocaleString('en-US') }} characters.
      </template>
    </p>
  </form>
</template>

<style scoped>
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
.composer-help {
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
.send-button {
  min-height: 2.75rem;
  padding: 0.5rem 1.5rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  font-weight: 600;
  cursor: pointer;
  color: #fff;
  background: #176850;
}
.send-button:hover:not(:disabled) {
  background: #10533f;
}
.send-button:disabled {
  color: #50645e;
  background: #e3ece7;
  cursor: not-allowed;
  opacity: 1;
}
@media (max-width: 36rem) {
  .composer {
    padding: 1rem;
  }
  .composer-footer {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
