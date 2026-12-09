# Pepper&Carrot

Code: [`extensions/pepper-carrot`](../../extensions/pepper-carrot).

The webcomic [Pepper&Carrot](https://www.peppercarrot.com) by David Revoy, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with its community translations. Needs tyba with comics and series (API 1.34.0 as the repo's floor).

- One series, "Pepper&Carrot", with every episode as one entry of a single "Episodes" section, oldest first; a Browse feed lists the latest first. Search finds the series by name and episodes by title or number. Each episode opens as its page images (`pages()`), read page by page left to right.
- Translations follow the user's reading languages: each episode comes in the first reading language it is translated to, English when none is. The site's own language codes are mapped to ISO ones (`cn` is `zh`, `no` is `nb`); the few codes without an ISO tag (Gallo, Globasa, Hinglish, Sambahsa) are not offered. Pasted episode links (`peppercarrot.com/<lang>/webcomic/<episode>.html`) open the episode.
- **Credit:** every episode's details and the series page name the author and licence: "Pepper&Carrot by David Revoy (www.peppercarrot.com), licensed CC BY 4.0".
- **Why it belongs here:** the catalog is the site's own static API (`https://www.peppercarrot.com/0_sources/episodes.json`, documented at https://www.peppercarrot.com/en/documentation/130_API.html) and the pages follow its documented path pattern; the index lists only complete sets of translations. Every request carries an identifying User-Agent with a contact URL and runs alone; the page images are the low-res files, not the hi-res ones. `Retry-After` is honoured: after a 429 or 503 the extension makes no request until the time has passed.
- **Licence filter:** the index holds only the main webcomic, all CC BY 4.0 by the author's licence statement, so nothing is filtered today. The extension lists only episode directories named `ep<number>_<title>`, so fan comics, artworks and anything else the site might add under another licence are never shown.
