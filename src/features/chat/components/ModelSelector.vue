<script setup lang="ts">
import type { ChatModel } from '../types'

/** The page owns the selected backend alias; this control has no API or catalog state. */
const selectedModelId = defineModel<string>({ required: true })
defineProps<{ options: readonly ChatModel[]; disabled: boolean }>()
</script>

<template>
  <div class="model-selector">
    <label for="chat-model">Model</label>
    <select id="chat-model" v-model="selectedModelId" :disabled="disabled || options.length === 0">
      <option v-if="!selectedModelId" disabled value="">No model selected</option>
      <option v-for="model in options" :key="model.id" :value="model.id">
        {{ model.label }} · {{ model.provider }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.model-selector {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
}
label {
  font-weight: 600;
}
select {
  width: 100%;
  min-width: 0;
  min-height: 2.75rem;
  padding: 0.5rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  color: #203b34;
  background: #fff;
}
select:disabled {
  color: #50645e;
  background: #e3ece7;
}
</style>
