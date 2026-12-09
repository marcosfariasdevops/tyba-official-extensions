# State

## Working

- Tooling copied from tyba-extensions: typecheck, bundle, offline replay, signing and the release workflow.
- GitHub hosts the code, issues, pull requests, CI (`.github/workflows/ci.yml`) and releases (`.github/workflows/release.yml`).
- Project Gutenberg (`gutenberg`): search, Popular and Latest feeds, book details, EPUBs from the PGLAF mirror, `gutenberg.org` links. Its node tests run on feeds hand-written after Project Gutenberg's OPDS template, because gutenberg.org was down for maintenance when it was written; only `book` has a harness recording.
- Jellyfin extension (#3): feeds, search, series, detail, streams, subtitles, live TV channels, resolveUrl; 21 node tests on recordings from Jellyfin 12.4.0. Needs API 1.33.0 (tyba ADR 0121).
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Plex (#4) is not merged yet.
- Jellyfin: not yet run in the app; live TV streaming is untested (no tuner on the test server); no harness recordings, because the random device id cannot be replayed.
- Harness recordings of Project Gutenberg's search, feed and detail (record them once gutenberg.org is back up).
- Standard Ebooks and generic OPDS catalogs.

## Modules

<!-- mstack:begin modules -->
| module | path | stage | since | flag | notes |
|---|---|---|---|---|---|
| `**` | `**` | alpha | 2026-11-27 |  |  |

Release channel: **alpha** (the lowest stage among reachable modules).
<!-- mstack:end modules -->
