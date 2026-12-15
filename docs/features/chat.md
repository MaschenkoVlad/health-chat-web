# Temporary guest REST chat

## Purpose and status

Phase 3 is implemented in the frontend using the [agreed REST contract](../api/chat.md).
One temporary guest dialogue is displayed in memory. Each backend answer uses only
the current message. Earlier visible messages are not context. The page states this
limit, the informational health/beauty disclaimer and the synthetic-data warning.
Live backend/provider integration remains unverified; no inference calls were made.

## Public boundaries and state ownership

| Boundary                                                              | Responsibility and contract                                                                                                                                                             |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ChatPage](../../src/pages/ChatPage.vue)                              | Calls `useChat()` once and composes controls, status and empty-slot content. No HTTP implementation.                                                                                    |
| [useChat](../../src/features/chat/composables/useChat.ts)             | Owns draft, messages, catalog, selected alias, pending/errors and connectivity hint per invocation. Returns writable draft/selection refs, read-only state/computed values and actions. |
| [ChatInput](../../src/features/chat/components/ChatInput.vue)         | Required string model; pending/disabled/maxLength props; payload-free `submit` event. Local IME state and one-time DOM focus. Draft remains parent-owned.                               |
| [ModelSelector](../../src/features/chat/components/ModelSelector.vue) | Required string model, read-only options and disabled prop. Native select with backend aliases and labels.                                                                              |
| [MessageList](../../src/features/chat/components/MessageList.vue)     | Read-only messages; stable IDs; optional typed `empty` named slot. Live list remains mounted even when empty.                                                                           |
| [MessageBubble](../../src/features/chat/components/MessageBubble.vue) | Read-only display record; safe text, role, timestamp and captured model label.                                                                                                          |
| [API module](../../src/features/chat/api/chat.api.ts)                 | Native Fetch, response guards, safe typed errors and deadlines; no Vue dependency.                                                                                                      |
| [Types](../../src/features/chat/types.ts)                             | Display record, catalog and DTO contracts; these do not share a history payload.                                                                                                        |

There is no store, global context, duplicate writable history or persistence. Read-only
exposure discourages mutations outside actions; props do not authorize nested object
mutation. Only input and model selection have explicit two-way component bindings.

## User interaction and lifecycle

1. Mount loads the catalog once. The textarea is editable during loading, failure and
   generation; sending requires a configured selection and valid draft. Catalog retry
   and refresh are manual. Loading and error states are distinct from an empty catalog.
2. The raw draft limit is 2,000 UTF-16 code units, including whitespace. Over-limit input
   stays editable instead of being silently truncated. Count and validation describe
   the textarea. The parent action independently checks length, blank input and pending.
3. The form prevents navigation and emits `submit`. Enter sends, Shift+Enter retains
   newlines, repeats do not send. Composition state, `isComposing` and key code 229
   guard IME confirmation. `v-model` retains Vue's native composition handling.
4. The composable captures trimmed text and model metadata, sets pending and appends
   a user record synchronously before the first await. This prevents duplicate events
   even before the DOM disables Send. It clears only the accepted draft; the next
   draft can be edited while waiting. Model selection/refresh are disabled while pending.
5. Success appends one assistant record labeled with the captured model label. Failure
   keeps prior messages and exposes a safe local error. A fresh submission is explicit;
   there is no retry/fallback loop or automatic send after reconnect.
6. Clear invalidates both outstanding request handles and aborts them, clears dialogue,
   draft and generation error, and retains the last catalog/selection. If initial catalog
   loading was cancelled, use Load models manually. Failed catalog refresh stays an
   error until manually recovered. Old results cannot append or reset newer pending state.
7. `onScopeDispose` aborts both requests and removes online/offline listeners without
   mutating rendered state. Guards also ignore non-cooperative fake API completions.
   Remount/reload starts a separate empty conversation.

The input focuses on initial mount only if the document body still owns focus. Answers,
model loading and failures never refocus it. There is no automatic scrolling; reading
older messages is undisturbed. `nextTick` is explained in the learning guide for later
DOM work, not added without a current need.

## Security and limitations

Both roles use text interpolation with `white-space: pre-wrap`; no HTML or Markdown
renderer is installed. No guest content is stored in localStorage, IndexedDB or a
server history endpoint. The backend necessarily receives the submitted current
message and handles provider access and its safety policy; the UI is not a medical
safety boundary. Provider retention/cancellation is not guaranteed by frontend memory.

[Phase 2 mock](../../src/features/chat/mocks/mock-reply.ts) remains a deterministic
**test fixture only** (600 ms, `sleep`, `skincare`, `/error`). A test helper adapts it to
fake HTTP responses. Runtime code never imports it, and `/error` has no special
meaning in the real application. There is no user-selectable mock mode.

No streaming, stop control, accounts, multiple chats, full conversation context,
Markdown, auto-scroll, offline app shell or saved data is implemented. Offline events
show a hint; generation requires connectivity. The document grows with messages.

## Verification and learning

- [Root smoke test](../../src/app/__tests__/App.spec.ts): real component tree, warnings,
  labels, temporary chat and initial controls with fake Fetch.
- [Component tests](../../src/features/chat/components/__tests__/components.spec.ts):
  models/emits, disable rules, focus, props, empty slot and inert markup-like text.
- [Page tests](../../src/pages/__tests__/ChatPage.spec.ts): catalog lifecycle/recovery,
  exact requests, optimistic append, keyboard/IME, limits, duplicate prevention,
  HTTP failure, no retry/fallback, clear, reload-equivalent remount and offline hint.
- [Composable tests](../../src/features/chat/composables/__tests__/useChat.spec.ts):
  per-instance ownership, captured selection, supersession and ignored late results.
- [API tests](../../src/features/chat/api/__tests__/chat.api.spec.ts): validation,
  error categories, cancellation and deadlines. Mock fixture regression tests remain.

Run the repository's typecheck, lint, format check, noninteractive tests and build.
jsdom does not validate native OS IME, screen-reader behavior or visual layout.
See [fundamentals](../learning/vue-fundamentals.md),
[component communication](../learning/vue-component-communication.md) and
[composables](../learning/vue-composables.md).
