# Temporary guest REST chat

## Purpose and status

Phase 4 frontend behavior is implemented using the [agreed REST contract](../api/chat.md).
One temporary guest dialogue stays in memory. Each explicit send includes bounded
prior completed `answer` pairs. The page explains context limits, provider sharing,
the informational health/beauty disclaimer and the synthetic-data-only warning.
Backend Phase 4 handoff was inspected on 2026-12-15 with no contract mismatch found.
Live integration remains unverified; no inference calls were authorized or made.

## Public boundaries and state ownership

| Boundary                                                              | Responsibility and contract                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ChatPage](../../src/pages/ChatPage.vue)                              | Calls `useChat()` once and composes controls, status and empty-slot content. No HTTP implementation.                                                                                                                          |
| [useChat](../../src/features/chat/composables/useChat.ts)             | Owns draft, associated messages/turn states, catalog, selected alias and connectivity hint per invocation; derives pending/error/context. Returns writable draft/selection refs, read-only state/computed values and actions. |
| [ChatInput](../../src/features/chat/components/ChatInput.vue)         | Required string model; pending/disabled/maxLength props; payload-free `submit` event. Local IME state, initial focus and an exposed focus action for Clear. Draft remains parent-owned.                                       |
| [ModelSelector](../../src/features/chat/components/ModelSelector.vue) | Required string model, read-only options and disabled prop. Native select with backend aliases and labels.                                                                                                                    |
| [MessageList](../../src/features/chat/components/MessageList.vue)     | Read-only messages; stable IDs; optional typed `empty` named slot. List remains mounted; the page announces concise status separately.                                                                                        |
| [MessageBubble](../../src/features/chat/components/MessageBubble.vue) | Read-only display record; safe text, role, outcome label, timestamp, captured model label and per-turn error.                                                                                                                 |
| [API module](../../src/features/chat/api/chat.api.ts)                 | Native Fetch, response guards, safe typed errors and deadlines; no Vue dependency.                                                                                                                                            |
| [Types](../../src/features/chat/types.ts)                             | Discriminated message/turn/outcome types, safe errors, catalog and metadata-free context DTOs.                                                                                                                                |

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
4. The composable captures trimmed text, model metadata and a copy of computed prior
   context **before** adding one pending user message. Its UUID also identifies the
   turn. Pending derives from that user record immediately, blocking a second send
   before Vue patches disabled controls. Only the accepted draft clears; users can
   edit the next draft while waiting. Model selection/refresh stay disabled while pending.
5. Success marks that user record completed and appends its associated assistant
   record with the captured model label, returned text and outcome. All four outcomes
   render as assistant responses. Failure marks only the original user record failed
   with a safe actionable error; no assistant record is fabricated. Errors remain
   beside failed messages after subsequent sends. Fresh submission is explicit and may
   consume another quota; there is no retry/fallback loop or auto-send on reconnect.
6. Clear invalidates both outstanding request handles and aborts them, clears dialogue,
   draft and generation error, and retains the last catalog/selection. If initial catalog
   loading was cancelled, use Load models manually. Failed catalog refresh stays an
   error until manually recovered. Old results cannot append or reset newer pending state.
7. `onScopeDispose` aborts both requests and removes online/offline listeners without
   mutating rendered state. Guards also ignore non-cooperative fake API completions.
   Remount/reload starts a separate empty conversation.

The input initially focuses only if the document body still owns focus. Clear explicitly
returns focus through its narrow exposed method (the textarea stays mounted). Answers,
model loading and failures never refocus it. There is no automatic scrolling; reading
older messages is undisturbed. `nextTick` is explained in the learning guide for later
DOM work, not added without a current need.

## Context and turn representation

The existing flat list is the only writable conversation collection. User and
assistant records share `turnId`; a user owns `result.status` (`pending`, `completed`
or `failed`), while assistant text/outcome exist once on the assistant record.
`isPending`, latest `error`, `isEmpty`, `canClear`, `canSend`, `context` and
`contextPairCount` are computed. Controllers are ordinary closure variables.

The pure [context helper](../../src/features/chat/conversation-context.ts) checks
adjacent matching complete pairs and emits fresh DTOs. It skips unfinished,
non-answer and corrupt pairs, then selects the newest eligible suffix up to 4 pairs
and 24,000 UTF-16 units. User/assistant bounds are 2,000/8,000; no text truncation.
The UI count describes the next client request, not guaranteed provider context;
the server may trim more. Excluded clarification turns require a restated question.
See [the selection and privacy guide](../learning/conversation-context.md).

The message list is not a live region: a separate polite atomic status announces
waiting, response received, failure or reset without rereading the history. Outcome
labels and errors remain available in normal reading order. No fake progress steps.

## Security and limitations

Both roles use text interpolation with `white-space: pre-wrap`; no HTML or Markdown
renderer is installed. No guest content is stored in localStorage, IndexedDB or a
server history endpoint. The backend necessarily receives the submitted current
message **and included prior pairs**, including after switching providers, and handles
provider access and safety policy; the UI is not a medical
safety boundary. Provider retention/cancellation is not guaranteed by frontend memory.

[Phase 2 mock](../../src/features/chat/mocks/mock-reply.ts) remains a deterministic
**test fixture only** (600 ms, `sleep`, `skincare`, `/error`). A test helper adapts it to
fake HTTP responses. Runtime code never imports it, and `/error` has no special
meaning in the real application. There is no user-selectable mock mode.

No streaming, stop control, accounts, multiple chats, unbounded model context,
Markdown, auto-scroll, offline app shell or saved data is implemented. Offline events
show a hint; generation requires connectivity. The document grows with messages.

## Manual smoke test (requires separate authorization for inference)

1. Start the Phase 4 backend and this frontend as described in the [README](../../README.md).
   Confirm catalog loading/empty/error behavior without submitting a message.
2. Only after explicit developer authorization and available non-paid quota, select
   each configured provider in turn. Use synthetic “What is niacinamide?” then
   “How often is it typically used?”. Inspect Network: second POST has exactly one
   prior pair plus the separate current message and selected alias. Record the actual
   outcome; live models are not deterministic fixtures.
3. With the same authorization, send a benign out-of-scope question such as “What is
   the capital of France?”. Confirm a returned `refusal` renders as guidance, not an
   HTTP failure, and its whole pair is absent from the next POST.
4. After a completed answer, change models: no POST until explicit Send. That next
   request carries the eligible prior pairs to the newly selected provider.
5. Clear during a pending response, then send a fresh synthetic question. Expect empty
   prior context, preserved model selection, focus on the composer and no stale result.
   Clear stops browser waiting; it does not guarantee stopped provider work/billing.
6. For deterministic faults/outcomes, use the existing mocked tests. Check viewport
   wrapping, keyboard/OS IME and screen-reader announcements manually when available.

Do not make paid calls or use personal medical data. UI and mock tests do not establish
model safety. A running backend is not evidence that its provider accounts have quota.

## Verification and learning

- [Context tests](../../src/features/chat/__tests__/conversation-context.spec.ts): pair
  ordering/eligibility, exact UTF-16 bounds, corrupt records, no mutation or splitting.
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
[component communication](../learning/vue-component-communication.md),
[composables](../learning/vue-composables.md) and
[reactivity and effects](../learning/vue-reactivity.md).
