# Architecture

Each extension is a sandboxed TypeScript bundle that tyba loads as a plain script (tyba ADR 0002), signed with this repo's Ed25519 key and published in `index.json` (ADR 0003). tyba ships this repo's URL and key (ADR 0107).

- `extensions/<name>/`: `manifest.json`, `src/index.ts` bundled by esbuild into `dist/index.js`, `tests/*.json` (recorded HTTP plus expected output) and optional `tests/*.test.mjs` node tests.
- `sdk/tyba.d.ts`: the globals and models an extension sees; it mirrors tyba's extension API.
- `scripts/build.sh` bundles every extension; `scripts/check.sh` is the gate; `scripts/sign.mjs` signs the index; `scripts/package.sh` builds the release zips; `scripts/icon.mjs` draws manifest icons; `scripts/hooks/` holds the git hooks.
- `docs/extensions/`: one page per extension (what it serves, how it filters, why it belongs here); `docs/research/`: the source surveys.
