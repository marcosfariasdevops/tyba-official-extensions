# State

## Working

- Plex (`extensions/plex`, #4): libraries, continue watching, search, series (seasons, albums), detail, direct and HLS streams, sidecar subtitles. Tested offline against answers recorded from a real unclaimed Plex Media Server; plex.tv discovery is tested with hand-written answers. Needs tyba API 1.33.0 (settings `server`, `secret`, ADR 0121).
- Tooling copied from tyba-extensions: typecheck, bundle, offline replay, signing and the Forgejo release workflow.
- Project Gutenberg (`gutenberg`): search, Popular and Latest feeds, book details, EPUBs from the PGLAF mirror, `gutenberg.org` links. Its node tests run on feeds hand-written after Project Gutenberg's OPDS template, because gutenberg.org was down for maintenance when it was written; only `book` has a harness recording.
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Jellyfin (#3) is not merged yet. Plex has no PIN sign-in, so the user pastes the token.
- Plex: not yet run in the app, not played against a signed-in server, plex.tv discovery never run live, `/hubs/continueWatching/items` and the MP3 transcode checked only on the unclaimed server.
- Harness recordings of Project Gutenberg's search, feed and detail (record them once gutenberg.org is back up).
- Standard Ebooks and generic OPDS catalogs.

## Modules

<!-- mstack:begin modules -->
| module | path | stage | since | flag | notes |
|---|---|---|---|---|---|
| `**` | `**` | alpha | 2026-11-27 |  |  |

Release channel: **alpha** (the lowest stage among reachable modules).
<!-- mstack:end modules -->
