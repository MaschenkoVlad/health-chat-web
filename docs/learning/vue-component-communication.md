# Vue component communication for a React developer

## Learning objective

Follow data through the actual Phase 5 tree (preserving Phase 3 component boundaries), distinguish input data from events and
rendered content, and reproduce a component model without the macro. The installed
Vue version is **3.5.46**. No additional runtime framework is involved.

```text
App
└── ChatPage                         One useChat() invocation
    ├── ModelSelector                options/disabled ↓; selected alias ↕
    ├── MessageList                  messages ↓; #empty supplied by page
    │   └── MessageBubble × messages message ↓
    └── ChatInput                    pending/disabled/maxLength ↓; draft ↕; submit/stop ↑
```

The page also renders catalog/generation status, warnings and action buttons. Read
[ChatPage.vue](../../src/pages/ChatPage.vue) alongside the components below. This is
a responsibility split: HTTP details stay in the API module; reactive orchestration
stays in `useChat`; components handle rendering and local DOM interaction.

## Props down, events up

[MessageBubble](../../src/features/chat/components/MessageBubble.vue) declares
`defineProps<{ message: ChatMessage }>()`. The parent supplies the record and the
child reads it. A prop is not an invitation to update its owner. Vue protects the
prop binding, but nested object mutation requires discipline; our record fields and
list types are also read-only in TypeScript. Use an event when requesting a change.

[ChatInput](../../src/features/chat/components/ChatInput.vue) declares:

```ts
const emit = defineEmits<{ submit: []; stop: [] }>()
```

`emit('submit')` describes intent after local validation. The parent listens with
`@submit="sendMessage"`; no text payload is needed because the parent already owns
the draft. Component events do not bubble through the tree like native DOM events.
Declaring `submit` also distinguishes it from an undeclared native listener falling
through to the root form. The form itself uses `@submit.prevent` to prevent navigation.

The Stop button emits `stop`; the page binds it to `stopGeneration`. Transport and
AbortController remain in the owner/API, not in the input component.

React commonly passes an `onSubmit` function prop; Vue declares a typed event
contract. Both preserve a parent-owned state flow. Avoid mutating a prop or sending
a native DOM event when the parent needs a domain action.

## Component v-model is a prop and an event

Actual input contract:

```ts
const draft = defineModel<string>({ required: true })
```

The page uses `<ChatInput v-model="draft" ... />`. The macro declares `modelValue`
and `update:modelValue`; writing the model emits an update to the parent. The native
textarea's `v-model` connects its input events to that component model. This is not
a second independently owned draft. Required avoids an unsupplied parent value and
child default becoming inconsistent.

[ModelSelector](../../src/features/chat/components/ModelSelector.vue) has the same
string contract, but its value is a backend alias. It has no catalog loading logic.
React's controlled `value` plus `onChange` is a useful analogy; Vue's macro generates
the explicit prop/event bridge rather than sharing mutable parent state.

Documentation-only equivalent, replacing `defineModel` in a child:

```vue
<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const draft = computed({
  get: () => props.modelValue,
  set: (value: string) => emit('update:modelValue', value),
})
</script>

<template>
  <textarea v-model="draft" aria-label="Example draft"></textarea>
</template>
```

The writable computed delegates both directions; it does not store a copy. The
explicit parent form is `:model-value="draft" @update:model-value="draft = $event"`.
`defineModel` is available from Vue 3.4; this project supports it.

## Slots are a rendering contract

[MessageList](../../src/features/chat/components/MessageList.vue) accepts a named
`empty` slot. The page controls its explanation without changing the list:

```vue
<MessageList :messages="messages">
  <template #empty>
    <p>No messages yet</p>
    <p>Try a synthetic question, such as “What is a moisturizer?”</p>
  </template>
</MessageList>
```

The list decides when to render the outlet and supplies fallback content. The
slot's expressions belong to the parent's scope. `defineSlots<{ empty?: () =>
VNode[] }>()` gives the compiler a typed optional contract; it does not add runtime
validation. A default slot resembles React `children`; named slots provide several
specific insertion points.

A scoped slot additionally supplies child data, similar to a React render prop.
This **docs-only** alternative would let a list consumer customize each record:

```vue
<!-- Inside a hypothetical list -->
<slot name="message" :message="message" />

<!-- In that list's parent -->
<template #message="{ message }">
  <p>{{ message.content }}</p>
</template>
```

Its typed declaration could be `defineSlots<{ message(props: { message:
ChatMessage }): VNode[] }>()`. The actual page has no reason to customize every
bubble, so the runtime list uses `MessageBubble` directly.

## Macros, defaults and destructuring

`defineProps`, `defineEmits`, `defineModel`, `defineSlots`, `defineExpose` and
`defineOptions` are compiler macros used in `<script setup>`; they do not need
imports. `ref`, `computed`, `onMounted`, `useTemplateRef` and `nextTick` are runtime
Vue functions and do need imports. Types describe contracts but do not validate
untrusted HTTP JSON; the API module has separate runtime guards.

The actual input uses `props.maxLength` inside computed getters. A **docs-only**
default example is `withDefaults(defineProps<{ disabled?: boolean }>(), {
disabled: false })`. For mutable object/array defaults with `withDefaults`, use a
factory to avoid sharing them across instances. Runtime controls here require
explicit props instead of silently choosing configuration.

Vue 3.5 transforms destructured `defineProps` reads inside the same setup block;
`const { disabled = false } = defineProps<{ disabled?: boolean }>()` stays reactive
there. Vue 3.4 and earlier did not perform that transformation by default. Ordinary
JavaScript destructuring of a reactive object's primitive property still takes a
snapshot. Passing a destructured prop to a watcher/composable may require a getter
such as `() => disabled`; the compiler does not make a copied boolean reactive.

## Fallthrough attributes

Undeclared attributes/listeners fall through to a component's single root element.
For example, a class passed to the actual `ChatInput` applies to its root form and
merges with the form's class. It does not automatically label the inner textarea.
The current component owns that accessible label explicitly.

A **docs-only** wrapper that deliberately forwards attributes to its input could use:

```vue
<script setup lang="ts">
defineOptions({ inheritAttrs: false })
</script>

<template>
  <div class="input-wrapper">
    <input v-bind="$attrs" />
  </div>
</template>
```

`$attrs` excludes declared props/events. Multiple-root components need explicit
routing of attributes. Do not add unrestricted forwarding solely to demonstrate it;
consider which element should receive IDs, accessibility attributes and listeners.

## DOM refs and lifecycle

`ChatInput` uses Vue 3.5's `useTemplateRef<HTMLTextAreaElement>('input')` and
`ref="input"` on the textarea. The value is initially null and available after
mount. `onMounted` focuses once, only if focus has not already moved elsewhere.
Receiving an answer never reruns this hook or steals focus. Before 3.5, the usual
spelling was `ref<HTMLTextAreaElement | null>(null)` with a matching template name.

`nextTick()` waits for Vue's batched DOM update when an action changes reactive
state and then needs the updated element. Initial mount focus already has the DOM,
so no extra tick is necessary here. Auto-scroll is deliberately absent.

A `<script setup>` child is private to parent component refs unless it uses
`defineExpose`, such as `defineExpose({ focus })`. Phase 4 uses exactly this narrow `focus()` contract after the explicit Clear action.
The page holds a typed `useTemplateRef<InstanceType<typeof ChatInput>>`; answers and
errors never call it. The textarea stays mounted, so no extra DOM flush is required.
This differs from passing state through props; imperative access remains narrow.

## APIs intentionally left in documentation

- **provide/inject:** supplies dependencies to descendants without repeated props;
  use a typed `InjectionKey<T>` and decide ownership at the provider. For example,
  a future scoped theme could use `const themeKey: InjectionKey<Ref<string>> =
Symbol('theme')`, `provide(themeKey, theme)` and `inject(themeKey)`, handling a
  missing provider. It resembles scoped React context, not persistent storage.
  This shallow page tree needs neither context nor a global store.
- **Dynamic components:** `<component :is="activeComponent" />` chooses which
  component to render. This page has a fixed tree; conditional status text needs
  only `v-if`. Dynamic selection is not automatically code splitting.
- **Async components:** `defineAsyncComponent(() => import('./ExistingPanel.vue'))`
  can defer a real component's import with loading/error behavior. This illustrative
  path is not a project file. There is no measured need to split these small controls.

## Exercises and references

1. Replace `ChatInput`'s `defineModel` with explicit typed props/emits and the writable
   computed above. Keep the parent's existing `v-model` unchanged. Input updates,
   clearing and the component contract tests should still work.
2. Change the page's `#empty` content to two different synthetic suggestions without
   editing `MessageList`. Verify that it disappears after the first accepted message.

- [Props and reactive destructuring](https://vuejs.org/guide/components/props.html)
- [Component events](https://vuejs.org/guide/components/events.html)
- [Component v-model](https://vuejs.org/guide/components/v-model.html)
- [Slots](https://vuejs.org/guide/components/slots.html)
- [Fallthrough attributes](https://vuejs.org/guide/components/attrs.html)
- [Template refs and expose](https://vuejs.org/guide/essentials/template-refs.html)
- [Script setup macros](https://vuejs.org/api/sfc-script-setup.html)
- [Lifecycle hooks](https://vuejs.org/guide/essentials/lifecycle.html)
- [Composables in this project](vue-composables.md)
