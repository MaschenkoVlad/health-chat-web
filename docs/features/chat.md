# Temporary guest chat

## Scope and ownership

Implemented in Phase 2: one in-memory guest dialogue with deterministic fictional replies. [ChatPage.vue](../../src/pages/ChatPage.vue) owns the view and orchestration; [mock-reply.ts](../../src/features/chat/mocks/mock-reply.ts) owns local scheduling and fixture selection. The existing app entry and global styles are reused. There is no backend contract, persistence, LLM, Markdown rendering or topic classifier.

The page's `ChatMessage` record has a stable UUID `id`, `user | assistant` role, plain-text `content` and ISO `createdAt`. IDs are assigned once when appending and used as list keys; times are displayed in the browser's locale. The type stays in the page because no other module consumes it. It is not a server DTO.

| State                                            | Owner and reason                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------- |
| Draft, messages, pending, error, IME composition | Page-local refs; each mount starts fresh.                                    |
| Character count, over-limit flag, `canSend`      | Read-only computed values; no watcher-maintained copies.                     |
| Active request handle                            | Page-local ordinary variable; used for cancellation/identity, not rendering. |
| Timer and abort listener                         | One mock invocation; removed on settlement/cancellation.                     |

No composable, store, repository or extra component is needed yet. The standalone mock function separates asynchronous work from the UI without inventing a future API.

## Submission and validation

1. `v-model` updates the draft. The raw draft is limited to 2,000 UTF-16 code units (`String.length`), including whitespace. Emoji can occupy multiple units. No native `maxlength` truncates a paste: the full draft remains available for editing, with a count, validation message and disabled Send.
2. The form uses `@submit.prevent`. Enter calls the same guarded handler; Shift+Enter keeps the textarea's native newline behavior. Composition state, `KeyboardEvent.isComposing` and the legacy IME key code 229 prevent accidental submission. Held Enter repeats are ignored.
3. `canSend` rejects blank/whitespace-only, over-limit, composing or pending submissions, including direct form events. Only accepted text is trimmed and appended; then the draft clears. Interior whitespace/newlines remain intact.
4. The handler sets pending synchronously before awaiting the mock. The textarea stays editable, but another send cannot be accepted. Completion preserves any next draft already typed.
5. A successful reply appends one assistant record and clears pending. The status region reports the lifecycle; every assistant record is visibly labeled “Simulated”.

## Mock contract

`requestMockReply(content, signal): Promise<string>` uses a fixed 600 ms delay. It normalizes input with `trim().toLowerCase()` and selects:

| Input         | Outcome                                                   |
| ------------- | --------------------------------------------------------- |
| `sleep`       | Fictional evening-checklist entry.                        |
| `skincare`    | Fictional shelf-organization entry.                       |
| `/error`      | Rejection with an Error; no assistant record is appended. |
| Anything else | Fixed demo explanation inviting the sample inputs.        |

The same normalized input selects the same reply; timestamps and IDs naturally differ between messages. Fixtures contain no diagnoses or treatment advice and do not interpret arbitrary user text. This is demo behavior, not a safety boundary. No network call is made.

An already-aborted signal rejects immediately with `AbortError` without creating a timer. Aborting a pending call clears its timer, removes its listener and rejects the Promise. Normal completion and simulated failure also remove the listener.

## Failure, clear and disposal

On `/error`, accepted history remains visible, pending ends, and an accessible status explains how to recover. The next valid submission clears the error and starts another mock call. There is no retry button or automatic retry, and no fabricated assistant failure message in history.

Clear chat immediately removes messages, draft and error, resets pending and cancels outstanding work. There is no confirmation because this is explicitly temporary demo data. `onUnmounted` cancels the same work without mutating reactive state. Both paths first invalidate the active request handle, then abort it. Success, catch and finally compare request identity before changing state. This protects against Promise continuations already queued at cancellation and against an obsolete completion affecting a new request.

Reload/remount creates a fresh page instance. No localStorage, IndexedDB, cookies or remote history is used for the dialogue. Serving an already-loaded local mock without network access is not offline app-shell support: there is no Service Worker or cache preparation.

## Rendering and limitations

Both roles use `{{ message.content }}` text interpolation and `white-space: pre-wrap`. HTML-like input stays text; no links or Markdown are interpreted. The list uses stable IDs rather than array indexes. Layout and focus styles use the existing plain/scoped CSS.

The browser document grows with messages; there is no virtualized list or automatic scrolling. Long histories, real error classification, transport validation, streaming and accounts belong to later tasks. No medical or backend safety guarantees are implied by the fixtures.

## Verification and learning

- [App smoke test](../../src/app/__tests__/App.spec.ts): actual root, empty state, labels, simulation notice and initial controls.
- [Page tests](../../src/pages/__tests__/ChatPage.spec.ts): invalid/maximum drafts, immediate acceptance, delayed order, keyboard/IME, duplicates, failure recovery, safe user/assistant text, clear, stale success/failure, unmount and fresh remount.
- [Mock tests](../../src/features/chat/mocks/__tests__/mock-reply.spec.ts): normalized deterministic replies, fallback and abort settlement/timer cancellation.

Run `npm run test:ci`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run build`. Fake timers make delay tests deterministic; deferred test responses exercise stale completions. Tests assert DOM and boundary behavior rather than private Vue state. jsdom cannot verify real text composition, native key defaults or responsive layout; those need a browser check.

See [Vue fundamentals](../learning/vue-fundamentals.md) for the reactivity model, React comparisons and two exercises, and [architecture](../architecture/overview.md) for dependency direction.
