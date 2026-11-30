# State

## Working

- Tooling copied from tyba-extensions: typecheck, bundle, offline replay, signing and the Forgejo release workflow.
- Project Gutenberg (`gutenberg`): search, Popular and Latest feeds, book details, EPUBs from the PGLAF mirror, `gutenberg.org` links. Its node tests run on feeds hand-written after Project Gutenberg's OPDS template, because gutenberg.org was down for maintenance when it was written; only `book` has a harness recording.
- Standard Ebooks (`standard-ebooks`): New Releases feed; search and full catalog with a Patrons Circle email. Its OPDS fixtures are hand-written, as there is no account to record them.
- Wikisource (`wikisource`): search across the user's reading languages, details, EPUBs from WS Export; no feeds. Its node tests run on trimmed real API responses.
- Internet Archive (`internet-archive`): open texts with an EPUB (filter in README), search, Popular and Recent feeds, reading-language filter. Its node tests run on fixtures trimmed from real responses.
- Open Library (`open-library`): public editions only, search, Popular feed, details, EPUBs from archive.org. Some public scans have no EPUB, and some public editions have no scan at all (then `detail` and `book` say so). Its node tests run on real, trimmed responses.
- Standard Ebooks, Wikisource, Internet Archive and Open Library have harness recordings (search or feed, detail, book; recorded 2026-11-30 with a 1.34.0 harness). The harness beside the main checkout must be built from a tyba with API 1.34.0 for `sh scripts/check.sh` to replay them (or set `TYBA_HARNESS`). Standard Ebooks' patron calls are not recorded.
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Jellyfin (#3) and Plex (#4) wait for tyba's text and secret settings (tyba ADR 0108).
- Harness recordings of Project Gutenberg's search, feed and detail (record them once gutenberg.org is back up).
- Generic OPDS catalogs.
- Wikisource: WS Export builds the EPUB on request, so a large work can take tens of seconds; the host's download timeout may cut it off (not yet seen in the app).

## Modules

<!-- mstack:begin modules -->
| module | path | stage | since | flag | notes |
|---|---|---|---|---|---|
| `**` | `**` | alpha | 2026-11-27 |  |  |

Release channel: **alpha** (the lowest stage among reachable modules).
<!-- mstack:end modules -->
