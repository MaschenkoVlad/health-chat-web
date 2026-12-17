# Health & Beauty AI Assistant

An educational Vue frontend for general health, skincare, beauty, nutrition, sleep and wellbeing information. The backend is a separate NestJS repository.

## Current scope: Phase 4

The application provides one temporary guest chat using the real NestJS REST API.
It loads configured Gemini/Groq aliases from the backend catalog. Each explicit
send includes the current trimmed message, selected alias and up to four recent
complete `answer` pairs (at most 24,000 UTF-16 content units). Older dialogue stays
visible. Failed/pending/refusal/clarification/safety turns are excluded whole from
future context; after a clarification, restate the question.

All four server outcomes render as plain assistant text with a label. Failures stay
beside the original user message. Guest dialogue remains in memory; clear/reload
removes it. On Send, included previous exchanges go to the selected cloud provider,
including after switching models; selecting alone sends no dialogue. Clear aborts
browser waiting and invalidates late results, but cannot guarantee stopped provider
processing or deletion of information already sent.

Send with the button or Enter; Shift+Enter inserts a newline, and IME confirmation
does not submit. The raw draft limit is 2,000 UTF-16 code units including whitespace.
Over-limit text stays editable. Accepted text appears immediately; the next draft
remains editable while waiting. Catalog/answer failures are visible and recoverable
manually, with no automatic generation retry or provider fallback.

The real API is the only runtime mode. Phase 2's deterministic mock remains a test
fixture; `/error` is no longer a runtime command. Both user and model text render as
plain text. Use synthetic examples only. The app provides general information, not
diagnosis or treatment. There are no accounts, persistence, streaming, Markdown or
offline app-shell support. See the [chat guide](docs/features/chat.md).

## Prerequisites and setup

- Node.js **26.13.1 LTS** or later in the 26.x line, with npm **11.20.0** or later in the 11.x line. [.nvmrc](.nvmrc) pins the verified Node version; `package.json` declares the supported runtime range.
- Use npm and the included `package-lock.json` for reproducible installs.
- Optional editor support: [Vue - Official](https://marketplace.visualstudio.com/items?itemName=Vue.volar) for VS Code. Disable Vetur for this Vue 3 project.

If using nvm, run `nvm install` from the repository root when the pinned version is missing, then `nvm use` in each new shell. The project file does not change your global nvm default. Confirm `node --version` and `npm --version` before installing.

From the repository root, with the selected Node version active:

```sh
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite uses a strict port so it fails rather than silently switching origins when port 5173 is busy. Stop the server with Ctrl+C. For authorized dependency changes, use `npm install` and review both `package.json` and `package-lock.json`.

## Start the separate backend

Use another terminal in the backend repository, with **its own** pinned Node/npm
versions (the inspected backend uses Node 22/npm 10; this frontend uses Node 26/npm 11):

```sh
cd /path/to/health-chat-server
nvm use
npm ci
cp -n .env.example .env
npm run start:dev
```

Before starting, fill the backend's local `.env` according to its Phase 4 instructions
with an enabled provider and valid server-side configuration. Keep keys there, never
in this frontend or a `VITE_*` variable. If `.env` already exists, preserve it. The
frontend needs no env file. Do not submit real personal health data for development.

The dev server proxies `/api/*` unchanged to `http://127.0.0.1:3000`. If the backend
uses a different port, adjust the target in [vite.config.ts](vite.config.ts). No
cross-origin browser request is needed for this same-origin setup. If configuring
backend CORS, the exact frontend origin is `http://localhost:5173`, with no trailing
slash; `127.0.0.1` is a different hostname/origin.

Production hosting must provide a same-origin `/api` reverse proxy to NestJS.
`dist/` contains no proxy server. `npm run preview` has API proxying disabled and is
only for local bundle inspection unless an external proxy is provided.

The separate backend's Phase 4 API handoff was inspected read-only on 2026-12-15
and matches the [frontend contract](docs/api/chat.md): required `{ answer, outcome }`,
bounded history and UTF-16 limits. Turn requests use a 70-second client deadline
for the backend's default 60-second total deadline; the catalog keeps 10 seconds.
A Phase 3 `{ answer }` response is rejected as a contract mismatch.
Live integration has **not** been tested; no provider calls were authorized or made.
Missing/incompatible servers show safe errors, not mock runtime answers. See the
[manual smoke procedure](docs/features/chat.md#manual-smoke-test-requires-separate-authorization-for-inference).

## Commands

| Command                | Purpose                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `npm run dev`          | Start the Vite development server with hot updates.                                    |
| `npm run typecheck`    | Check application, Vue templates, tests and tool configuration with `vue-tsc --build`. |
| `npm run lint`         | Check code using ESLint; warnings also fail the command.                               |
| `npm run lint:fix`     | Apply ESLint's available automatic fixes.                                              |
| `npm run format`       | Format maintained source, configuration and documentation with Prettier.               |
| `npm run format:check` | Check formatting without rewriting files.                                              |
| `npm run test:unit`    | Run Vitest in interactive watch mode.                                                  |
| `npm run test:ci`      | Run tests once and exit.                                                               |
| `npm run build`        | Run type checking, then create the production bundle in `dist/`.                       |
| `npm run preview`      | Serve the already-built `dist/` locally, normally on port 4173.                        |

Run the acceptance checks with:

```sh
npm run typecheck
npm run lint
npm run format:check
npm run test:ci
npm run build
```

The [shell smoke test](src/app/__tests__/App.spec.ts) mounts the real component tree.
[Page tests](src/pages/__tests__/ChatPage.spec.ts),
[component tests](src/features/chat/components/__tests__/components.spec.ts),
[composable tests](src/features/chat/composables/__tests__/useChat.spec.ts) and
[API tests](src/features/chat/api/__tests__/chat.api.spec.ts) cover the catalog,
models/events/slots, input/IME, optimistic messages, failures, exact request payloads,
response validation, deadlines, cancellation and stale results.
[Context tests](src/features/chat/__tests__/conversation-context.spec.ts) cover whole-pair
eligibility, chronological suffix selection, exact Unicode bounds and no mutation. Mock fixture tests
remain. Tests use fake Fetch/API responses, never real providers. jsdom does not
verify visual layout, actual OS IME or screen-reader behavior.

Verification after the Node LTS toolchain update (2026-11-26): a clean installation from the lockfile with strict engine and peer checks, type checking, lint, formatting, the smoke test and the production build passed on Node 26.13.1 / npm 11.20.0. The built app was also checked in the installed headless Chrome at 1280, 390 and 320 CSS pixels: Vue mounted, controls remained disabled, no horizontal overflow or runtime exceptions were detected, and screenshots were inspected. This was a one-off check; no browser test framework was added.

Phase 2 verification (2026-11-27): all 24 tests, type checking, lint, formatting and production build passed. A one-off check against the production preview in installed headless Chrome exercised native Send clicks, Enter/Shift+Enter, pending duplicate prevention, `/error` recovery, pending clear, over-limit validation, safe text rendering and reload reset. Layout checks at 1280, 390 and 320 CSS pixels found no horizontal overflow; desktop and narrow-screen screenshots were inspected. No runtime exceptions or Fetch/XHR/EventSource requests occurred. IME guards were covered with synthetic unit events, not a real OS input method; no screen-reader session was performed. No browser dependency was added.

Phase 3 verification (2026-12-07): all **87 tests** in six files, type checking,
ESLint, formatting and production build passed. A one-off installed headless Chrome
check against the production bundle intercepted every chat API request with synthetic
responses. It exercised catalog recovery/empty/single-model states, model selection,
exact request payloads, Send and native Enter/Shift+Enter, pending duplicate prevention,
error recovery, over-limit validation, safe text, focus preservation, pending clear
and reload reset. Layout checks at 1280, 390 and 320 CSS pixels found no horizontal
overflow; desktop and 320-pixel screenshots were inspected. No runtime exceptions or
external requests occurred. No browser dependency was added. Actual OS IME and a
screen-reader session were not tested; live backend/provider verification is pending.

Phase 4 frontend verification (2026-12-15): all **131 tests** in seven files,
type checking, ESLint, formatting and production build passed on Node 26.13.1 /
npm 11.20.0. The diff passed whitespace checks and all 117 local documentation
link targets were checked. Deterministic fixtures cover bounded context, all outcomes,
request snapshots, provider switching, timeout and late completions after clear/unmount.
No real backend/provider calls or paid calls were made. Browser layout, actual OS IME
and screen-reader behavior were not rechecked for Phase 4; live integration remains
unverified. The backend handoff matches the implemented contract. Phase 5 was not started.

Formatting deliberately excludes contributor-owned `AGENTS.md` files and [documentation guidelines](docs/agent/documentation-guidelines.md) so routine formatting preserves their contents.

## Foundation and compatibility

Current locked versions:

| Tool                            | Version                |
| ------------------------------- | ---------------------- |
| Vue                             | 3.5.46                 |
| TypeScript / vue-tsc            | 6.0.3 / 3.3.14         |
| Vite / Vue plugin               | 8.4.0 / 6.0.11         |
| Vitest / Vue Test Utils / jsdom | 5.1.2 / 2.6.0 / 31.0.1 |
| ESLint / Prettier               | 10.15.0 / 3.10.1       |

The foundation was generated with the official [create-vue 3.16.0](https://github.com/vuejs/create-vue/tree/v3.16.0) in a separate temporary directory:

```sh
npm exec --yes --package=create-vue@3.16.0 -- create-vue health-chat-phase1-scaffold --typescript --vitest --eslint --prettier --bare
```

This is a provenance command, not a setup step to repeat in this repository. Only the needed configuration files were copied; existing instructions and README were preserved and the README was then expanded. Demo assets and the optional Vue DevTools plugin were not retained.

The toolchain was subsequently refreshed for Node 26 LTS, including the matching Node TypeScript preset and type declarations. Exact versions are recorded in `package-lock.json`; inspect direct dependencies with `npm ls --depth=0`.

TypeScript intentionally stays on `~6.0.3`: the current [typescript-eslint support range](https://typescript-eslint.io/users/dependency-versions/) is `>=4.8.4 <6.1.0`, so TypeScript 7 is not yet a supported upgrade for this configuration. Packages already at their latest compatible releases were retained. The old Vite override and compatibility pins for older Node/TypeScript versions were removed; Vitest 5 uses the project's Vite as a required peer dependency.

Known tooling limitations as of 2026-11-26: `npm audit` reports five moderate findings in the development-only Vue Test Utils → js-beautify → editorconfig/glob/minimatch dependency chain, with no high or critical findings. `npm audit --omit=dev` reports none. The latest Vue Test Utils still includes this chain; npm's suggested forced fix downgrades it to 2.4.11, whose dependency tree also reported moderate findings during initialization. No forced audit fixes or major transitive overrides were applied.

On macOS, npm 11.20 may report that the optional `fsevents` installation script has no `allowScripts` decision. No install-script policy was added by this upgrade; review that package before changing your npm script policy.

## Project guides

- [Agent instructions](AGENTS.md)
- [Documentation guidelines](docs/agent/documentation-guidelines.md)
- [Architecture overview](docs/architecture/overview.md)
- [Temporary guest chat](docs/features/chat.md)
- [Chat REST contract](docs/api/chat.md)
- [Vue fundamentals for a React developer](docs/learning/vue-fundamentals.md)
- [Vue component communication](docs/learning/vue-component-communication.md)
- [Vue composables and async ownership](docs/learning/vue-composables.md)
- [Vue reactivity, watchers and request snapshots](docs/learning/vue-reactivity.md)
- [Conversation context and guardrail outcomes](docs/learning/conversation-context.md)

The next learning step is to trace bounded context, then add a computed context-length display (exercise in the reactivity guide). Streaming is a separate future task with its own agreed contract; accounts, persistence and PWA support remain later phases.
