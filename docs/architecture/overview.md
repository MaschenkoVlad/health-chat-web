# Architecture overview

## Implemented in Phase 1

This is a small Vue 3 single-page application with one static page. It uses TypeScript, Vite, plain CSS, ESLint, Prettier, Vitest and Vue Test Utils. There is no router or application state store.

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
    ChatPage.vue                   Static chat shell and scoped page layout
```

[index.html](../../index.html) loads [main.ts](../../src/main.ts) as an ES module. That module creates one Vue app from [App.vue](../../src/app/App.vue) and mounts it into `#app`. The root renders [ChatPage.vue](../../src/pages/ChatPage.vue). There are no transport modules, feature components or empty architecture directories.

The page owns static display text and semantic markup: a main landmark, headings, a named conversation section, an explicitly labeled textarea and native disabled controls. The unavailable-message explanation is connected to both controls with `aria-describedby`. The status is fixed copy, not a network health check. The form has no submission handler, and Send is a disabled `type="button"`.

Global CSS lives at the application level because document typography and sizing apply across components. The page's scoped CSS owns its layout, wrapping and narrow-screen composer arrangement. No stylesheet or font is fetched from a third party.

## Dependency direction

The intended direction is **app → pages → features → shared**. Higher layers may import lower layers; lower layers must not import higher layers. It is a direction constraint, not a requirement to create every layer.

Currently only **app → pages** is implemented, plus the bootstrap module importing the app. Feature code will be added when chat has real behavior. Shared code will be extracted when it is reusable across responsibilities. This keeps the initial page easy to inspect without speculative abstractions.

## Tooling boundaries

- [vite.config.ts](../../vite.config.ts) compiles Vue SFCs and resolves `@/` to `src/`.
- [tsconfig.app.json](../../tsconfig.app.json) declares the matching TypeScript alias and strict checking. The root TypeScript config references separate browser, Node tooling and test projects. Tests inherit the application's alias and strict settings.
- [vitest.config.ts](../../vitest.config.ts) merges the Vite configuration so tests use the same Vue compiler and alias, then selects jsdom and the test file pattern. Its explicit `.ts` import also works with native config loading; the Node TypeScript project allows these imports while emitting no files.
- [App.spec.ts](../../src/app/__tests__/App.spec.ts) mounts the actual root and page rather than stubbing out the page. Automatic unmounting cleans up each test instance.
- Vite serves and bundles the application. `vue-tsc` checks types separately, including `.vue` templates. The build script requires type checking to succeed first.
- [.nvmrc](../../.nvmrc) selects Node 26 LTS for local tooling. The Node TypeScript preset and `@types/node` match that runtime; the browser project retains its separate DOM configuration. Vite 8's default production target is Baseline Widely Available, not legacy browsers.
- ESLint checks code rules; Prettier owns formatting. The scaffold's Prettier integration avoids overlapping stylistic lint rules.

There is no backend contract to document yet. The frontend does not import backend source, call an API, store data, or contain provider secrets or prompts.

## Planned, not implemented

The next phase can keep the temporary guest draft and messages in component refs. Guest data must remain in memory and may reset on refresh. It must not be persisted or silently migrated into an account.

Feature components and composables can follow when they have a clear responsibility. Transport belongs in feature API modules after a backend contract is agreed. Router, Pinia, remote caching, signed-in history, local persistence, PWA support and synchronization remain separate future phases; none is implied by this structure.

See the [Vue learning guide](../learning/vue-fundamentals.md) for component execution and the [README](../../README.md) for setup and verification commands.
