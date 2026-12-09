# OpenSubsonic

Code: [`extensions/opensubsonic`](../../extensions/opensubsonic).

Serves the user's own music server that speaks the [Subsonic or OpenSubsonic API](https://opensubsonic.netlify.app/docs/): Navidrome, gonic, Ampache, LMS (Lightweight Music Server) and the like. It holds no content and points at no host of its own. Needs tyba API 1.33.0 (`server`, `text` and `secret` settings; saving the server address grants its host). Tested against Navidrome 0.65.0; the other servers are not tested.

- Settings: server address (`http://192.168.1.10:4533`), user name, and one secret. With a user name the secret is the password and is sent as the salted token (`u`, `t` = md5(password + salt), `s`); the password itself never leaves the device. With the user name left empty the secret is an API key, sent as `apiKey` (the `apiKeyAuthentication` extension; OpenSubsonic forbids sending it with `u`). When a key is refused, `getOpenSubsonicExtensions` tells a server without that extension from a wrong key in the error message. All calls ask for `f=json`, API version 1.16.1.
- Browse: Newest albums, Recently played, Random albums (one page, the server draws a new list each time) and Starred (albums, then songs).
- Search: `search3`, albums and songs (artists are reached from an album or song).
- Music only. An album is a series with one "Tracks" section (a series card opens from any feed or search result, a playlist does not). An artist is a creator and lists its albums; its biography comes from `getArtistInfo2` when the server has one.
- Streams: the original file (`stream` with `format=raw`), then an MP3 192 kbps transcode as a fallback (the server needs ffmpeg). Cover art is `getCoverArt`; the URLs carry the login, with a salt kept in the extension's store so they stay the same and cache.
- Ids are `<server address>/<Subsonic id>`; an id from another server than the one in the settings is refused. Subsonic has no web page per item, so an item's link is the server address with the id as fragment. No `resolveUrl`.
- Audiobooks and podcasts that a server offers are not modelled (audiobooks wait for tyba#537).
- Tests: `extensions/opensubsonic/tests/opensubsonic.test.mjs` runs the bundle against answers recorded from a throwaway Navidrome in podman (`tests/fixtures/navidrome.json`; address and image tokens replaced, test tones generated with ffmpeg). The harness cannot pass settings yet, so there is no `replay` recording. The md5 token is checked against the example in the Subsonic API docs.
