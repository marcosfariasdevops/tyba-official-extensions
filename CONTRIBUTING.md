# Contributing

Thanks for helping with tyba's official extensions. Want to publish extensions of your own instead? Copy this repo's tooling: [docs/own-repo.md](docs/own-repo.md). Bugs and requests for a new source go in the [issues](https://github.com/marcosfariasdevops/tyba-official-extensions/issues); security problems go through [SECURITY.md](SECURITY.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). A problem with the tyba app itself (the reader, the player, how extensions are loaded or sandboxed) goes to [tyba](https://github.com/marcosfariasdevops/tyba/issues).

## Before you start

Read the ["What belongs here"](README.md#what-belongs-here) rule first: an extension lives in this repo only if it serves a server the user runs with their own content, or public-domain or openly licensed media from the publisher's own API or feed. Nothing that scrapes a commercial site, works around a paywall, DRM or sign-in, or ignores a source's terms for automated clients gets in, however it is written. [`docs/research/sources.md`](docs/research/sources.md) surveys the candidates and their terms.

For anything beyond a small fix, open an issue first and say what you plan, so we can agree on the approach before you spend time on it. For a new source, say why it meets the rule and link its terms. [AGENTS.md](AGENTS.md) holds the full rules; this page is the short version.

## Building and checking

You need Node 22 and the tyba harness, built from a tyba checkout beside this one (or point `TYBA_HARNESS` at it):

```sh
npm ci
(cd ../tyba && ./gradlew :harness:installDist && ./gradlew --stop)
git config core.hooksPath scripts/hooks   # Conventional Commits header and a gitleaks scan
sh scripts/check.sh                       # typecheck, node tests, bundle, replay every recording offline
```

CI runs the whole gate, `sh scripts/check.sh` (typecheck, node tests, bundle, replay), and gitleaks on every pull request. Run `sh scripts/check.sh` yourself before pushing a change to an extension to catch failures sooner.

## Recordings

Tests replay recorded HTTP exchanges. Record only against your own server or a throwaway one (Jellyfin runs in podman), never someone else's, and strip tokens, user names, server ids and addresses from the recording before you commit it. The pre-commit hook and CI scan for secrets, but they do not know what your user name is.

## Adding an extension

Start with `sh scripts/new-extension.sh <id>` and read [docs/writing-an-extension.md](docs/writing-an-extension.md). An extension is `extensions/<name>/`: `manifest.json`, `src/index.ts` and `tests/`. `sdk/tyba.d.ts` declares what it sees. Ask in the manifest for only the domains the source needs. A new extension also adds a row to the table in [README.md](README.md), a page in `docs/extensions/` (what it serves, how it filters, why it belongs here) and a line in [STATE.md](STATE.md).

## Commits and pull requests

- Branch from `dev` as `<type>/<n>-<slug>` (`feat/3-jellyfin`), and open the pull request into `dev`, not `master`.
- Commit headers follow [Conventional Commits](https://www.conventionalcommits.org/): `fix(jellyfin): sign in again after a 401`. The commit-msg hook checks them.
- Keep a pull request to one change, and say in its description which issue it closes (`Closes #12`).
- CI runs on the pull request and has to pass before it is merged. Don't rebase a branch after review starts; to catch up with `dev`, merge `dev` into it.

Only the maintainer signs releases: you never need the repo key, and a pull request never touches it.

## Licence

The project is [Apache-2.0](LICENSE). By contributing you agree that your contribution is licensed under the Apache License 2.0, like the rest of the project.
