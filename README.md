# tyba-official-extensions

Official extensions for [tyba](https://gitlab.com/marcosFariasDev/tyba): sandboxed TypeScript bundles, signed with this repo's Ed25519 key and published as `index.json` (tyba ADR 0002 and 0003). tyba ships this repo pre-added (tyba ADR 0107). License: Apache-2.0.

## What belongs here

Only two kinds of source:

1. **Servers the user runs with their own content**: Jellyfin, Plex, Subsonic-family music servers, Audiobookshelf, OPDS catalogs (Calibre-Web, Komga, Kavita) and the like. The extension holds no content and points at no host of its own; the user adds their server.
2. **Public-domain or openly licensed media** from the publisher's own API or feed: Project Gutenberg, LibriVox, the public-domain collections of the Internet Archive and so on. When a source mixes licences, the extension filters to the open ones and says how in this README.

No extension scrapes a commercial site, works around a paywall, DRM or sign-in, or ignores a source's terms for automated clients. Anything else goes in a third-party repo such as `tyba-extensions`. `docs/research/sources.md` surveys the candidates and their terms.

Repo key fingerprint (checked on first use in the app): `af9c d552 a3f9 f6f7 da72 41db 3c09 b5fe`.

## Layout and commands

- `extensions/<name>/`: `manifest.json`, `src/index.ts` (bundled to `dist/index.js`), `tests/*.json` (recorded HTTP plus expected output).
- `sdk/tyba.d.ts`: the globals and models an extension sees (`http`, `html`, `store`, `grants`, `settings`).
- Prereqs: Node 22, `npm ci`, and the tyba harness (`./gradlew :harness:installDist` in a tyba checkout beside this one, or set `TYBA_HARNESS`).

```sh
sh scripts/check.sh    # typecheck, node tests, bundle, replay every recording offline
sh scripts/build.sh    # bundle every extension
```

Releases are built on Forgejo: a `v*` tag runs `.forgejo/workflows/release.yml`, which signs the repo with the `EXT_REPO_KEY` secret and attaches `tyba-official-extensions-<version>.zip` (the signed repo) and one zip per extension.

## Extensions

None yet. Planned first: Jellyfin (#3) and Plex (#4), once tyba's extension API takes a server URL and a secret (tyba ADR 0108).
