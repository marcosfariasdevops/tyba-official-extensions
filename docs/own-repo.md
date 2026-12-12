# Running an extension repo of your own

tyba reads extensions from **repos**: a static site with a signed `index.json`. This repo is one, and anyone can publish another. The official repo is pre-added in the app; yours is added by the user with its address and trusted once with its key fingerprint. Nothing here needs a server, only somewhere to host files over https (GitHub Pages does it, as in [`release.yml`](../.github/workflows/release.yml)).

[`writing-an-extension.md`](writing-an-extension.md) covers the extensions; this page covers the repo around them.

## What to copy

Start a repository with these files from here, and nothing else is needed:

| Path | Why |
|---|---|
| `sdk/tyba.d.ts`, `tsconfig.json`, `package.json`, `package-lock.json` | The types an extension sees, the typecheck, esbuild and TypeScript pinned. |
| `scripts/build.sh`, `scripts/check.sh`, `scripts/new-extension.sh` | Bundle, the gate, a new extension from a template. |
| `scripts/sign.mjs`, `scripts/package.sh` | Sign the repo, and make the release files. |
| `scripts/icon.mjs` | Draws a manifest icon (edit its table for your ids). |
| `templates/` | The two starting points. Keep them: the gate builds and tests them. |
| `.github/workflows/ci.yml`, `release.yml` | CI on every pull request, and a signed release on a `v*` tag. |
| `scripts/hooks/`, `.gitleaks.toml` | Conventional Commits and a secret scan, if you want them. |

Then delete `extensions/*` and `docs/extensions/*`, and start your own with `sh scripts/new-extension.sh <id>`. Rewrite the README: it names this repo's address, key and admission rule.

`scripts/check.sh` looks for the tyba harness beside your checkout (`../tyba`) or in `TYBA_HARNESS`. Build it from tyba once (`./gradlew :harness:installDist`). Without recordings the replay step has nothing to do, and the typecheck, node tests and bundle need only Node 22.

## The key

A repo is signed with one Ed25519 key. The app pins its fingerprint the first time and refuses an update signed by another key, so **keep the key and never commit it**: `*.key` is in `.gitignore`.

```sh
tyba-harness keygen repo.key     # writes the secret key and prints the public key
```

Put the file's contents in the repository secret `EXT_REPO_KEY`. The release workflow writes it to a temp file, runs `scripts/package.sh` and deletes it. Losing the key means users remove the repo and add it again with the new key; a leaked key means the same, and signed updates from the thief until they do.

## The index

`scripts/sign.mjs` writes `index.json`:

```json
{ "publicKey": "<base64>", "extensions": [{ "id": "...", "name": "...", "version": "...", "manifest": "<id>/manifest.json", "bundle": "<id>/index.js", "signature": "<base64>", "audience": "general" }] }
```

The signature covers `sha256(manifest.json) || sha256(index.js)`, so a change to either, including a wider `domains`, needs signing again, and an update that asks for more domains needs the user's approval again. The index is at most 1 MiB. The app offers an update when `version` is higher and refuses a lower one, so **bump `version` in every release that changes an extension** (a changed manifest or bundle with the same version is not offered).

## Releasing

```sh
git tag v0.1.0 && git push origin v0.1.0
```

`release.yml` runs `scripts/package.sh`, which builds, signs, and produces:

- `tyba-official-extensions-<version>.zip`: the signed repo (rename the files if your repo has another name; they take the name of the folder `package.sh` builds).
- one `<id>-<version>.zip` per extension, for **Settings > Extensions > Install manually** (unsigned, after a warning and approval of every domain), which is also how you try an extension on a device before the repo exists.

The workflow publishes the same files to GitHub Pages, so the repo address is `https://<you>.github.io/<repo>/index.json`. Enable Pages with the source "GitHub Actions" first.

## Telling users

Give them the address and the fingerprint (the app shows it when the repo is added). Put both in the README, as this repo does. A user adds the repo in **Settings > Extensions**, checks the fingerprint once, and installs from the list. Only an `https` address is accepted.

## What is yours to decide

The sandbox, the domain allowlist and signing are the same in every repo. What goes into the repo is not: the ["What belongs here"](../README.md#what-belongs-here) rule is this repo's, and its `tyba-extensions` sibling for scrapers is separate on purpose. Decide your own rule, write it down, and say what a source's terms and your law allow. Users trust a repo by its key and by what it says it holds.
