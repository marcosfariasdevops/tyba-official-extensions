# Wikimedia Commons

Code: [`extensions/wikimedia-commons`](../../extensions/wikimedia-commons).

Free video and audio from [Wikimedia Commons](https://commons.wikimedia.org), the media library of the Wikimedia projects. Needs tyba API 2.0.0. Audience `mixed`: Commons also hosts some sexual content and rates none of its files, so unrated files count as `suggestive`.

- Search across audio and video files, plus two Browse feeds: New videos and New audio. A pasted `commons.wikimedia.org/wiki/File:...` link opens the file. Videos are items of type video, audio files of type music.
- Each file plays from the transcodes Commons makes (WebM, MP4, MP3, best height first), with the original file as the last choice.
- **Licence filter:** the Action API (`generator=search`, `gsrnamespace=6`, `filetype:audio|video`, `prop=videoinfo` with `extmetadata`) returns each file's `LicenseShortName`. Only public domain, CC0, CC BY and CC BY-SA files are kept; NC, ND, GFDL-only and anything unlabelled are dropped. A page can therefore hold fewer than 30 items. `detail` and `streams` check the licence again and refuse any other file.
- **Attribution:** a file's page shows the description followed by the author, the licence (with its URL) and the source, as the licence asks.
- **Why it belongs here:** the catalog comes from Wikimedia's own API. Every request carries an identifying User-Agent with a contact URL (which gets the identified-client rate limit of 200 requests a minute), sets `maxlag=5` and runs alone, never in parallel. `Retry-After` is honoured: after a 429, a 503 or a maxlag answer the extension makes no request until the time has passed.
- Audiobooks are not served here. Each feed names its type (New videos: video, New audio: music).
