# AGENTS.md — Frontend

## 1. Project and purpose

Health & Beauty AI Assistant is a small educational application that provides general information about health, skincare, cosmetics, nutrition, sleep, hygiene and healthy lifestyles. The backend enforces the topic and safety policy. The frontend presents the chat, manages interaction and eventually supports offline access to saved conversations.

The developer is experienced with React and TypeScript but is learning Vue from scratch. The educational goals are as important as the working application: explain Vue-specific mechanisms, prefer idiomatic Vue over React translations, and keep code understandable and reviewable. The backend is a separate NestJS repository. Do not assume a monorepo or import its source code.

## 2. Technology decisions

| Area | Target technology | When to introduce |
| --- | --- | --- |
| Framework | Vue 3, TypeScript, Vite, Single-File Components | Initial setup |
| Component API | Composition API, `<script setup lang="ts">` | Initial setup |
| Styling | Plain/scoped CSS for fundamentals; Tailwind CSS and shadcn-vue | After basic components are understood |
| Communication | REST, Fetch API; SSE-framed streaming over fetch | Basic integration / streaming |
| Routing | Vue Router | When additional routes are needed |
| Client runtime state | Pinia | When shared runtime state warrants it |
| Persistent local data | IndexedDB, Dexie.js | After authentication and saved history |
| Remote server state | TanStack Vue Query | When remote queries and caching warrant it |
| Offline app shell | Service Worker, Cache API, Workbox, vite-plugin-pwa | PWA phase |
| Synchronization | Client-side outbox, explicit REST sync contract | After local and server persistence |
| Testing | Vitest, Vue Test Utils; Playwright for E2E | From the first relevant feature |
| Tooling | ESLint, Prettier, vue-tsc, package manager and CI as configured | Initial setup / as needed |

Use the versions actually installed in the repository. Consult official documentation matching those versions before using version-sensitive APIs. Do not upgrade packages, change the package manager or introduce dependencies without a concrete need and approval if they are outside the current task.

LLM providers are Google Gemini and Groq. All calls to their APIs go through the backend. Do not add provider SDKs, API keys, model system prompts or direct cloud-model requests to the frontend. Model IDs and capabilities come from a backend-controlled catalog when that feature exists.

## 3. Scope and product rules

- Start with one chat page, a single temporary conversation and mock responses. Implement the backend connection in its own phase.
- Guests may use a single temporary chat without signing in. Keep guest conversation content in memory; do not persist it in IndexedDB, localStorage or a server history database. A refresh may reset the chat. Do not silently migrate guest conversations into an account.
- Registered users will later be able to create multiple conversations, persist history, rename/delete chats and access previously synchronized data offline.
- Offline means the installed/cached app shell and locally available data remain usable after initial online setup. Gemini and Groq generation requires connectivity. Offline registration, fresh login, cloud inference and remote authorization are not available.
- In the first offline implementation, save drafts locally for signed-in users and provide manual retry/send. Never send a queued LLM request automatically without explicit product approval and user consent. Ordinary authorized CRUD synchronization may be automated in a later phase.
- Settings and usage pages, model selection, tool-call display and source citations are later features, not initialization tasks.
- Use synthetic health-related examples. The app is informational, not a diagnostic or prescribing tool. Do not add medical profiling, payments, admin panels, browser-hosted LLMs or additional providers unless explicitly requested.

## 4. Architecture — lightweight feature-based modular SPA

Use a simple organization by feature, not full Feature-Sliced Design, Clean Architecture or a frontend-wide hexagonal architecture. Introduce directories only when they contain real code. A single small feature may remain flat until splitting it improves readability.

Illustrative initial structure (not a scaffolding mandate):

```text
src/
  main.ts
  app/
    App.vue
  pages/
    ChatPage.vue
  features/
    chat/
      components/
      composables/
      api/
      types.ts
  shared/
    ui/
    utils/
```

Later, add `app/router/`, `layouts/`, `features/auth/`, `features/conversations/`, `features/settings/`, `features/usage/`, `shared/api/`, `shared/database/`, `shared/sync/` and other folders only as needed.

Dependency direction: `app → pages → features → shared`. Higher layers may import lower layers; shared code must never import app, pages or features. Avoid cycles, unrelated feature-to-feature coupling and large barrel files. Compose independent features at page/app level; extract shared code only when genuinely reusable. Keep feature-specific repositories and state inside their owning feature unless a shared infrastructure boundary is justified.

### Responsibilities

- **App:** startup, router and global plugin registration.
- **Pages/layouts:** route-level composition and coordination; no low-level persistence or transport implementation.
- **Components:** render state, accept typed props, emit semantic events and handle local UI behavior. Keep them focused; do not force every component to be presentational.
- **Composables:** reusable reactive behavior, lifecycle-aware subscriptions, streaming and UI orchestration.
- **API modules:** HTTP transport, DTO mapping and error normalization. Vue components do not call provider APIs or implement HTTP protocol details.
- **Repositories:** encapsulate actual IndexedDB/Dexie queries and transactions when introduced. Use explicit interfaces only where they add a useful seam; do not create wrappers around every trivial method.
- **Shared:** domain-independent UI, utilities and infrastructure. No speculative generic framework.

## 5. Vue engineering rules

- Prefer `<script setup lang="ts">`, `defineProps`, `defineEmits` and typed `defineModel` where appropriate. Use `withDefaults` or supported reactive props destructuring consistent with the installed Vue version.
- Use `ref` for simple/reassignable state and `reactive` for suitable object state. Explain `.value`, template unwrapping, proxy behavior and destructuring pitfalls when first encountered.
- Use `computed` for derived state; use `watch`/`watchEffect` for genuine side effects, not as a replacement for computed values. Register cleanup for stale asynchronous work. Avoid deep watchers by default.
- Keep props read-only and avoid mutating parent-owned state. Use stable keys for lists and semantic event names. Prefer declarative templates; use render functions only when appropriate or in an isolated learning example.
- Use template refs and `nextTick` for necessary DOM access. Do not model Vue's `setup` as a React render function or blindly reproduce `useMemo`, `useCallback` or `useEffect` patterns.
- Scope timers, listeners, subscriptions and fetch cancellation to their owners; dispose via lifecycle/scope cleanup. Avoid accidental shared mutable state in composables.
- Use `provide/inject` for scoped dependency/context sharing when justified, with typed injection keys. Do not turn it into a universal state store.
- Use Vue Router for route state and navigation, not an invented routing abstraction. Client guards are UX only; never treat them as authorization.
- Keep templates readable, TypeScript strict and accessible HTML semantic. Support keyboard navigation, focus, visible loading/error/offline states and sensible responsive behavior. Avoid `any`, unjustified assertions, unexplained `!` and disabled type/lint rules.
- Render LLM Markdown as untrusted content. Disable raw HTML or sanitize it; validate link protocols. Never use unrestricted `v-html` on user/model data.

### State ownership

| Data | Owner |
| --- | --- |
| Input draft for guest, dialogs, temporary UI | Component refs or feature composable |
| Active generation, connection status, shared UI | Composable; Pinia only if shared across views |
| Signed-in saved history and offline drafts | IndexedDB/Dexie once introduced |
| Remote model catalog and usage statistics | TanStack Vue Query when introduced |
| Auth session status | Auth store/runtime state, reconciled with backend |
| URL and conversation route | Vue Router |
| HTML/JS/CSS/static assets | Service Worker/Cache API |

Do not maintain independent writable copies of the same history in Pinia, Dexie and Vue Query. Define ownership for each datum and derive views from it. Dexie `liveQuery()` subscriptions must be disposed. Persist finalized assistant responses or explicit interrupted state, not an unbounded transaction/write per streamed token.

## 6. API, streaming and offline rules

- Follow the agreed backend contract; document request/response types and streaming event names. Never invent an endpoint or claim the integration works without verification. Treat server payloads as untrusted and validate at meaningful boundaries.
- Use `fetch` for a POST with SSE-framed response if that is the agreed protocol. Native `EventSource` only supports GET; do not use it as if it supports POST bodies. Handle fragmented frames, terminal events, abort, network failure and incomplete responses.
- Associate a generation with its conversation/request ID. Prevent stale chunks from updating another chat. Stop Generation must abort the request; preserve partial text only with an explicit status. Do not auto-retry an ambiguous generation failure.
- Never store bearer tokens, refresh tokens or provider secrets in IndexedDB or localStorage. Respect the backend session/cookie contract, credentials and CSRF policy.
- `navigator.onLine` is a hint, not proof the API is reachable. Distinguish offline, unreachable API, auth expiry and provider failure.
- IndexedDB is not a security boundary or guaranteed permanent storage. Separate account data by user identity; clear private data and cancel/partition outstanding operations on logout/account switch. Do not expose cached data from a previous user. Handle quota failures, migrations and unavailable storage.
- Cache versioned application assets, not authenticated API responses, SSE streams or medical conversation responses in the Service Worker. Support safe update behavior and a navigation fallback for SPA routes. Offline support begins only after successful cache preparation.
- Later sync: atomically save the local mutation and outbox entry; use stable IDs, idempotency keys, bounded retries/backoff, explicit deletion semantics and a documented conflict policy. Server authorization applies to every replay. Do not imply background sync is universally supported.

## 7. Educational roadmap and limits

Implement only the phase or task requested by the developer. This list describes intended progression, not an instruction to implement all phases now.

1. Bootstrap: Vue, Vite, TypeScript, lint/format, basic SFC and tests as appropriate.
2. Mock chat: templates, directives (`v-if`, `v-for`, `v-show`, `v-bind`, `v-on`, `v-model`), events/modifiers, refs, reactive, computed, styling.
3. Component communication: props/emits, models, slots, template refs, fallthrough attrs, lifecycle and focused composables; connect REST chat.
4. Streaming: fetch stream, cancellation, watcher cleanup, auto-scroll, Markdown and error states.
5. Accounts and routing: Vue Router, Pinia, authenticated conversation UI; add remote server-state management only when useful.
6. Local persistence: native IndexedDB learning example, Dexie schema, indexes, migrations, transactions, liveQuery, offline drafts.
7. PWA: precache, manifest, offline UX, update lifecycle and offline tests.
8. Sync: outbox, idempotency, retries, conflict handling and account isolation.
9. Agent/RAG UI: display tool calls and sources; use slots, dynamic/async components, Teleport, transitions and directives where they solve real problems.
10. Performance and advanced Vue: profiling, render internals, lazy routes and long-list optimization only when measured; test and prepare for deployment.

Cover Options API, advanced reactivity (`shallowRef`, `markRaw`, `toRaw`, `effectScope`, etc.), render functions/JSX, KeepAlive, Suspense, plugins, SSR/SSG/hydration and Vuex conceptually or in isolated examples when they do not belong in production code. Do not install Nuxt, Vuex or an extra architectural framework solely to demonstrate them. Note experimental or version-dependent APIs. Do not claim this project covers every Vue API.

## 8. Testing and quality

- Add tests alongside meaningful behavior, not only in a final phase. Prefer Vitest for logic/composables, Vue Test Utils for component contracts and Playwright for browser-level workflows.
- Mock network boundaries and use deterministic fixtures. Test loading/error/empty states, prop/emits behavior, cancellation, wrong-conversation chunks and untrusted Markdown as applicable.
- When persistence/sync is introduced, test migrations, transactions, refresh offline, reconnect, duplicate replay, logout/account switching and failure recovery. Browser offline E2E tests should run against a production build with an active Service Worker and prepared cache.
- Run repository scripts for type checking (`vue-tsc` where configured), lint, tests and build as relevant. Do not claim checks passed unless actually executed. Never remove tests or suppress errors to make checks pass.

## 9. Documentation (mandatory)

Follow [docs/agent/documentation-guidelines.md](docs/agent/documentation-guidelines.md). Documentation is part of the implementation, not an optional follow-up. Write technical code and docs in English; explain the work in English to the developer unless requested otherwise.

Document important public contracts, non-obvious functions/composables, architecture boundaries and learning concepts. Include React comparisons where they clarify differences in Vue. Explain why and limitations rather than paraphrasing syntax. Keep all internal references and official documentation links accurate.

## 10. Agent workflow and completion criteria

1. Read this file, applicable nested instructions, documentation guidelines, README, package manifest and existing relevant code. If the repository is empty, do not invent existing files or completed work.
2. Identify the requested phase, requirements and actual repository state. State important assumptions, propose the smallest coherent change and identify new dependencies or contract changes before making them. Ask only for blocking or material decisions; do not silently expand scope.
3. Implement only requested work; preserve unrelated edits. Do not overwrite existing documentation or configuration unnecessarily. Do not commit secrets, perform destructive operations or push/deploy without authorization.
4. Update relevant documentation and tests within the same change. Add new files only when useful; do not pre-create the target architecture or generate placeholder modules/docs for future phases.
5. Run appropriate available checks and inspect the diff. Report any skipped/failed checks or limitations.
6. Provide a concise summary in English: what changed, key files, Vue concepts and their React differences when relevant, important design decisions/trade-offs, checks/results, and the next recommended learning step. Include one small self-study exercise when helpful. Mark a roadmap item complete only when its acceptance criteria are met; do not advance automatically.

A task is done when the requested behavior works, important boundaries are typed and tested appropriately, related docs are current, and limitations are disclosed. Prioritize correctness, clarity, security and learning over breadth.
