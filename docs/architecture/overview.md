# Architecture overview

## Implemented through Phase 2

This is a small Vue 3 single-page application with one temporary guest chat and local simulated replies. It uses TypeScript, Vite, plain CSS, ESLint, Prettier, Vitest and Vue Test Utils. There is no router or application state store.

```text
index.html                         Browser document and #app mount container
src/
  main.ts                          Application bootstrap and global stylesheet import
  app/
    App.vue                        Root component composing the chat page
    styles.css                     Global typography, sizing and focus styles
    __tests__/
      App.spec.ts                  Smoke test of the complete component tree
  pages/
    ChatPage.vue                   Reactive state, chat orchestration and scoped layout
    __tests__/ChatPage.spec.ts      Observable chat behavior and lifecycle tests
  features/chat/mocks/
    mock-reply.ts                  Vue-independent, cancellable local reply boundary
    __tests__/mock-reply.spec.ts    Fixture and cancellation contract tests
```

[index.html](../../index.html) loads [main.ts](../../src/main.ts) as an ES module. That module creates one Vue app from [App.vue](../../src/app/App.vue) and mounts it into `#app`. The root renders [ChatPage.vue](../../src/pages/ChatPage.vue), which calls [requestMockReply](../../src/features/chat/mocks/mock-reply.ts). There are no transport modules, extracted feature components or empty architecture directories.

The page owns the draft, message array, pending flag, error and IME composition state in instance-local refs. Character count, over-limit state and send eligibility are computed from those refs. Its nonreactive `AbortController` handle identifies the pending request; it is not UI state. The page-local message interface describes display records, not a server DTO. No second writable history exists.

The mock boundary owns its timer and abort listener, returns a Promise of plain text and has no Vue dependency. The page owns submission, user-facing errors and cleanup. Clearing or unmounting invalidates the current request before aborting it, so even an already-settled Promise cannot append stale text or reset a newer request's pending flag. See the [chat lifecycle](../features/chat.md) for the complete contract.

The UI retains its main landmark, headings, named conversation section and labeled textarea. A semantic form handles submission; a polite status region reports waiting and recoverable failure. The character count and validation help describe the input. Interpolation escapes both message roles as text; no HTML renderer is involved.

Global CSS lives at the application level because document typography and sizing apply across components. The page's scoped CSS owns its layout, wrapping and narrow-screen composer arrangement. No stylesheet or font is fetched from a third party.

## Dependency direction

The intended direction is **app → pages → features → shared**. Higher layers may import lower layers; lower layers must not import higher layers. It is a direction constraint, not a requirement to create every layer.

Currently **app → pages → features/chat/mocks** is implemented, plus the bootstrap module importing the app. Keeping orchestration in the page makes the reactive flow visible in one place; no behavior is reused enough to justify a composable or store. The mock module is extracted because timing, fixture selection and cancellation form a separately testable boundary that a future agreed API can replace. A shared layer and component extraction can follow when they have concrete consumers.

## Tooling boundaries

- [vite.config.ts](../../vite.config.ts) compiles Vue SFCs and resolves `@/` to `src/`.
- [tsconfig.app.json](../../tsconfig.app.json) declares the matching TypeScript alias and strict checking. The root TypeScript config references separate browser, Node tooling and test projects. Tests inherit the application's alias and strict settings.
- [vitest.config.ts](../../vitest.config.ts) merges the Vite configuration so tests use the same Vue compiler and alias, then selects jsdom and the test file pattern. Its explicit `.ts` import also works with native config loading; the Node TypeScript project allows these imports while emitting no files.
- [App.spec.ts](../../src/app/__tests__/App.spec.ts) mounts the actual root and page rather than stubbing out the page. Automatic unmounting cleans up each test instance.
- Vite serves and bundles the application. `vue-tsc` checks types separately, including `.vue` templates. The build script requires type checking to succeed first.
- [.nvmrc](../../.nvmrc) selects Node 26 LTS for local tooling. The Node TypeScript preset and `@types/node` match that runtime; the browser project retains its separate DOM configuration. Vite 8's default production target is Baseline Widely Available, not legacy browsers.
- ESLint checks code rules; Prettier owns formatting. The scaffold's Prettier integration avoids overlapping stylistic lint rules.

There is no backend contract to document yet. The frontend does not import backend source, call an API, persist data, or contain provider secrets or prompts. Local fixtures do not implement a health/topic safety policy.

## Planned, not implemented

Guest data currently stays in memory and resets on refresh. It must never be persisted or silently migrated into an account.

Feature components and composables can follow when they have a clear responsibility. Transport belongs in feature API modules after a backend contract is agreed. Router, Pinia, remote caching, signed-in history, local persistence, PWA support and synchronization remain separate future phases; none is implied by this structure.

See the [Vue learning guide](../learning/vue-fundamentals.md) for component execution and the [README](../../README.md) for setup and verification commands.
