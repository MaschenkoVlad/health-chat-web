# Health & Beauty AI Assistant

An educational Vue frontend for general health, skincare, beauty, nutrition, sleep and wellbeing information. The backend is a separate NestJS repository.

## Current scope: Phase 1

The application renders a single static chat shell: a title, description, empty conversation, labeled disabled message input and disabled Send button. The interface explains that chat is not connected yet.

There are no messages, mock responses, backend requests, accounts, persistence or offline support. The app is informational, not a diagnostic or prescribing tool. No environment variables, credentials or provider SDKs are needed.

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

Open the local URL printed by Vite (normally `http://localhost:5173`). Stop the server with Ctrl+C. For authorized dependency changes, use `npm install` and review both `package.json` and `package-lock.json`.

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

The [shell smoke test](src/app/__tests__/App.spec.ts) mounts the real root component in jsdom and checks the empty state, labels, disabled controls and their explanatory text. jsdom does not verify visual layout or replace a browser check. `preview` is a local inspection server, not a production hosting service.

Verification after the Node LTS toolchain update (2026-11-26): a clean installation from the lockfile with strict engine and peer checks, type checking, lint, formatting, the smoke test and the production build passed on Node 26.13.1 / npm 11.20.0. The built app was also checked in the installed headless Chrome at 1280, 390 and 320 CSS pixels: Vue mounted, controls remained disabled, no horizontal overflow or runtime exceptions were detected, and screenshots were inspected. This was a one-off check; no browser test framework was added.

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
- [Vue fundamentals for a React developer](docs/learning/vue-fundamentals.md)

The next separate task is a reactive, in-memory mock chat using `ref`, `v-model`, events and `v-for`. Phase 1 does not implement that behavior.
