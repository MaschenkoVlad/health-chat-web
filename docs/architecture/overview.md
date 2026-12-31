# Architecture overview

## Implemented through Phase 6 frontend

This Vue 3 / TypeScript SPA has one temporary guest chat and authenticated server-saved
conversations using NestJS REST and reviewed POST SSE. Plain/scoped CSS, Vite, ESLint, Prettier, Vitest and Vue Test Utils remain
unchanged. No router or global store was introduced. Markdown-it and DOMPurify own the Markdown trust boundary.

```text
src/
  main.ts                       Creates and mounts the app; imports global CSS
  app/App.vue                   Renders ChatPage
  app/styles.css                Typography, sizing and focus styles
  pages/ChatPage.vue            Composition root; one useChat invocation
  features/chat/
    types.ts                    Catalog, outcome, turn and context DTO contracts
    conversation-context.ts     Pure bounded complete-pair selection
    components/
      ChatInput.vue             Parent-owned draft; submit event; local IME/focus
      ModelSelector.vue         Catalog options and parent-owned selected alias
      MessageList.vue           List, empty slot and conditional auto-scroll
      MessageBubble.vue         Plain user text / sanitized assistant Markdown
    composables/useChat.ts      Per-instance state, async orchestration, cleanup
    markdown.ts                 Markdown rendering and sanitization
    api/sse-parser.ts           Incremental UTF-8/SSE and protocol validation
    api/chat.api.ts             Fetch, runtime guards, deadlines, safe errors
    mocks/mock-reply.ts         Retained Phase 2 fixture; tests only
    composables/useSavedChats.ts Active summary, paging, CRUD and delivery reconciliation
  features/auth/                Session owner, cookie boundary and typed account form
  features/conversations/       Validated saved DTOs/API and list/rename/delete panel
  shared/api/http.ts            Fixed backend destination, deadlines, safe HTTP errors
```

[index.html](../../index.html) loads [main.ts](../../src/main.ts), which mounts
[App.vue](../../src/app/App.vue). The root renders [ChatPage](../../src/pages/ChatPage.vue).
ChatPage composes ModelSelector, MessageList and ChatInput; MessageList renders
MessageBubble for each message. See the [component diagram](../learning/vue-component-communication.md).

## Ownership and dependency direction

**app → pages → features → shared** remains the allowed direction. The shared layer
now holds HTTP mechanics used by auth and conversation APIs. Feature modules
never import the page/app; the frontend never imports backend source.

[useChat](../../src/features/chat/composables/useChat.ts) owns draft, display history,
catalog, selected alias, per-turn results and offline hint. It derives context,
pending, latest error, emptiness and eligibility with computed getters. The page passes its refs
and actions to components. Components receive typed read-only props, emit semantic
events and use models only for the two editable values. `MessageList` accepts a
named empty slot so page-specific text stays in the page. `ChatInput` owns IME state
and focus because those concern its local DOM; it exposes a narrow focus method for Clear.

The composable exposes other state read-only and derives eligibility/options through
computed values. Controllers are per-invocation closure variables, separate from
rendered state. Clear/disposal invalidates before aborting, and all continuations
check identity. Scope cleanup removes browser listeners. See the
[feature guide](../features/chat.md) for details.

## Data flow and transport

```text
ChatInput / ModelSelector ↔ page-bound refs in useChat
ChatInput submit → useChat → feature API → /api proxy → NestJS → selected provider
                                        ← validated start/delta; terminal + EOF ←
MessageList ← associated turn/message update ← request-identity check
```

The API module is Vue-independent. It validates untrusted response shapes, maps
errors to safe local messages and owns deadline timers. Models are configured
metadata, not health probes; request DTOs contain current trimmed message, selected
alias and bounded prior complete answer pairs. The flat display list is the single
conversation store, with turn IDs and role-specific state; context is derived, not
copied into another store. One HTTP request can involve up to three backend calls.
There is no automatic retry or provider fallback. The
[canonical REST contract](../api/chat.md) records exact routes, errors, deadlines,
proxy/CORS conventions. The separate Phase 4 handoff was inspected on 2026-12-15
and matches that contract; live provider integration remains unverified.

[Global styles](../../src/app/styles.css) own typography and document focus; scoped
component styles own layout and wrapping. User text uses interpolation, never raw HTML. Assistant Markdown uses only sanitized renderer output. The textarea remains editable during pending work. Polite live regions report
catalog and generation status, while a separate hint reports browser offline state.

## Tooling boundaries

- [vite.config.ts](../../vite.config.ts) compiles Vue SFCs and resolves `@/` to `src/`.
- [tsconfig.app.json](../../tsconfig.app.json) declares the matching TypeScript alias and strict checking. The root TypeScript config references separate browser, Node tooling and test projects. Tests inherit the application's alias and strict settings.
- [vitest.config.ts](../../vitest.config.ts) merges the Vite configuration so tests use the same Vue compiler and alias, then selects jsdom and the test file pattern. Its explicit `.ts` import also works with native config loading; the Node TypeScript project allows these imports while emitting no files.
- [App.spec.ts](../../src/app/__tests__/App.spec.ts) mounts the actual root and page rather than stubbing out the page. Automatic unmounting cleans up each test instance.
- Vite serves and bundles the application. `vue-tsc` checks types separately, including `.vue` templates. The build script requires type checking to succeed first.
- [.nvmrc](../../.nvmrc) selects Node 26 LTS for local tooling. The Node TypeScript preset and `@types/node` match that runtime; the browser project retains its separate DOM configuration. Vite 8's default production target is Baseline Widely Available, not legacy browsers.
- ESLint checks code rules; Prettier owns formatting. The scaffold's Prettier integration avoids overlapping stylistic lint rules.

## Runtime, test and hosting boundaries

Runtime uses the real catalog/POST SSE transport; the Phase 4 JSON method is retained. The deterministic mock is imported
only by tests and the synthetic Fetch helper; failures never switch to mock mode.
Tests run without provider keys or network calls. Dependency versions and the lockfile are
unchanged by Phases 3 and 4; Phase 5 adds only Markdown-it and DOMPurify runtime dependencies.

The Vite development proxy forwards `/api` unchanged to port 3000. Production needs
a real same-origin reverse proxy; preview proxying is disabled. No frontend env
variables or provider credentials are needed. Backend startup/configuration belongs
to its separate repository. Live integration has not been verified.

Guest history stays in memory and disappears on clear/reload. On each explicit
send, bounded previous exchanges go to the selected provider through the backend,
including after a model switch. Selecting alone does not transfer dialogue.
Non-answer and failed guest turns stay visible but are excluded whole from later context.
Accounts use server-owned history and context. Guest migration, browser persistence,
an offline app shell and model SDKs are not introduced. The backend owns provider access and safety policy;
frontend display rules do not guarantee medically safe answers.

## Streaming boundaries and remaining integration

The [SSE contract](../api/chat-streaming.md) matches the backend handoff inspected
on 2026-12-22; live SSE compatibility still remains unverified. Requests are never silently downgraded. The parser is Vue-independent;
callbacks carry validated delivery events. The composable owns request identity and a
non-reactive text buffer, while the assistant record owns rendered partial/final text.
Only completed answer pairs enter context. See [streaming](../learning/sse-and-fetch-streams.md)
and [Markdown security](../learning/markdown-security.md) for the trust and lifecycle paths.

## Later work, not implemented

Router,
Pinia, remote caching, local persistence, PWA and synchronization
remain later tasks. This structure does not pre-create those modules.

See [fundamentals](../learning/vue-fundamentals.md),
[component communication](../learning/vue-component-communication.md),
[composables](../learning/vue-composables.md),
[reactivity](../learning/vue-reactivity.md),
[conversation context](../learning/conversation-context.md) and the [README](../../README.md).

## Phase 6 session and saved-data boundary

The page owns one [session](../../src/features/auth/useSession.ts), one useChat and
one [saved coordinator](../../src/features/chat/composables/useSavedChats.ts).
The coordinator's dependency on the conversations API expresses related chat
behavior; neither imports auth. The page passes the session's narrow authorization
capability. The token remains inside a closure. Changes to `sessionVersion` invalidate all
private UI and work on logout/account change. Cookie mutation coordination is
separate from cancellable bearer requests.

The coordinator owns active summary/revision and markers; useChat remains the sole
writable displayed-message owner. Private context is not rebuilt from displayed
pages. Account send snapshots use a different body builder, then reuse the existing
SSE parser, batching and sanitized renderer. Only protected GET may replay once;
writes never do. No persistence or new dependency was introduced in the frontend.
See [API/session contracts](../api/accounts-and-conversations.md) and
[learning note](../learning/accounts-and-async-cleanup.md).
