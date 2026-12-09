import manifest from "../manifest.json";

// why: the site's API doc asks for nothing special, but an identifying User-Agent with a contact URL is the courtesy every public host gets from this repo
const UA = `tyba-official-extensions/${manifest.version} (pepper-carrot; +https://github.com/marcosfariasdevops/tyba-official-extensions)`;
const HEADERS = { "user-agent": UA, accept: "application/json" };
const SOURCES = "https://www.peppercarrot.com/0_sources";
const SERIES = "pepper-carrot";
const SECTION = "episodes";
const SITE = "https://www.peppercarrot.com";
const PAGE_SIZE = 20;
const CREATOR: CreatorRef = { id: "david-revoy", name: "David Revoy" };
const CREDIT = "Pepper&Carrot by David Revoy (www.peppercarrot.com), licensed CC BY 4.0.";

// why: langs.json on the site (fetched 2026-12-09) maps the site's own codes to ISO ones; codes it marks without an ISO code (Gallo, Globasa, Hinglish, Sambahsa) are left out, so every tag the app sees is a real BCP 47 one
const CODES = "ar:ar at:ast bn:bn br:br ca:ca cs:cs da:da de:de el:el en:en es:es mx:es eo:eo cn:zh fa:fa ph:fil fr:fr gd:gd gl:gl gc:got kr:ko kh:ko ga:oc hi:hi hr:hr ie:ie io:io id:id it:it kw:kw kt:avk la:la ls:es ld:ldn lf:lfn jb:jbo jz:jbo hu:hu ml:ml ms:ms mw:mwl nl:nl ja:ja no:nb nn:nn nm:nrf oc:oc ns:nds pl:pl lt:lt pt:pt rc:rcf ro:ro ru:ru si:si sk:sk sl:sl sz:szl sr:sr tr:tr tp:tok sp:tok su:su fi:fi sv:sv uk:uk vi:vi he:he ta:ta".split(" ").map((p) => p.split(":") as [string, string]);
const ISO = new Map(CODES);

/** The site code to use for the user's reading languages: the first language with a code, English when none has one. Several codes can share an ISO tag (es: es, mx, ls); the first in the site's list wins. */
export function codeFor(tags: readonly string[], offered?: readonly string[]): string {
  for (const tag of tags) {
    const t = tag.toLowerCase().replace(/_/g, "-");
    const primary = t.split("-")[0];
    const want = primary === "zh" ? "zh" : primary === "nn" ? "nn" : primary === "nb" || primary === "no" ? "nb" : primary === "tl" ? "fil" : primary;
    const hit = CODES.find(([c, i]) => i === want && (!offered || offered.includes(c)));
    if (hit) return hit[0];
  }
  return "en";
}

function readingTags(): readonly string[] {
  try {
    if (typeof readingLanguages !== "undefined" && readingLanguages) return readingLanguages;
  } catch {
    // why: an older host has no readingLanguages; English covers it
  }
  return [];
}

interface Episode { name: string; total_pages: number; translated_languages: string[] }

/** "ep24_The-Unity-Tree" -> { number: 24, title: "The Unity Tree" }; null for any other name, so a crafted id never builds a URL. */
export function parseDir(dir: string): { number: number; title: string } | null {
  const m = /^ep(\d{2,3})_([A-Za-z0-9-]{1,80})$/.exec(dir);
  if (!m) return null;
  // why: the directory names turn an apostrophe into "-s-" ("Pepper-s-Birthday-Party") and nothing else; every other dash is a space
  const title = m[2].replace(/-s-/g, "'s ").replace(/-s$/, "'s").replace(/-/g, " ").replace(/\s+/g, " ").trim();
  return { number: Number(m[1]), title };
}

const num = (n: number): string => String(n).padStart(2, "0");
const file = (code: string, n: number, page?: number): string =>
  `${code}_Pepper-and-Carrot_by-David-Revoy_E${num(n)}${page === undefined ? "" : "P" + num(page)}.jpg`;
const cover = (dir: string, code: string, n: number): string => `${SOURCES}/${dir}/low-res/${file(code, n)}`;

function waitSeconds(header: string | undefined): number {
  const h = (header ?? "").trim();
  if (/^\d+$/.test(h)) return Number(h);
  const date = Date.parse(h);
  return Number.isFinite(date) ? Math.max(1, Math.ceil((date - Date.now()) / 1000)) : 60;
}

// why: one request per call, and after a 429 or 503 none until Retry-After has passed
async function episodes(): Promise<Episode[]> {
  const until = Number(store.get("backoffUntil"));
  if (until > Date.now()) throw new Error(`Pepper&Carrot asks to wait; try again in ${Math.ceil((until - Date.now()) / 1000)} s`);
  const r = await http.get(`${SOURCES}/episodes.json`, { headers: HEADERS });
  if (r.status === 429 || r.status === 503) {
    const wait = waitSeconds(Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1]);
    store.set("backoffUntil", String(Date.now() + wait * 1000));
    throw new Error(`Pepper&Carrot asks to wait; try again in ${wait} s`);
  }
  if (r.status !== 200) throw new Error(`Pepper&Carrot: HTTP ${r.status}`);
  const list = JSON.parse(r.body) as Episode[];
  if (!Array.isArray(list)) throw new Error("Pepper&Carrot: unexpected episode index");
  return list.filter((e) => parseDir(e.name) !== null);
}

// why: the site serves every episode page under the path of each language the index lists for it (checked live for fr, at, cn, kr, tp)
const webUrl = (code: string, dir: string): string => `${SITE}/${code}/webcomic/${dir}.html`;

const itemId = (dir: string, code: string): string => `${dir}:${code}`;

function parseId(id: string): { dir: string; code: string; number: number; title: string } {
  const [dir, code, extra] = id.split(":");
  const p = parseDir(dir ?? "");
  if (!p || !code || extra !== undefined || !ISO.has(code)) throw new Error(`Pepper&Carrot: bad id ${id}`);
  return { dir, code, ...p };
}

/** One episode as an item, in the first reading language it is translated to (English when none of them is). */
export function episodeItem(e: Episode, tags: readonly string[]): Item {
  const code = codeFor(tags, e.translated_languages);
  const p = parseDir(e.name)!;
  return {
    id: itemId(e.name, code),
    type: "comic",
    title: `Episode ${p.number}: ${p.title}`,
    url: webUrl(code, e.name),
    creator: CREATOR,
    thumbnail: cover(e.name, e.translated_languages.includes(code) ? code : "en", p.number),
    language: ISO.get(e.translated_languages.includes(code) ? code : "en") ?? "en",
    contentRating: "safe",
    entry: { seriesId: SERIES, seriesTitle: "Pepper&Carrot", sectionId: SECTION, section: 1, number: p.number },
  };
}

function seriesCard(list: Episode[]): Item {
  const last = list[list.length - 1];
  const lastNum = last ? parseDir(last.name)!.number : 1;
  return {
    id: SERIES,
    type: "comic",
    title: "Pepper&Carrot",
    url: SITE,
    creator: CREATOR,
    thumbnail: last ? cover(last.name, last.translated_languages.includes("en") ? "en" : last.translated_languages[0], lastNum) : null,
    kind: "series",
    contentRating: "safe",
  };
}

function cursorOf(cursor: string | null | undefined, total: number): number {
  if (!cursor) return 0;
  if (!/^\d{1,4}$/.test(cursor) || Number(cursor) > total) throw new Error("Pepper&Carrot: bad page cursor");
  return Number(cursor);
}

function paged(items: Item[], cursor: string | null | undefined): Page<Item> {
  const at = cursorOf(cursor, items.length);
  const next = at + PAGE_SIZE;
  return { items: items.slice(at, next), nextCursor: next < items.length ? String(next) : null };
}

const extension: Extension = {
  async feeds() {
    return [{ id: "latest", title: "Latest episodes" }];
  },
  async feed(cursor) {
    const tags = readingTags();
    return paged((await episodes()).map((e) => episodeItem(e, tags)).reverse(), cursor);
  },
  async search(query, cursor) {
    const list = await episodes();
    const q = query.trim().toLowerCase();
    const tags = readingTags();
    // why: a short query matches the series only as the start of one of its words ("pe" yes, "e" no); three characters or more may match inside the name
    const words = ["pepper", "carrot"];
    const seriesHit = !q || words.some((w) => w.startsWith(q)) || (q.length >= 3 && ("pepper&carrot".includes(q) || "pepper and carrot".includes(q)));
    const hits = list.filter((e) => {
      const p = parseDir(e.name)!;
      return q !== "" && (p.title.toLowerCase().includes(q) || `episode ${p.number}` === q || String(p.number) === q);
    });
    return paged([...(seriesHit ? [seriesCard(list)] : []), ...hits.map((e) => episodeItem(e, tags))], cursor);
  },
  async series(id) {
    if (id !== SERIES) throw new Error(`Pepper&Carrot: bad series ${id}`);
    const list = await episodes();
    const card = seriesCard(list);
    return {
      id: SERIES,
      title: "Pepper&Carrot",
      url: SITE,
      poster: card.thumbnail,
      description: "An open-source webcomic about Pepper, a young witch of Chaosah, and her cat Carrot, by David Revoy. " + CREDIT,
      genres: ["Fantasy", "Comedy"],
      year: 2014,
      ongoing: true,
      creator: CREATOR,
      type: "comic",
      sections: [{ id: SECTION, title: "Episodes", number: 1, entryCount: list.length, thumbnail: card.thumbnail }],
      entryLabel: "episode",
      readingMode: "paged-ltr",
      languages: [...new Set(list.flatMap((e) => e.translated_languages).map((c) => ISO.get(c)).filter((l): l is string => !!l))].sort(),
      contentRating: "safe",
    };
  },
  async section(seriesId, sectionId, cursor) {
    if (seriesId !== SERIES || sectionId !== SECTION) throw new Error("Pepper&Carrot: bad section");
    const tags = readingTags();
    return paged((await episodes()).map((e) => episodeItem(e, tags)), cursor);
  },
  async detail(id) {
    const { dir, code, number, title } = parseId(id);
    return {
      item: {
        id,
        type: "comic",
        title: `Episode ${number}: ${title}`,
        url: webUrl(code, dir),
        creator: CREATOR,
        thumbnail: cover(dir, code, number),
        language: ISO.get(code) ?? "en",
        contentRating: "safe",
        entry: { seriesId: SERIES, seriesTitle: "Pepper&Carrot", sectionId: SECTION, section: 1, number },
      },
      description: CREDIT,
      category: "Webcomic",
    };
  },
  async pages(id) {
    const { dir, code, number } = parseId(id);
    const e = (await episodes()).find((x) => x.name === dir);
    if (!e) throw new Error(`Pepper&Carrot: no episode ${dir}`);
    if (!e.translated_languages.includes(code)) throw new Error(`Pepper&Carrot: ${dir} has no ${code} translation`);
    // why: the index counts pages 00 to total_pages inclusive (the last one is the credits page), a cover aside
    const images: PageImage[] = [];
    for (let p = 0; p <= e.total_pages; p++) images.push({ url: `${SOURCES}/${dir}/low-res/${file(code, number, p)}` });
    return { images, headers: { "user-agent": UA } };
  },
  async resolveUrl(url) {
    const m = /^https:\/\/(?:www\.)?peppercarrot\.com\/(?:[a-z-]{2,8}\/webcomic\/|0_sources\/)(ep\d{2,3}_[A-Za-z0-9-]{1,80})(?:\.html|\/|$)/.exec(url.trim());
    if (!m || !parseDir(m[1])) return null;
    return { kind: "item", id: itemId(m[1], codeFor(readingTags())) };
  },
};

globalThis.extension = extension;
