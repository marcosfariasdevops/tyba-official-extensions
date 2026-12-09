---
id: 002.1
title: Wire the four book extensions into the shared files (icons, README, STATE)
wave: 002
depends_on: [001.1, 001.2, 001.3, 001.4]
---

## Goal
Move what each wave-001 extension left in `extensions/<name>/NOTES.md` into the shared files: one `ICONS` entry each in `scripts/icon.mjs` (then the generated manifest icons), one README section each under "## Extensions", one STATE line each. Delete the NOTES.md files.

## Scope
In scope: `scripts/icon.mjs`, the four manifests' `icon` field (generated), `README.md`, `STATE.md`, deleting the four NOTES.md files.
Out of scope: any change to extension code or tests.

## Files
- `scripts/icon.mjs`
- `README.md`
- `STATE.md`
- `extensions/standard-ebooks/manifest.json`, `extensions/wikisource/manifest.json`, `extensions/internet-archive/manifest.json`, `extensions/open-library/manifest.json` (icon field only, generated)
- `extensions/standard-ebooks/NOTES.md`, `extensions/wikisource/NOTES.md`, `extensions/internet-archive/NOTES.md`, `extensions/open-library/NOTES.md` (deleted)

## Steps
1. Read the four NOTES.md files, `scripts/icon.mjs`, `README.md`, `STATE.md`.
2. Add each `## Icon` line to the `ICONS` table in `scripts/icon.mjs`; run `node scripts/icon.mjs`; check `git diff extensions/gutenberg` is empty and each new manifest has an `icon`.
3. Add each `## README` section under "## Extensions", after the Project Gutenberg section, in this order: Standard Ebooks, Wikisource, Internet Archive, Open Library. Keep the "Planned:" line last. Keep the style of the Gutenberg section (plain sentences, no marketing).
4. Add each `## STATE` line under "## Working" after the Gutenberg line, and apply any edit a note asks for to an existing line (e.g. Standard Ebooks leaves "Generic OPDS catalogs" as the "Not yet" line).
5. Delete the four NOTES.md files. Run `mstack docs sync` if it is available.

## Acceptance
```sh
npx tsc
node --test "extensions/*/tests/*.test.mjs"
sh scripts/build.sh
node -e "for(const n of ['standard-ebooks','wikisource','internet-archive','open-library']){const m=JSON.parse(require('fs').readFileSync('extensions/'+n+'/manifest.json','utf8'));if(!m.icon)process.exit(1);if(require('fs').existsSync('extensions/'+n+'/NOTES.md'))process.exit(2)}"
grep -q "standard-ebooks" README.md && grep -q "wikisource" README.md && grep -q "internet-archive" README.md && grep -q "open-library" README.md
git diff --quiet HEAD -- extensions/gutenberg
```

## Risks
- A NOTES.md may be missing a heading; then write the text from the extension's plan (docs/features/book-sources/001-*.md, its README/STATE steps).
