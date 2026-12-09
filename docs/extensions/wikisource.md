# Wikisource

Code: [`extensions/wikisource`](../../extensions/wikisource). Needs tyba API 1.34.0 or later.

Transcribed texts from [Wikisource](https://wikisource.org), the free library of the Wikimedia projects, in any of its ~80 language editions. Needs tyba with books (API 1.34.0).

- Search across the user's reading languages: the edition of the first reading language answers first, then the next, in the user's order (English when none has an edition). A work's page shows its author and year when the edition marks them up. Pasted `<lang>.wikisource.org/wiki/<Title>` links open the work. There are no Browse feeds: Wikisource has no listing across languages.
- Each book opens as the EPUB that Wikimedia's WS Export tool builds from the work's page.
- **Why it belongs here:** the catalog comes from Wikimedia's own Action API and the EPUB from its own WS Export tool (`ws-export.wmcloud.org`). Every request carries an identifying User-Agent with a contact URL and runs alone, never in parallel. `Retry-After` is honoured: after a 429 or 503 the extension makes no request until the time has passed. The texts are public domain or freely licensed (CC BY-SA); each edition states the licence on the work's page.
