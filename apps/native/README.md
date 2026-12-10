# Tenzi (apps/native)

The desktop and mobile app for Ticketer: a [Tauri 2](https://v2.tauri.app) shell around the web app's pages, built
client-only from `apps/web` with `NUXT_TARGET=native`. Identifier `llc.chiba.tenzi`.

| Path                                  | What                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `src-tauri/src/core.rs`               | Plain logic with unit tests: addresses, PKCE, the OAuth redirect, versions, file names |
| `src-tauri/src/auth.rs`               | Saved servers, sign-in through the system browser, token refresh and sign-out          |
| `src-tauri/src/secure_store.rs`       | Refresh tokens in the OS credential store (keyring-core)                               |
| `src-tauri/src/proxy.rs`              | The `server` protocol for files, downloads, external links, notifications              |
| `src-tauri/src/tray.rs`, `updates.rs` | Desktop tray and close-to-tray; updates (desktop updater, Android check)               |
| `scripts/tauri.mjs`                   | Runs the Tauri CLI with signing from the environment and an untracked config overlay   |
| `store/`                              | What each app store needs before publishing                                            |
| `icons/icon.svg`                      | Source of every icon (`pnpm --filter @ticketer/native icons`)                          |

```sh
pnpm native:dev      # from the repository root
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

`cargo` needs the pages built first (`pnpm native:frontend`), because the app embeds them.

Docs: [Build the apps](../docs/guide/build-apps.md), [Install the apps](../docs/guide/apps.md),
[Use the apps](../docs/use/apps.md).
