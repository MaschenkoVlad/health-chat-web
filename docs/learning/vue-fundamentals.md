# Vue fundamentals for a React developer

## Learning objective

Trace this Vue 3.5.46 application's startup and reactive REST chat, distinguish component setup from rendering, and explain what Vite and TypeScript each check. Phase 1 established the shell; Phase 2 introduced refs, computed values, input binding, list rendering and asynchronous cleanup. Phase 3 preserves those fundamentals while moving state to a composable and UI contracts to components. Phase 4 adds derived bounded context and per-turn outcomes. The [communication guide](vue-component-communication.md) and [composable guide](vue-composables.md) extend this material. Examples of `reactive`, watchers, `v-show` and Options API below are documentation-only.

## From the browser document to the page

[index.html](../../index.html) contains `#app` and loads [src/main.ts](../../src/main.ts). The entry point imports global CSS, creates the Vue application and mounts its root component:

```ts
createApp(App).mount('#app')
```

`createApp` creates an application instance with its own configuration and component tree. `mount` renders that tree into the existing container. There is one app here. The React analogy is `createRoot(container).render(<App />)`, but Vue receives a component definition rather than a JSX element.

[App.vue](../../src/app/App.vue) imports and renders [ChatPage.vue](../../src/pages/ChatPage.vue). Component imports in `<script setup>` are directly available as template tags; there is no registration object to maintain.

## Single-File Components and setup

A `.vue` file is a Single-File Component (SFC). It can contain a `<script setup lang="ts">` block, a `<template>` and a `<style>` block. Vite's Vue plugin compiles these into JavaScript and CSS; browsers do not execute `.vue` source directly.

In `ChatPage.vue`, setup calls `useChat()` and destructures its returned refs and computed values. That composable declares draft/messages with `ref` and send eligibility with `computed`. The template reads those bindings directly. `lang="ts"` enables TypeScript syntax and tooling; fixed configuration such as `MAX_MESSAGE_LENGTH` remains an ordinary constant.

`<script setup>` is compiler syntax for component setup. Its instance initialization runs when a component instance is created. Imports remain module imports. Vue separately compiles the template into rendering code; subsequent reactive updates do not rerun all setup statements. Remounting creates a new instance and runs setup again.

A React function component's body participates in rendering and can run repeatedly. Treating Vue setup as that function body leads to incorrect expectations about derived values and side effects. Setup establishes the instance; rendering reads its state. See the official [script setup documentation](https://vuejs.org/api/sfc-script-setup.html).

## Templates instead of JSX

Vue templates use HTML-based syntax: `class`, `for` on labels, and interpolation with double braces. React JSX uses `className`, `htmlFor`, and `{expression}`. Both can compose imported components, but Vue templates are compiled with framework-specific semantics.

The input component uses `:disabled="!canSubmit"` to bind an expression; writing `disabled="false"` would still disable a native control because the literal attribute is present. Both roles use `{{ message.content }}` to render text, not HTML.

The textarea has a label, keyboard hint, count and length validation. Send is a native submit button. Native disabled controls cannot be activated and are normally skipped during keyboard tab navigation; the textarea stays editable during a reply so the next draft is preserved.

## Refs, dependency tracking and rendering

In [useChat](../../src/features/chat/composables/useChat.ts), `draft` and `messages` are per-invocation refs; `isPending` and the latest `error`
are computed from turn state; [ChatInput](../../src/features/chat/components/ChatInput.vue) owns the local `isComposing` ref. Script reads/writes use `.value`; top-level template bindings unwrap automatically. `ref` can hold primitives or reassignable objects. An object/array inside a normal ref becomes deeply reactive: `messages.value.push(...)` is tracked, and `messages.value = []` replaces the list on clear.

Unwrapping is not universal: a ref stored inside a plain nested object is not a top-level template binding, and refs stored as reactive array/Map entries still require `.value`. Our message records contain plain field values, so neither caveat applies to `message.content`. Destructuring `const { value } = draft` would also capture a string snapshot instead of retaining the ref.

Vue tracks reactive reads during rendering or a computed getter and invalidates dependent work on writes. Changing a ref is immediate; DOM patches are batched. Code needing the updated DOM can `await nextTick()`. Our input uses a template ref for initial mount focus, with no DOM measurement or auto-scroll; tests await Vue Test Utils interactions and async completion.

React's `useState` setter schedules a new render with a new state snapshot; mutating a React state array is not the update mechanism. Here the template's rendering reacts to tracked writes without rerunning setup. Handlers close over stable ref objects and read their current values. Vue refs also differ from React `useRef`: changing React `.current` alone does not request rendering.

See [Vue reactivity fundamentals](https://vuejs.org/guide/essentials/reactivity-fundamentals.html) and [nextTick](https://vuejs.org/api/general.html#nexttick).

## Derived state with computed

Actual input component code (the parent action also validates its own boundary):

```ts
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
```

`computed` returns a read-only ref here. Its getter tracks the reactive values it reads and caches the result until a dependency changes. It is a derivation, not a place to submit messages, start timers or change other refs. `canSubmit` is the single local rule used by the input button and emit handler; there is no separately writable validity flag to synchronize.

In React, this inexpensive boolean would normally be calculated directly during each render; `useMemo` is optional optimization. Vue setup does not rerun on edits, so an ordinary `const canSend = draft.value.length > 0` would freeze a setup-time result. `computed` establishes a continuing relationship without an explicit dependency array. See [computed caching and side-effect rules](https://vuejs.org/guide/essentials/computed.html).

## Directives in the actual chat

| Syntax                                                 | Purpose in the chat                                                           | React comparison                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `v-model="draft"`                                      | Synchronizes textarea value and input; retains raw whitespace until accepted. | Comparable to wiring `value` and `onChange`, with Vue handling the native input binding. |
| `v-if`                                                 | Shows the empty slot only when no messages exist; the list stays mounted.     | Conditional JSX mounting.                                                                |
| `v-if` / `v-else-if` / `v-else`                        | Selects pending, error or temporary-chat notice in the page.                  | A conditional expression selecting one branch.                                           |
| `v-for="message in messages"` + `:key="message.id"`    | Renders records with stable identity.                                         | `messages.map(...)` with a stable React key.                                             |
| `:disabled`, `:aria-invalid`, `:datetime`              | Binds properties/attributes to expressions.                                   | Dynamic JSX prop expressions.                                                            |
| `:class="{ 'message-user': message.role === 'user' }"` | Applies the user bubble style conditionally.                                  | A conditional `className` expression.                                                    |
| `@submit.prevent="submit"`                             | Handles form submission and prevents navigation.                              | `onSubmit` with `event.preventDefault()`.                                                |
| `@click`, `@keydown.enter`                             | Clears chat or filters Enter key events.                                      | Native click/key handlers with explicit checks.                                          |

`:` abbreviates `v-bind`; `@` abbreviates `v-on`. The Enter handler applies `preventDefault` only after checking Shift and IME, so it does not break newline insertion or candidate confirmation. `v-model` itself defers updates during composition; the explicit guard also protects the form from submitting older committed text. See [forms](https://vuejs.org/guide/essentials/forms.html) and [event modifiers](https://vuejs.org/guide/essentials/event-handling.html#event-modifiers).

Keys belong to message identities, not positions or freshly generated values in a template. Message creation assigns each UUID once. CSS `white-space: pre-wrap` preserves user text newlines. Phase 5 assistant content uses
the [sanitized Markdown pipeline](markdown-security.md).

## Async work and lifecycle

Read `sendMessage`, `cancelRequests` and `clearChat` in
[useChat](../../src/features/chat/composables/useChat.ts) alongside the
[API module](../../src/features/chat/api/chat.api.ts). Acceptance snapshots prior context and
appends a pending user message before the first await. Pending is derived from that turn. Even two events before a DOM patch
see the updated guard. The API owns deadlines; the composable owns cancellation
and request identity. Phase 2's mock is now a test fixture only.

`onScopeDispose` is registered synchronously during the composable's setup call.
Vue disposes reactive effects, but external requests/listeners still need explicit
cleanup. Clear invalidates generation before aborting; unmount also cancels the
public catalog request. Every completion, including finally, checks that it still
owns the active request. A stale operation cannot reset a replacement request's
pending state or append an answer.

This is event-driven work, not a translation of React `useEffect` dependency
patterns. See [Vue lifecycle](https://vuejs.org/guide/essentials/lifecycle.html),
[the composable guide](vue-composables.md) and the
[chat lifecycle contract](../features/chat.md).

## Documentation-only: reactive objects and destructuring

This isolated example is not used by the chat:

```ts
import { computed, reactive } from 'vue'

const preferences = reactive({ showHelp: true, appearance: { compact: false } })
const helpLabel = computed(() => (preferences.showHelp ? 'Hide help' : 'Show help'))
preferences.appearance.compact = true
const { showHelp } = preferences // A boolean snapshot; future writes are not tracked here.
```

`reactive` returns a Proxy that observes object property reads/writes, including nested objects. Use the proxy, not the original raw object. It suits grouped object state, but cannot wrap a primitive or preserve consumers of an old proxy if you replace the whole variable. Reading `preferences.showHelp` in a getter preserves the dependency; destructuring a primitive loses it. `toRefs` can retain property connections when extraction is necessary. Destructuring a nested object retains that object's proxy, but will not follow a later replacement of the parent property.

Vue 3.5 has compiler-supported reactive destructuring of `defineProps` inside `<script setup>`; that special case does not make ordinary JavaScript destructuring reactive. The [component guide](vue-component-communication.md) explains that special case alongside the actual props contracts. See [reactive limitations](https://vuejs.org/guide/essentials/reactivity-fundamentals.html#limitations-of-reactive) and [reactive props destructure](https://vuejs.org/api/sfc-script-setup.html#reactive-props-destructure).

## Documentation-only: v-show and effects

This standalone SFC illustrates genuine side effects without adding them to the app:

```vue
<script setup lang="ts">
import { reactive, watch, watchEffect } from 'vue'

const panel = reactive({ showHelp: false })
const originalTitle = document.title

watch(
  () => panel.showHelp,
  (visible, _previous, onCleanup) => {
    const timer = setTimeout(() => console.info('Help visibility:', visible), 300)
    onCleanup(() => clearTimeout(timer))
  },
)

watchEffect((onCleanup) => {
  document.title = panel.showHelp ? 'Help is open' : originalTitle
  onCleanup(() => {
    document.title = originalTitle
  })
})
</script>

<template>
  <button type="button" @click="panel.showHelp = !panel.showHelp">Toggle help</button>
  <p v-show="panel.showHelp">This help stays mounted while hidden.</p>
</template>
```

`watch` observes the explicit source getter and is lazy by default. Its callback can use old/new values; reads inside that callback do not expand its tracked source. `watchEffect` runs immediately and tracks synchronous reactive reads automatically. Reads after the first `await` are not tracked. Both are for effects such as this logging/title update, not pure calculations like `canSend`.

The callbacks register cleanup before returning, so a superseded timer cannot log stale state and unmount restores the title. Watchers created synchronously in setup stop automatically with the component. The callback `onCleanup` API works in Vue 3.5; the newer `onWatcherCleanup` alternative requires synchronous registration before any `await`. No deep watcher is needed. See [watchers and cleanup](https://vuejs.org/guide/essentials/watchers.html).

`v-if` mounts/destroys its branch and can skip initial work. `v-show` always renders it and toggles `display`; child state/effects remain mounted while hidden. It suits frequent visibility toggles when keeping the subtree is intentional. Our chat uses `v-if` for current status and the empty slot; the message list itself remains mounted; a separate status region announces concise changes. See [conditional rendering](https://vuejs.org/guide/essentials/conditional.html).

## Documentation-only: a small Options API comparison

```ts
import { defineComponent } from 'vue'

export default defineComponent({
  data: () => ({ draft: '' }),
  computed: {
    characterCount(): number {
      return this.draft.length
    },
  },
  methods: {
    clearDraft() {
      this.draft = ''
    },
  },
})
```

Options API groups declarations by options and exposes them through `this`; Composition API groups related behavior with imported functions and lexical variables. Both use Vue's reactive rendering. The app consistently uses Composition API with `<script setup lang="ts">`; the example is not a second implementation.

## Scoped and global CSS

The page and feature components use `<style scoped>`. The SFC compiler adds generated attributes to elements and matching selectors, so page rules target that component. This is not Shadow DOM or React CSS Modules: class names stay readable, and no imported `styles` object is needed.

Scoping is not total isolation. Global rules still apply, inherited properties still inherit, and a child component's root can receive both parent and child scoped styles. Document-wide styles therefore live explicitly in [app/styles.css](../../src/app/styles.css). See [Vue's scoped CSS explanation](https://vuejs.org/api/sfc-css-features.html#scoped-css).

## Vite, Vue and type checking

Vue supplies components, rendering and reactivity. Vite 8 supplies the development server, hot updates and production bundling; `@vitejs/plugin-vue` teaches it to compile SFCs. Vite also works with React, so it is not the component framework. Vite 8 uses Rolldown and Oxc internally; the application still uses the same SFCs and Composition API.

Vite transpiles TypeScript into executable JavaScript without validating all types. `npm run typecheck` uses `vue-tsc --build` to check TypeScript and Vue templates. A page loading in the dev server is not proof that it passes type checking. `npm run build` explicitly runs the type checker before Vite builds `dist/`.

The `@/` alias appears in both [Vite configuration](../../vite.config.ts) and [TypeScript configuration](../../tsconfig.app.json): one resolves runtime build imports, the other informs static analysis. Vitest merges Vite's configuration and mounts the real app with Vue Test Utils. Its jsdom environment simulates browser APIs but does not measure layout.

## Self-check and next task

1. Add a `remainingCharacters` computed display next to the existing count. Derive it from the limit and character count, without a watcher or extra writable ref. At 1,995 units it should show 5 remaining; at 2,001 it should clearly show 1 over the limit and keep Send disabled.
2. Explain why `canSend` should be computed rather than copied into a ref by a watcher. Trace whitespace → valid draft → pending → failure. Identify every source the watcher would need and the duplicated-state/timing problems it would introduce. Expected conclusion: eligibility is derived data, not a side effect.

Continue with [component communication](vue-component-communication.md) and [composables](vue-composables.md), now implemented in Phase 3. See the implemented [SSE guide](sse-and-fetch-streams.md); see [account forms and cleanup](accounts-and-async-cleanup.md) for implemented Phase 6. Browser persistence remains a later task.

## References

- [Vue 3: application creation](https://vuejs.org/guide/essentials/application.html)
- [Vue 3: Single-File Components](https://vuejs.org/guide/scaling-up/sfc.html)
- [Vue 3: TypeScript tooling](https://vuejs.org/guide/typescript/overview.html)
- [Vite 8 guide](https://vite.dev/guide/)
- [Vite 8 migration and browser targets](https://vite.dev/guide/migration)
- [Vitest 5 guide](https://vitest.dev/guide/)
- [Vue Test Utils 2: mounting and assertions](https://test-utils.vuejs.org/guide/essentials/a-crash-course.html)

These references match the installed major versions. Use `package-lock.json` for exact versions, and check version notes before adopting APIs from newer documentation.
