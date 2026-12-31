# Vue composables and asynchronous ownership

## Learning objective

Explain why [useChat](../../src/features/chat/composables/useChat.ts) owns reactive
behavior while [chat.api.ts](../../src/features/chat/api/chat.api.ts) owns transport.
Trace cancellation and stale completion without translating React effect patterns
literally. This guide uses the installed Vue **3.5.46**.

## One call, one conversation

A composable is a function that combines Vue reactivity and related lifecycle
behavior. `useChat(api = chatApi)` is called synchronously once from the page's
setup. Its refs and controller variables are declared **inside** the function.
Another invocation gets separate state; a `use` prefix does not make it a store.
The injected API is a small typed test seam, not a service locator or provider SDK.

The API module is an ordinary async TypeScript module. It needs no component scope
and can be tested without mounting Vue. Components do not parse HTTP responses or
manage request timers. Keeping these boundaries separate makes both the behavior
and the learning model easier to inspect.

## Returned values and ownership

| Value                                                                                                                        | Form and permitted changes                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `draft`, `selectedModelId`                                                                                                   | Writable refs connected to child `v-model`.                   |
| `messages`, `isLoadingModels`, `catalogError`, `isOffline`                                                                   | Read-only views; actions/lifecycle own updates.               |
| `models`, `hasCatalog`, `canUseModel`, `canSend`, `isPending`, `error`, `isEmpty`, `canClear`, `context`, `contextPairCount` | Computed values; no second writable copy.                     |
| `sendMessage`, `loadModels`, `clearChat`, `stopGeneration`                                                                   | Actions operating on the current refs.                        |
| Request handles, disposed flag                                                                                               | Ordinary closure variables used for ownership, not rendering. |

The page destructures the returned plain object. This retains each ref object, so
it stays reactive. Destructuring `draft.value` would instead copy the current
string. In JavaScript, read/write a ref with `.value`; in the template, top-level
refs unwrap automatically. See the [fundamentals guide](vue-fundamentals.md) for
proxies, nested unwrapping and ordinary reactive-object destructuring pitfalls.

`canSend` tracks draft length/content, model availability and pending state.
`ChatInput` also computes local eligibility because it owns IME composition and
must not emit invalid submissions. The composable validates again at its action
boundary; no writable validity flag or watcher needs synchronizing. Both use the
same supplied maximum length.

## Lifecycle and real HTTP sequence

```text
mount
  → useChat.loadModels → GET /api/chat/models → validated catalog
  → default selection → reactive controls update

ChatInput submit
  → ChatPage handler → useChat.sendMessage
  → capture trimmed text + selected alias/label + bounded prior context snapshot
  → append pending user + waiting assistant; clear accepted draft
  → chat.api POST /api/chat/message
  → development proxy / production reverse proxy → NestJS → selected provider
  → NestJS SSE → parser/response guard → request-identity guard
  → batch deltas into existing assistant; terminal + EOF completes turn → Vue DOM
```

`onMounted` loads metadata and installs online/offline listeners. It does not infer
provider health. The listeners update a hint and never send messages automatically.
`onScopeDispose` cancels requests and removes listeners. These hooks are registered
synchronously while setup's scope is active, rather than after an await.

React Hooks usually run again as the function component renders and use explicit
dependency lists for effects. Vue setup and this composable initialize once per
instance. Computed getters track reactive reads; event handlers close over stable
ref objects and read their current values. There is no need for `useCallback`
wrappers or an effect watching the draft to decide when to send.

## Two independent requests, one owner each

Catalog and generation have separate controllers and error state. Refresh is
blocked during generation, but the separation also keeps their cleanup and status
unambiguous. A new catalog request invalidates and aborts the previous one. The
last valid selection survives a refresh if still present; otherwise the validated
default replaces it. A malformed response never silently selects the first entry.
Clearing dialogue, restoring identity and selecting a saved chat leave that public
catalog request running. These operations reset conversation state within the same
page instance; they do not end the page-owned catalog's lifetime.

Generation acceptance is synchronous before the first await, so a second submit
cannot slip through while Vue is waiting to patch disabled controls. The captured
request has only `message`, `modelId` and metadata-free `history` pairs; the display
array is never serialized directly. Context is computed from completed `answer`
pairs and copied before adding the pending turn. Later draft edits and computed
updates cannot change the captured request.
The assistant's label is also captured, rather than read from a later selection.

Success, catch and finally all compare the operation's request object with the active
handle. Clear invalidates the generation handle; disposal also invalidates the catalog
handle. Both invalidate **before** aborting the affected request. Aborting
alone is insufficient: a continuation may already be queued, or a fake transport
may ignore the signal. Identity guards prevent late text/errors and prevent an old
finally block from clearing a newer operation's request handle. Pending is computed
from the last turn rather than stored as a writable flag. The disposed flag
also makes actions retained by a test inert after unmount.

The API owns its 10/70-second timers and linked transport controllers. Its deadline
covers body reading as well as obtaining headers. See the [canonical API guide](../api/chat.md)
for exact error categories and cleanup. The browser stopping a request is not proof
that the provider stopped processing it.

## Failure and fresh submission

The user record retains a failed result after failure. The UI shows its local safe
error beside that record, preserves older failures on later sends, keeps the
next draft and permits a fresh submission. There is no automatic retry, provider
fallback or exactly-once promise. Clear removes the visual dialogue and invalidates
pending generation work. It retains the last catalog and any pending catalog load,
including normal success, error and deadline handling. A failed catalog request
still needs the explicit Retry models action.

No watcher is necessary inside useChat for this event-driven flow; MessageList has a
post-flush DOM watcher for conditional scrolling. Watchers remain appropriate
for actual reactive side effects; they are covered with cleanup examples in the
fundamentals guide. State derivation belongs in computed getters.

## Testing and limits

[Composable tests](../../src/features/chat/composables/__tests__/useChat.spec.ts)
mount a tiny setup host, inject a fake API and observe returned public state/actions.
Deferred promises intentionally ignore cancellation so stale guards are exercised
independently from Fetch's cooperative abort. Tests cover independent invocations,
selection snapshots, duplicates, clear, supersession and unmount.

[Page tests](../../src/pages/__tests__/ChatPage.spec.ts) additionally use the actual
API module with fake Fetch, verifying the visible controls and serialized contract.
[API tests](../../src/features/chat/api/__tests__/chat.api.spec.ts) use fake timers
where the deadline itself matters. No tests call a real provider.

A composable is not persistence: reload loses the guest dialogue. Shared stores,
authenticated history and caching remain separate phases. The next
learning step is to review the two exercises in the component guide, then trace the Phase 4
[context algorithm](conversation-context.md) and [computed derivations](vue-reactivity.md).
Continue with the implemented [SSE ownership flow](sse-and-fetch-streams.md).

## References

- [Vue composables](https://vuejs.org/guide/reusability/composables.html)
- [Vue lifecycle](https://vuejs.org/guide/essentials/lifecycle.html)
- [Vue onScopeDispose](https://vuejs.org/api/reactivity-advanced.html#onscopedispose)
- [Component communication](vue-component-communication.md)
- [Feature lifecycle and limitations](../features/chat.md)
