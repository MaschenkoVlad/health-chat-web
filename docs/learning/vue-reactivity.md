# Vue reactivity, effects and request snapshots

## Learning objective

Explain why Phase 4 derives context with `computed`, sends from an explicit action
and cleans external work up by ownership. Compare Vue **3.5.46** with React without
equating setup to a render. Read alongside the
[fundamentals](vue-fundamentals.md) and [composable guide](vue-composables.md).

## Refs, identity and proxies in this chat

[useChat](../../src/features/chat/composables/useChat.ts) creates refs inside each
invocation. `draft` and `selectedModelId` are writable refs; `messages` is exposed
through `readonly`. In script, `.value` reads/writes the ref's current value. The
template unwraps top-level bindings. Destructuring the returned object keeps the
ref objects; destructuring `draft.value` merely copies a string snapshot.

A normal `ref` deeply wraps object/array values in reactive proxies. Both
`messages.value.push(...)` and replacing `messages.value[index]` are tracked;
`messages.value = []` preserves the ref identity while replacing its array. A
`reactive` object is a proxy itself: replacing a local variable holding it would not
redirect consumers of the old proxy. Destructuring a primitive property loses the
connection unless using a getter/ref. Vue 3.5's compiler treatment of destructured
`defineProps` is a specific exception, not a rule for plain JavaScript.

React state updates normally create the next render's snapshot via setters; direct
array mutation is not that mechanism. Vue setup runs once per component instance,
while reactive writes schedule rendering separately. Handlers retain stable ref
objects and read current values. Vue refs also differ from React `useRef`: changing
React `.current` does not itself schedule rendering. Controllers stay ordinary
closure variables because their identities coordinate work, not display state.

## Computed is a maintained relationship

Actual project derivation:

```ts
const context = computed(() => buildConversationContext(messages.value))
const contextPairCount = computed(() => context.value.length / 2)
```

A computed getter tracks reactive reads and caches until a dependency changes.
Here, reads inside the pure helper also participate in tracking. A draft edit does
not rebuild history; completing a relevant turn invalidates it. Pending, empty,
clear eligibility, current error and send eligibility are also derived. A new
submission copies context to a request-local snapshot before adding the pending
record, so future recomputations cannot alter that already accepted request.

React `useMemo` takes an explicit dependency list and caches work across renders;
Vue computed discovers dependencies through reads. Cheap React derivations often
need no memo at all. In Vue setup, a plain `const count = messages.value.length`
would capture only initialization-time length. A computed is therefore a reactive
relationship, not merely a translation of `useMemo`. Getters must not send requests
or mutate their dependencies. There is no writable history copy to keep in sync.

## Watch and watchEffect: isolated examples only

The current chat does not need a watcher: sends and clear are explicit events,
network connectivity comes from browser listeners, and all other relationships
are derived. This **standalone setup example is not production chat code**:

```ts
import { ref, watch, watchEffect } from 'vue'

const label = ref('Example')
const originalTitle = document.title

watch(label, (next, previous, onCleanup) => {
  const timer = setTimeout(() => console.info({ next, previous }), 300)
  onCleanup(() => clearTimeout(timer))
})

watchEffect((onCleanup) => {
  document.title = label.value
  onCleanup(() => {
    document.title = originalTitle
  })
})
```

`watch` is lazy by default and observes explicit sources. It supplies new/old values;
reads within its callback do not add sources. To observe an object property, pass a
getter, not its current primitive value. With deep mutation old/new objects can be
the same proxy, so they are not historical snapshots. No deep watcher is needed here.

`watchEffect` runs immediately and discovers dependencies from synchronous reads.
In an async effect, reads after the first `await` are not tracked. Capture a source
before awaiting if it needs to invalidate the work. The callback's `onCleanup` is
registered synchronously in these examples; cleanup runs before rerun and when the
watcher stops. Use it to abort superseded work or remove timers/listeners, with an
identity guard too when late completion could still write state.

In Vue 3.5+, `onWatcherCleanup` is another API; it must be called during synchronous
execution, before any `await`. The callback-provided `onCleanup` is bound to its
watcher and does not share that strict API restriction, but registering early avoids
a window in which work is already stale. Watchers created synchronously in setup
stop on unmount; an asynchronously created watcher needs explicit ownership/stop.

React `useEffect` uses a render's captured values and an explicit dependency list.
Vue `watch` sources and `watchEffect` tracking are different mechanisms. Do not add
an effect that mirrors messages into history or submits whenever a draft changes.

## DOM timing and cleanup

Vue changes reactive state immediately but batches DOM patches. Default watcher
callbacks run before their owner's updated DOM. Use `flush: 'post'` when an actual
effect needs that DOM; `flush: 'sync'` is unbatched and unnecessary for this chat.

Documentation-only example inside an existing setup scope:

```ts
import { nextTick, ref } from 'vue'

const expanded = ref(false)
async function reveal() {
  expanded.value = true
  await nextTick()
  // An element conditionally rendered by expanded can now be measured/focused.
}
```

The chat does not auto-scroll, so a reader's position is preserved. Clear focuses
the existing textarea through `ChatInput`'s exposed `focus()` method; it needs no
tick because that element stays mounted. Answers and errors never move focus.

`onScopeDispose` in `useChat` invalidates handles before aborting requests and removes
online/offline listeners. It is registered synchronously, not after an await. The
API's `finally` releases its deadline and cancellation relay on all terminal paths.
Vue stopping its own effects does not automatically clean external requests/timers.
See [the snapshot and cancellation sequence](conversation-context.md).

## Common mistakes and self-check

- A ref of computed history plus a watcher duplicates ownership and can lag an action.
- A captured `selectedModelId.value` is intentionally a snapshot, while passing the
  ref object would permit later selection to affect an unfinished operation.
- Aborting alone does not invalidate queued continuations; compare request identity.
- DOM reads immediately after reactive writes can see the old render.

Exercise: add a read-only computed display of context UTF-16 units using `context`.
It should ignore draft edits, become zero after clear, and never exceed 24,000.
Do not add a ref or watcher. Then explain why the API still copies a snapshot when
the user sends even though context is computed.

## References

- [Vue computed](https://vuejs.org/guide/essentials/computed.html)
- [Vue watchers, flush and cleanup](https://vuejs.org/guide/essentials/watchers.html)
- [Vue composables](https://vuejs.org/guide/reusability/composables.html)
- [Vue nextTick](https://vuejs.org/api/general.html#nexttick)
- [MDN AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
