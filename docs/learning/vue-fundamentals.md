# Vue fundamentals for a React developer

## Learning objective

Trace this Vue 3.5 application's startup, distinguish component setup from rendering, and explain what Vite and TypeScript each check. This phase intentionally uses static copy before introducing reactivity.

## From the browser document to the page

[index.html](../../index.html) contains `#app` and loads [src/main.ts](../../src/main.ts). The entry point imports global CSS, creates the Vue application and mounts its root component:

```ts
createApp(App).mount('#app')
```

`createApp` creates an application instance with its own configuration and component tree. `mount` renders that tree into the existing container. There is one app here. The React analogy is `createRoot(container).render(<App />)`, but Vue receives a component definition rather than a JSX element.

[App.vue](../../src/app/App.vue) imports and renders [ChatPage.vue](../../src/pages/ChatPage.vue). Component imports in `<script setup>` are directly available as template tags; there is no registration object to maintain.

## Single-File Components and setup

A `.vue` file is a Single-File Component (SFC). It can contain a `<script setup lang="ts">` block, a `<template>` and a `<style>` block. Vite's Vue plugin compiles these into JavaScript and CSS; browsers do not execute `.vue` source directly.

In `ChatPage.vue`, the setup block declares `connectionNotice`. The template displays it with `{{ connectionNotice }}`. `lang="ts"` enables TypeScript syntax and tooling; a plain constant is enough because this copy never changes.

`<script setup>` is compiler syntax for component setup. Its instance initialization runs when a component instance is created. Imports remain module imports. Vue separately compiles the template into rendering code; subsequent reactive updates do not rerun all setup statements. Remounting creates a new instance and runs setup again.

A React function component's body participates in rendering and can run repeatedly. Treating Vue setup as that function body leads to incorrect expectations about derived values and side effects. Setup establishes the instance; rendering reads its state. See the official [script setup documentation](https://vuejs.org/api/sfc-script-setup.html).

## Templates instead of JSX

Vue templates use HTML-based syntax: `class`, `for` on labels, and interpolation with double braces. React JSX uses `className`, `htmlFor`, and `{expression}`. Both can compose imported components, but Vue templates are compiled with framework-specific semantics.

In the current page, `disabled` is a literal native boolean attribute, not reactive state. A future `:disabled="isSending"` would bind an expression; writing `disabled="false"` still disables a native control because the attribute is present. Interpolation renders text, not raw HTML.

The form controls have labels and explanatory text even while disabled. Native disabled controls cannot be edited or activated and are normally skipped during keyboard tab navigation. This shell does not pretend to send anything.

## Scoped and global CSS

`ChatPage.vue` uses `<style scoped>`. The SFC compiler adds generated attributes to elements and matching selectors, so page rules target that component. This is not Shadow DOM or React CSS Modules: class names stay readable, and no imported `styles` object is needed.

Scoping is not total isolation. Global rules still apply, inherited properties still inherit, and a child component's root can receive both parent and child scoped styles. Document-wide styles therefore live explicitly in [app/styles.css](../../src/app/styles.css). See [Vue's scoped CSS explanation](https://vuejs.org/api/sfc-css-features.html#scoped-css).

## Vite, Vue and type checking

Vue supplies components, rendering and reactivity. Vite 8 supplies the development server, hot updates and production bundling; `@vitejs/plugin-vue` teaches it to compile SFCs. Vite also works with React, so it is not the component framework. Vite 8 uses Rolldown and Oxc internally; the application still uses the same SFCs and Composition API.

Vite transpiles TypeScript into executable JavaScript without validating all types. `npm run typecheck` uses `vue-tsc --build` to check TypeScript and Vue templates. A page loading in the dev server is not proof that it passes type checking. `npm run build` explicitly runs the type checker before Vite builds `dist/`.

The `@/` alias appears in both [Vite configuration](../../vite.config.ts) and [TypeScript configuration](../../tsconfig.app.json): one resolves runtime build imports, the other informs static analysis. Vitest merges Vite's configuration and mounts the real app with Vue Test Utils. Its jsdom environment simulates browser APIs but does not measure layout.

## Self-check and next task

Trace `index.html → main.ts → App.vue → ChatPage.vue`. Change the static notice, observe the dev server update, then restore it. Explain why this edit needs neither React state nor a Vue `ref`, and why the smoke test checks that notice.

The next separate task is an in-memory mock chat using `ref`, `v-model`, events and `v-for` with stable message keys. At that point, learn `.value` in script versus template unwrapping. Do not add that behavior as part of Phase 1.

## References

- [Vue 3: application creation](https://vuejs.org/guide/essentials/application.html)
- [Vue 3: Single-File Components](https://vuejs.org/guide/scaling-up/sfc.html)
- [Vue 3: TypeScript tooling](https://vuejs.org/guide/typescript/overview.html)
- [Vite 8 guide](https://vite.dev/guide/)
- [Vite 8 migration and browser targets](https://vite.dev/guide/migration)
- [Vitest 5 guide](https://vitest.dev/guide/)
- [Vue Test Utils 2: mounting and assertions](https://test-utils.vuejs.org/guide/essentials/a-crash-course.html)

These references match the installed major versions. Use `package-lock.json` for exact versions, and check version notes before adopting APIs from newer documentation.
