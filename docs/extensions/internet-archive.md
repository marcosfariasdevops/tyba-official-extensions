# Internet Archive

Code: [`extensions/internet-archive`](../../extensions/internet-archive). Needs tyba API 1.34.0 or later.

Search, Popular and Recently added feeds, details and EPUBs from [archive.org](https://archive.org), filtered to the user's reading languages.

- **How it filters:** only texts with an EPUB that are not lending or restricted items (`access-restricted-item`, and the `inlibrary`, `printdisabled` and `lendinglibrary` collections), and that are either marked not in copyright by the Archive's scanning centres (`possible-copyright-status: NOT_IN_COPYRIGHT`) or in the American Libraries (`americana`) collection. Uploader-declared licences (`licenseurl`) are not trusted, so items that rely only on one are left out.
- **Why it belongs here:** it uses the Archive's own scrape (search) and metadata APIs, sends a descriptive User-Agent, honours `Retry-After` (a 429 or 503 pauses the extension until it passes) and spends one request per user action.
