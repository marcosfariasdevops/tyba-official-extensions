# Wikisource: text for wave 002

Wave 002 moves these into `scripts/icon.mjs`, `README.md` and `STATE.md`, runs `node scripts/icon.mjs`, then deletes this file.

## Icon

```js
  wikisource: { bg: [0x33, 0x66, 0x99], fg: [0xff, 0xff, 0xff] },
```

## README

### Wikisource (`wikisource`)

Transcribed texts from [Wikisource](https://wikisource.org), the free library of the Wikimedia projects, in any of its ~80 language editions. Needs tyba with books (API 1.34.0).

- Search across the user's reading languages: the edition of the first reading language answers first, then the next one, in the user's order (English when none of them has an edition). A work's page shows its author and year when the edition marks them up. The book opens as the EPUB that Wikimedia's WS Export tool builds from the work's page. Pasted `<lang>.wikisource.org/wiki/<Title>` links open the work. There are no Browse feeds: Wikisource has no listing across languages.
- **Why it belongs here:**
  - The catalog comes from Wikimedia's own Action API, and the EPUB from its own WS Export tool (`ws-export.wmcloud.org`).
  - Every request carries an identifying User-Agent with a contact URL, runs alone (never in parallel), and `Retry-After` is honoured: after a 429 or 503 the extension makes no request until the time has passed.
  - The texts are public domain or freely licensed (CC BY-SA); each edition states the licence on the work's page.

## STATE

Add under "Working":

```md
- Wikisource (`wikisource`): search across the user's reading languages, details, EPUBs from WS Export; no feeds. Its node tests run on trimmed real API responses; it has no harness recordings yet, because the harness installed beside this checkout reports API 1.31.0 and refuses an extension that needs 1.34.0 (record search, detail and book with `tyba-harness record --grant=wikisource.org --grant=wikimedia.org extensions/wikisource <name> <call> <arg>` once it is rebuilt; the recordings will exercise the `en` fallback, as the harness sets no readingLanguages).
```

Add under "Not yet" (or the repo's equivalent list): Harness recordings of Wikisource's search, detail and book. WS Export builds the EPUB on request, so a large work can take tens of seconds; the host's download timeout may cut it off (not yet seen in the app).

## Known gaps

- `resolveUrl` rejects any title whose text before the first colon has no space, as the plan says, so a work titled "Hamlet:_Prince_of_Denmark" in a link is not recognised.
- English "Versions" pages are not marked as disambiguation, so their EPUB is a list of links.
- `creator` and the date are null on editions that do not fill the `ws-author` / `ws-year` microformat.
- `sh scripts/check.sh` (replay with the old harness) refuses this extension until the harness is rebuilt; the node tests and the plan's acceptance commands pass.
