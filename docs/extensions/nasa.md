# NASA Image and Video Library

Code: [`extensions/nasa`](../../extensions/nasa). Needs tyba API 1.31.0 or later.

Search, Recent videos and Recent audio feeds, details, playback and captions for the videos and audio (mostly the Johnson Space Center's "Houston, We Have a Podcast") of the [NASA Image and Video Library](https://images.nasa.gov). Audio shows as a podcast.

- **How it filters:** NASA media is generally not copyrighted in the United States, but [NASA's guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) exclude insignia and logos and third-party material. The API has no licence field, so the extension judges the record and hides an item (and refuses `detail` and `streams` for it) when its description says courtesy of, copyright, a copyright sign, with permission, licensed or music by someone; when `secondary_creator` or `photographer` names an agency, company or school that is not a NASA body (`NASA/SpaceX` counts); or when its title names a logo or insignia. The rule errs towards hiding: a hidden item can still be a NASA one.
- **Feeds:** the API cannot sort, so Recent videos asks for items dated this year or last and Recent audio for the last three years, and orders each page newest first. There is no Popular feed: the API has no popularity data.
- **Playback:** `/asset/{nasa_id}` lists the files; video offers Large, Medium, Small, Mobile and Original MP4 (the API gives no sizes, so they carry labels only), audio the 128 and 64 kbps files and the original MP3. The `.srt` captions in that list become the subtitle track (`/captions/{nasa_id}` only redirects to the same file).
- **Why it belongs here:** it is the publisher's own keyless API, it sends a descriptive User-Agent, honours `Retry-After` (a 429 or 503 pauses the extension) and spends one request per user action (two to play).
