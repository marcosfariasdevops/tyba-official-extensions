# tyba-official-extensions

Read `README.md` first: its "What belongs here" rule decides whether an extension may live in this repo. Read `ARCHITECTURE.md` for structure and `STATE.md` for what works today.

## Gate

- Setup: Node 22, `npm ci`, and the tyba harness (`./gradlew :harness:installDist` in tyba beside this checkout, then `./gradlew --stop`; or set `TYBA_HARNESS`).
- Before committing: `sh scripts/check.sh` (typecheck, node tests, bundle, replay) and `mstack check`; run `mstack docs sync` after changing modules.
- Re-record a case live: `tyba-harness record --grant=<host> extensions/<name> <call> <case>`. Record against your own server or a throwaway one (Jellyfin runs in podman), never someone else's, and strip tokens and user names from the recording.

## Workflow

mstack manages the repo (`mstack.toml`, GitHub at `marcosfariasdevops/tyba-official-extensions` through `gh`, integration branch `dev`, default `master`). File an issue, work on `mstack branch <n>` or a worktree under `../tyba-official-extensions.worktrees/`, commit at each step, then `mstack pr open` and `mstack pr finish --push`. CI (`.github/workflows/ci.yml`) runs the alpha checks (typecheck, node tests, gitleaks) without mstack, whose source GitHub's runners cannot reach; the hooks run `mstack check`. `dev` is merged on GitHub, never locally.
