# Architecture

Each extension is a sandboxed TypeScript bundle that tyba loads as a plain script (tyba ADR 0002), signed with this repo's Ed25519 key and published in `index.json` (ADR 0003). tyba ships this repo's URL and key (ADR 0107).

- `extensions/<name>/`: `manifest.json`, `src/index.ts` bundled by esbuild into `dist/index.js`, `tests/*.json` (recorded HTTP plus expected output) and optional `tests/*.test.mjs` node tests.
- `sdk/tyba.d.ts`: the globals and models an extension sees; it mirrors tyba's extension API (2.8.0 now, every field marked with the version that added it).
- `lib/plain.ts`: shared `stripTags` for markup that becomes plain text; it drops real tags and keeps text such as "I <3 cats".
- `templates/<name>/`: starting points with the same layout as an extension (`starter`, `webview`). `scripts/build.sh` bundles them and `scripts/check.sh` runs their node tests, so they cannot drift from the SDK; they are never signed or released. `scripts/new-extension.sh` copies one to `extensions/<id>`.
- `scripts/build.sh` bundles every extension; `scripts/check.sh` is the gate; `scripts/check-api.mjs` fails it when the extension API moved and the guidance did not; `scripts/sign.mjs` signs the index; `scripts/package.sh` builds the release zips; `scripts/icon.mjs` draws manifest icons; `scripts/hooks/` holds the git hooks.
- `docs/writing-an-extension.md` and `docs/own-repo.md`: the guides for authors and for anyone publishing a repo of their own.
- `docs/extensions/`: one page per extension (what it serves, how it filters, why it belongs here); `docs/research/`: the source surveys.
