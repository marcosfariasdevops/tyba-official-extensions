# Jellyfin

Code: [`extensions/jellyfin`](../../extensions/jellyfin).

Serves the user's own [Jellyfin](https://jellyfin.org) server; it holds no content and points at no host of its own. Needs tyba API 2.0.0 (`server`, `text` and `secret` settings; saving the server address grants its host). Audience `mixed`: the user's own library can hold anything, and items are not rated yet. Recorded against Jellyfin 12.4.0.

- Settings: server address (`http://192.168.1.10:8096`), user name, password. Sign-in is `POST /Users/AuthenticateByName`; only the access token and user id are stored (per server and user), never the password. A 401 signs in again once.
- Browse: "Continue watching" (when not empty), then one section per user view (movies, shows, music, music videos, home videos, live TV), newest first.
- Search: movies, series, episodes, albums, tracks and music videos.
- Movies, episodes, videos and music videos are video items; tracks are music; live TV channels are live. A movie is a whole work (`kind: "work"`) in feeds, search, Continue watching and detail, and its detail carries `year` (`ProductionYear`) and `genres` when Jellyfin has them. Episodes, home videos and music videos stay ordinary media. A show is a series (seasons are sections, episodes the entries). An album is a series with one "Tracks" section, because only a series card opens from a feed or search result, while a playlist is reachable only from a creator or a link. Artists are creators and list their albums. An older tyba reads an unknown kind as ordinary media, so `minApi` stays 2.0.0.
- Streams: direct play (`/Videos/{id}/stream?static=true`, `/Audio/{id}/universal`) first, then HLS (`/Videos/{id}/master.m3u8`); text subtitles as WebVTT tracks. Stream URLs carry the token as `ApiKey=`, because Jellyfin 12.4.0 rejects `api_key=` on the HLS and universal routes. Live TV channels go through `POST /Items/{id}/PlaybackInfo` (not tested: the throwaway server has no tuner).
- Ids are `<server address>/<Jellyfin item id>` (like peertube's `host/id`); an id from another server than the one in the settings is refused. Section ids are `<view type>:<view id>`. `resolveUrl` claims `<server>/web/#/details?id=` links.
- Tests: `extensions/jellyfin/tests/jellyfin.test.mjs` runs the bundle against exchanges in `tests/fixtures/` (`replay` does not cover them: the device id the extension makes at random on first run never matches a recording). Re-record with `JF_PASSWORD=... node extensions/jellyfin/tests/record.mjs` against a throwaway server; it rewrites the address, token and server id.
