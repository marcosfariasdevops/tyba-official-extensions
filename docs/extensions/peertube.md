# PeerTube

Code: [`extensions/peertube`](../../extensions/peertube).

Serves videos and live streams from one [PeerTube](https://joinpeertube.org) instance the user enters; it holds no content and has no default instance. Needs tyba API 2.0.0 (the `server` setting; saving the address grants its host). Audience `general`: videos marked sensitive are never served. Tested on responses trimmed from framatube.org (2026-12-09).

- Settings: instance address (`https://peertube.example.org`).
- Why it belongs here: PeerTube is a self-hostable server, and the extension only lists openly licensed videos, so it fits both kinds of source in the README's admission rule.
- Licence filter, always on and not a setting: `licenceOneOf=1,2,7` (CC BY, CC BY-SA and public domain). Videos under the non-commercial (NC) and no-derivatives (ND) licences, PeerTube ids 3 to 6, are left out until the repo decides on NC and ND, as in the other extensions, `isLocal=true` (only videos the instance hosts itself, not federated copies of other people's work) and `nsfw=false`. The extension also drops, from every list and from `detail`/`streams`, a video whose licence is null or outside 1, 2 and 7, or that is marked sensitive.
- Browse: Recently added, Trending, Live now. Search uses `/api/v1/search/videos?searchTarget=local`. Paging is by `start` offset, 30 videos a page; if the filter drops every video of a page the extension reads the next one, up to three pages.
- Channels are creators (`/api/v1/video-channels/{name}`): tabs "videos" and "live", with the same filter.
- Streams: the HLS playlist from `streamingPlaylists` first, then the plain MP4 files of the video when the instance keeps them (a live stream has none); captions as WebVTT tracks.
- Ids are `<instance address>/<video uuid>` (or `/<channel name>`); an id from another instance than the one in the settings is refused. `resolveUrl` claims `/w/<id>`, `/videos/watch/<id>`, `/c/<name>` and `/video-channels/<name>` links on the user's instance.
- Requests: every one sends the User-Agent `tyba-official-extensions/<version> (peertube)`. PeerTube's default limit is 50 requests per 10 seconds; a page or a stream takes one to two requests, and a 429 is reported with its retry delay.
- Tests: `extensions/peertube/tests/peertube.test.mjs` runs the bundle against fixtures in `tests/fixtures/`. `replay` does not cover them: the harness cannot pass the `server` setting yet.
