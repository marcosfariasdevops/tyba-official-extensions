# tyba-official-extensions

Read `README.md` first: its "What belongs here" rule decides whether an extension may live in this repo. Read `ARCHITECTURE.md` for structure, `STATE.md` for what works today and `docs/extensions/<name>.md` for each extension's details.

## Gate

- Setup: Node 22, `npm ci`, the tyba harness (`./gradlew :harness:installDist` in tyba beside this checkout, then `./gradlew --stop`; or set `TYBA_HARNESS`), and the hooks: `git config core.hooksPath scripts/hooks`.
- Hooks: commit-msg holds the header to Conventional Commits and adds `Refs #n` from a `<type>/<n>-<slug>` branch; pre-commit scans the staged change with gitleaks.
- CI (`.github/workflows/ci.yml`) runs the whole gate, `sh scripts/check.sh` (typecheck, node tests, bundle, replay), and gitleaks on every pull request. It builds the harness from tyba `dev` and caches it by tyba commit, so the first run after a tyba change takes a few minutes longer. Run `sh scripts/check.sh` locally before pushing a change to an extension to catch failures sooner.
- Re-record a case live: `tyba-harness record --grant=<host> extensions/<name> <call> <case>`. Record against your own server or a throwaway one (Jellyfin runs in podman), never someone else's, and strip tokens and user names from the recording.

## Workflow

GitHub (`marcosfariasdevops/tyba-official-extensions`) holds the issues, pull requests, CI and releases; `gh` reaches them. Integration branch and default branch `dev`, so a pull request into `dev` closes its issue on merge; `master` holds releases.

1. File an issue if there is none (`gh issue create`).
2. Branch from `dev` as `<type>/<n>-<slug>`, in a worktree for parallel work: `git worktree add -b <branch> ../tyba-official-extensions.worktrees/<type>-<n>-<slug> origin/dev`.
3. Commit at each step with Conventional Commits headers.
4. Push and open a draft pull request into `dev`: `gh pr create --base dev --draft`, with `Closes #n` in the body.
5. `dev` is merged on GitHub (`gh pr merge --merge <n>`), never locally. `master` gets a pull request from `dev` only when asked.
6. Remove the worktree with `git worktree remove <path>` once the pull request is merged.

A new extension adds a row to the table in `README.md`, a page in `docs/extensions/` and a line in `STATE.md`. Start it with `sh scripts/new-extension.sh <id> [starter|webview]`.

This repo is also the public example third parties copy (`docs/writing-an-extension.md`, `docs/own-repo.md`, `templates/`). When tyba's extension API gains a version, mirror it in `sdk/tyba.d.ts` (first line, and `API x.y.z` on each new field), add it to the version table in `docs/writing-an-extension.md`, and change a template if the new feature is what authors should use. The templates are part of the gate: keep them building and tested. The gate runs `scripts/check-api.mjs` against tyba `dev`'s `Api.kt` (also daily, in `.github/workflows/api-guidance.yml`): it fails until the SDK, the guide, the prompt, `README.md` and `ARCHITECTURE.md` name the new version and every new property is in the SDK. Declare content types per item, per feed and per source (`Item.type`, `FeedSection.type`, `SourceSpec.types`) in every extension that serves more than one type. A changed extension needs a higher `version`; recordings carry the version in the User-Agent, so update them with it.
