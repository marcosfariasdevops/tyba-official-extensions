# Podcast feeds

Code: [`extensions/rss`](../../extensions/rss).

Serves the podcasts the user adds by feed address: any RSS 2.0 feed with iTunes and Podcasting 2.0 tags, such as a [Castopod](https://castopod.org) show or a publisher's public feed. It holds no content and has no default feed. Needs tyba API 1.33.0 (the `server` and `text` settings). Tested on feeds trimmed from feeds.podcastindex.org and NPR (2026-12-09) and on small hand-written feeds.

- Settings: **Feed address** (the first feed; saving it grants its host) and **More feeds** (further addresses on one line, separated by spaces; each host needs a user grant under the extension's domains, tyba ADR 0005, or that feed fails and is skipped in Latest). A `server` setting drops a query string, so a feed address that needs one goes in More feeds.
- Each feed is a creator and its episodes are the items, newest first, 30 a page. Browse lists one section per feed, plus "Latest episodes" (all feeds merged) when there are several. A feed that cannot be read is skipped in Latest; opened on its own it shows the error.
- Streams: the `enclosure` as an audio or video stream (HLS when its type says so), plus each `podcast:alternateEnclosure` source. Detail reads `podcast:chapters` (JSON) and `streams` offers `podcast:transcript` as a subtitle when it is WebVTT or SRT; HTML, JSON and plain-text transcripts are left out. A chapters file on a host the user has not granted is skipped and the episode opens without chapters.
- No search, no directory and no lookup across feeds: the Podcast Index terms forbid sharing its keys, and the extension asks no third party about what the user listens to. `resolveUrl` claims only a link equal to one of the added feeds. Audiobooks wait for tyba#537 and are not modelled here.
- Why it belongs here: the README's third kind of source, public feeds the publisher offers for any podcast app, added by the user. A podcast feed is an open format published for exactly this use; the extension reads only addresses the user typed, crawls nothing and holds no list of shows. Episodes are the publisher's, and their licence is theirs: the extension filters nothing by licence, because the user chose the feed.
- Requests: one request per feed, kept for two minutes so paging and opening an episode do not fetch it again; every one sends the User-Agent `tyba-official-extensions/<version> (rss)`, and a 429 is reported with its retry delay.
- Ids are `<feed address>|<encoded guid>`; an id from a feed not in the settings is refused.
- Tests: `extensions/rss/tests/rss.test.mjs` runs the bundle against fixtures in `tests/fixtures/`. `replay` does not cover them: the harness cannot pass the feed settings yet, and a whole feed is too large to record.
