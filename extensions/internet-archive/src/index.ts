import manifest from "../manifest.json";
import { stripTags } from "../../../lib/plain";

// why: the scrape API pages with a cursor and filters server side; /metadata gives the file list that the scrape fields do not
const SITE = "https://archive.org";
const SCRAPE = SITE + "/services/search/v1/scrape";
const UA = `tyba-official-extensions/${manifest.version} (internet-archive)`;
const FIELDS = "identifier,title,creator,date,language,licenseurl,possible-copyright-status,collection";
// why: the scrape API refuses count below 100 ("min count=100", checked 2026-11-30)
const COUNT = 100;
const EXCLUDED_BOOK_COLLECTIONS = ["inlibrary", "printdisabled", "lendinglibrary", "dlarc"];

/** Latest publication year in the US public domain under the 95-year term. */
export function pdYear(now = Date.now()): number {
  return new Date(now).getUTCFullYear() - 96;
}

// why: uploader licences are not trusted for books; use IA's copyright status or the publication date in Americana
function openQuery(): string {
  return "mediatype:texts AND format:DjVuTXT AND imagecount:[24 TO 100000] AND NOT access-restricted-item:true" +
    " AND NOT collection:(" + EXCLUDED_BOOK_COLLECTIONS.join(" OR ") + ")" +
    " AND (possible-copyright-status:NOT_IN_COPYRIGHT OR (collection:americana AND date:[* TO " + pdYear() + "-12-31]))";
}

/** BCP 47 primary subtag -> [MARC code, English name], the two spellings uploaders use in the free-text language field. */
const LANGS: Record<string, [string, string]> = {
  en: ["eng", "English"], fr: ["fre", "French"], de: ["ger", "German"], es: ["spa", "Spanish"], pt: ["por", "Portuguese"],
  it: ["ita", "Italian"], nl: ["dut", "Dutch"], la: ["lat", "Latin"], ru: ["rus", "Russian"], zh: ["chi", "Chinese"],
  ja: ["jpn", "Japanese"], ko: ["kor", "Korean"], ar: ["ara", "Arabic"], el: ["gre", "Greek"], pl: ["pol", "Polish"],
  sv: ["swe", "Swedish"], da: ["dan", "Danish"], nb: ["nor", "Norwegian"], nn: ["nor", "Norwegian"], no: ["nor", "Norwegian"],
  fi: ["fin", "Finnish"], cs: ["cze", "Czech"], hu: ["hun", "Hungarian"], tr: ["tur", "Turkish"], he: ["heb", "Hebrew"],
  hi: ["hin", "Hindi"], ca: ["cat", "Catalan"], ro: ["rum", "Romanian"], uk: ["ukr", "Ukrainian"],
};

/** The scrape clause for the user's reading languages: "" when none is known (no filter). */
export function langClause(): string {
  const tags = typeof readingLanguages === "undefined" || !Array.isArray(readingLanguages) ? [] : readingLanguages;
  const terms: string[] = [];
  for (const tag of tags) {
    const l = LANGS[String(tag).toLowerCase().split("-")[0]];
    if (!l) continue;
    for (const t of l) if (!terms.includes(t)) terms.push(t);
  }
  return terms.length ? ` AND language:(${terms.join(" OR ")})` : "";
}

/** The BCP 47 tag of an IA language value (a MARC code or an English name, any case); null when unknown. */
export function bcp47Of(value: string | undefined | null): string | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  for (const [tag, [code, name]] of Object.entries(LANGS)) if (code === v || name.toLowerCase() === v) return tag === "nn" || tag === "no" ? "nb" : tag;
  return null;
}

type Raw = Record<string, unknown>;
const list = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => String(x));
const first = (v: unknown): string | undefined => list(v)[0];

/** Check access and copyright on a scrape document or metadata object. */
export function isOpen(m: Raw, metadata = false): boolean {
  if (metadata && first(m.mediatype) !== "texts") return false;
  if (first(m["access-restricted-item"]) === "true") return false;
  const collections = list(m.collection);
  if (collections.some((c) => EXCLUDED_BOOK_COLLECTIONS.includes(c))) return false;
  if (first(m["possible-copyright-status"]) === "NOT_IN_COPYRIGHT") return true;
  const published = /\b\d{4}\b/.exec(first(m.date) ?? "")?.[0];
  return collections.includes("americana") && published !== undefined && Number(published) <= pdYear();
}

const GENERIC_SUBJECTS = new Set([
  "librivox", "audiobook", "audiobooks", "audio book", "audio books", "old time radio", "otr", "radio",
  "ephemeral films", "prelinger", "public domain", "texts", "text", "book", "books", "ebook", "americana",
  "subject yearbooks", "juvenile literature", "par",
]);

/** The first subject that can serve as a short library category. */
export function categoryOf(subject: unknown): string | null {
  const values = Array.isArray(subject) ? subject : [subject];
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const entry of value.split(";")) {
      const topic = entry.split(/ -- |:/, 1)[0].trim().replace(/\.$/, "").trimEnd();
      if (topic.length > 40 || /\d/.test(topic) || (topic.match(/\p{L}/gu)?.length ?? 0) < 3 ||
          GENERIC_SUBJECTS.has(topic.toLowerCase())) continue;
      return topic.replace(/\p{L}/u, (letter) => letter.toUpperCase());
    }
  }
  return null;
}

/** Subject topics of a film, same filter as categoryOf, in source order. */
export function genresOf(subject: unknown): string[] {
  const values = Array.isArray(subject) ? subject : [subject];
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const entry of value.split(";")) {
      const topic = entry.split(/ -- |:/, 1)[0].trim().replace(/\.$/, "").trimEnd();
      if (topic.length > 40 || /\d/.test(topic) || (topic.match(/\p{L}/gu)?.length ?? 0) < 3 ||
          GENERIC_SUBJECTS.has(topic.toLowerCase())) continue;
      const name = topic.replace(/\p{L}/u, (letter) => letter.toUpperCase());
      if (!out.includes(name)) out.push(name);
    }
  }
  return out;
}

/** The calendar year of a film from its date or year field; null when neither names one. */
export function filmYear(meta: Raw): number | null {
  const y = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(first(meta.date) ?? first(meta.year) ?? "")?.[0];
  return y ? Number(y) : null;
}

/** Non-empty .srt and .vtt files of a film, WebVTT first. Empty ASR tracks (size 0) are left out. */
export function filmSubtitles(files: Raw[], id: string, language: string | null): Subtitle[] {
  const lang = language ?? "en";
  const out: Subtitle[] = [];
  for (const f of publicFiles(files)) {
    const name = f.name as string;
    const vtt = /\.vtt$/i.test(name);
    const srt = /\.srt$/i.test(name);
    if (!vtt && !srt) continue;
    if (Number(f.size) === 0) continue;
    out.push({
      url: downloadUrl(id, name),
      language: lang,
      label: /\.asr\./i.test(name) ? "English (automatic)" : lang === "en" ? "English" : lang,
      auto: /\.asr\./i.test(name),
      format: vtt ? "vtt" : "srt",
    });
  }
  return out.sort((a, b) => (a.format === "vtt" ? 0 : 1) - (b.format === "vtt" ? 0 : 1));
}

const NAME_ROLE = /^(?:author|editor|ed\.?|ill\.?|illustrator|translator|tr\.?|joint ed\.?|compiler|comp\.?)$/i;
const LIFE_DATE = /^(?:(?:b|d|fl)\.\s*\d{3,4}\??|(?:ca\.\s*)?(?:\d{3,4}\??(?:\s+or\s+\d{1,4}\??)?\s*-\s*(?:\d{3,4})?\??|-\s*\d{3,4}\??))$/i;
const HONORIFIC = /^(?:Sir|Lady|Dame|Lord|Saint|Rev\.?|Dr\.?|Mrs\.?|Mr\.?)$/i;
const NAME_SUFFIX = /^(?:Jr|Sr)\.?$/i;

/** Turn catalogue headings such as "Carroll, Lewis, 1832-1898" into display names. */
export function prettyName(name: string): string {
  // why: a comma inside parentheses belongs to a qualifier ("High School (Oxford, N.C.)"), not to the inverted name
  const parts = name.replace(/\[from old catalog\]/gi, "").split(/,(?![^()]*\))/).map((part) => part.trim());
  while (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last && !NAME_ROLE.test(last) && !LIFE_DATE.test(last)) break;
    parts.pop();
  }
  const [surname, given, qualifier] = parts;
  if (parts.slice(1).some((part) => /\s+of\s+/i.test(part))) return surname;
  if (!surname || !given) return parts.join(", ");
  const personalName = given.replace(/\s+\([^()]*\)$/, "").trimEnd() + " " + surname;
  if (parts.length === 2) return personalName;
  if (parts.length === 3 && HONORIFIC.test(qualifier)) return qualifier + " " + personalName;
  if (parts.length === 3 && NAME_SUFFIX.test(qualifier)) return personalName + " " + qualifier;
  return parts.join(", ");
}

/** Remove catalogue formatting from an item title. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\[(?:microform|electronic resource|microfiche|manuscript|sound recording|videorecording)\]/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ ([;:]) /g, "$1 ")
    .replace(/(?: \.{1,2}|[ ;:,/=])+$/, "")
    .replace(/^(.+), (the|an?)$/i, (_, text: string, article: string) =>
      article[0].toUpperCase() + article.slice(1).toLowerCase() + " " + text);
}

const enc = encodeURIComponent;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const CURSOR = /^[A-Za-z0-9+/=_-]{8,1024}$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`Internet Archive: bad item id ${id}`);
  return id;
}

/** Strips characters the scrape query language treats as syntax; throws on an empty result. */
export function sanitize(query: string): string {
  const q = query.replace(/[()[\]{}:^~*?\\/!"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200).trim();
  if (!q) throw new Error("Internet Archive: empty search");
  return q;
}

/** The scrape URL for an optional user query, an optional sort and an optional cursor. */
export function scrapeUrl(q: string | null, sort: string | null, cursor: string | null): string {
  const query = openQuery() + langClause() + (q ? ` AND (${q})` : "");
  return `${SCRAPE}?q=${enc(query)}&fields=${FIELDS}&count=${COUNT}` + (sort ? `&sorts=${enc(sort)}` : "") + (cursor ? `&cursor=${enc(cursor)}` : "");
}

function checkCursor(cursor: string | null): string | null {
  if (cursor === null) return null;
  if (!CURSOR.test(cursor)) throw new Error("Internet Archive: bad page cursor");
  return cursor;
}

const year = (date: unknown): number | null => {
  const y = /\d{4}/.exec(first(date) ?? "")?.[0];
  return y ? Date.UTC(Number(y), 0, 1) : null;
};

function toItem(id: string, m: Raw): Item {
  const name = prettyName(first(m.creator) ?? "");
  return {
    id,
    type: "book",
    title: cleanTitle(first(m.title) ?? "") || id,
    url: `${SITE}/details/${id}`,
    thumbnail: `${SITE}/services/img/${id}`,
    // why: the author has no page of its own here (no creator capability), so the id is the name
    creator: name ? { id: name, name } : null,
    publishedAtMillis: year(m.date),
    language: bcp47Of(first(m.language)),
  };
}

/** A scrape response as a page: the open items only (so a page may hold fewer than 100) and IA's own cursor. */
export function listing(body: { items?: Raw[]; cursor?: string }): Page<Item> {
  const items: Item[] = [];
  for (const d of body.items ?? []) {
    const id = first(d.identifier);
    if (id && ID.test(id) && isOpen(d)) items.push(toItem(id, d));
  }
  return { items, nextCursor: body.cursor ?? null };
}

async function getBody(url: string, accept: string): Promise<string> {
  const until = Number(store.get("backoffUntil") ?? 0);
  const wait = Math.ceil((until - Date.now()) / 1000);
  if (wait > 0) throw new Error(`Internet Archive asks to wait; try again in ${wait} s`);
  const r = await http.get(url, { headers: { "user-agent": UA, accept } });
  if (r.status === 429 || r.status === 503) {
    const h = r.headers["retry-after"] ?? r.headers["Retry-After"];
    let secs = 60;
    if (h) {
      const n = Number(h);
      const d = Date.parse(h);
      if (Number.isFinite(n) && n >= 0) secs = n;
      else if (Number.isFinite(d)) secs = Math.max(0, Math.ceil((d - Date.now()) / 1000));
    }
    store.set("backoffUntil", String(Date.now() + secs * 1000));
    throw new Error(`Internet Archive asks to wait; try again in ${secs} s`);
  }
  if (r.status === 404) throw new Error("Internet Archive: not found");
  if (r.status !== 200) throw new Error(`Internet Archive: HTTP ${r.status}`);
  return r.body;
}

async function get(url: string): Promise<any> {
  const body = JSON.parse(await getBody(url, "application/json"));
  if (body && typeof body === "object" && typeof body.error === "string") throw new Error(`Internet Archive: ${body.error}`);
  return body;
}

const SORTS: Record<string, string> = { popular: "downloads desc", recent: "publicdate desc" };

interface Meta { metadata?: Raw; files?: Raw[] }

async function itemMeta(id: string): Promise<Meta> {
  const m: Meta = await get(`${SITE}/metadata/${checkId(id)}`);
  if (!m.metadata) throw new Error("Internet Archive: not found");
  return m;
}

/** The EPUB of an item: IA's derivative (<id>.epub) when listed, else the first public EPUB; null when there is none. */
export function epubFile(files: Raw[], id: string): string | null {
  const epubs = publicFiles(files).filter((f) => f.format === "EPUB").map((f) => f.name);
  return epubs.find((n) => n === `${id}.epub`) ?? epubs[0] ?? null;
}

const djvuTextFile = (files: Raw[]) => publicFiles(files).find((f) => f.format === "DjVuTXT")?.name;
const NO_READABLE_TEXT = "Internet Archive: this item has no readable text";

interface OcrParagraph { text: string; singleLine: boolean }

function joinOcrLines(before: string, after: string): string {
  return before.endsWith("-") && /^\p{Ll}/u.test(after) ? before.slice(0, -1) + after : before + " " + after;
}

function ocrParagraph(raw: string): OcrParagraph {
  const lines = raw.trim().split("\n").map((line) => line.trim());
  const text = lines.reduce(joinOcrLines)
    .replace(/\s+/g, " ")
    .replace(/ +([,.;:!?)\]])/g, "$1")
    .replace(/([(\[]) +/g, "$1")
    .replace(/^(["“]) +| +(["”])$/g, "$1$2")
    .trim();
  return { text, singleLine: lines.length === 1 };
}

function readableOcrParagraph(text: string): boolean {
  if (!text || /^[\divxlcdm]+\.?$/i.test(text.replace(/ /g, "")) || /digitized by|archive\.org\/details/i.test(text)) return false;
  const tokens = text.split(" ");
  if (tokens.length <= 2) return /\p{L}{2}/u.test(text);
  const wordLike = /^["'“‘(\[{]*\p{L}{2}[\p{L}'’-]*[,.;:!?…"'”’)\]}]*$/u;
  return tokens.filter((token) => wordLike.test(token)).length * 2 >= tokens.length;
}

function runningHeadKey(paragraph: OcrParagraph | undefined): string {
  if (!paragraph?.singleLine || paragraph.text.length > 60) return "";
  // why: OCR reads a page number as "lo" or "I9" and roman numerals number the front matter, so an edge token like that is not part of the head
  return paragraph.text.replace(/^[\dlIoOS|ivxlcIVXLC]{1,5}\.?\s+|\s+[\dlIoOS|ivxlcIVXLC]{1,5}\.?$/g, "").replace(/\d/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function ocrHtml(text: string): string {
  const pages = text.replace(/\r\n/g, "\n").replace(/\f/g, "").split(/\n{3,}/)
    .map((page) => page.split("\n\n").map(ocrParagraph));
  // why: a head can only be recognised as repeated after seeing the later pages
  const headCounts = new Map<string, number>();
  for (const [first] of pages) {
    const key = runningHeadKey(first);
    if (key) headCounts.set(key, (headCounts.get(key) ?? 0) + 1);
  }

  const paragraphs: OcrParagraph[] = [];
  let previous: OcrParagraph | undefined;
  for (const page of pages) {
    const [head] = page;
    const key = runningHeadKey(head);
    const dropHead = key && (/^\d+\s+\S|\S\s+\d+$/.test(head.text) || (headCounts.get(key) ?? 0) >= 3);
    const kept = (dropHead ? page.slice(1) : page).filter(({ text }) => readableOcrParagraph(text));
    const first = kept[0];
    if (first && previous && !/[.!?:"')\]”’]$/.test(previous.text) &&
        (/^\p{Ll}/u.test(first.text) || previous.text.endsWith("-"))) {
      previous.text = joinOcrLines(previous.text, first.text);
      previous.singleLine = false;
      kept.shift();
    }
    for (const paragraph of kept) paragraphs.push(paragraph);
    // why: a blank or plate page between two halves of a paragraph keeps the join
    previous = kept[kept.length - 1] ?? previous;
  }

  return paragraphs.map(({ text, singleLine }) => {
    const allCaps = singleLine && /\p{L}.*\p{L}/u.test(text) && !/\p{Ll}/u.test(text);
    const chapter = /^(chapter|book|part|canto|act|scene|section)\s+([\divxlc]+|[a-z]+)\b/i.test(text);
    // why: one-word lines such as "AND" or "PAGE" on a title page, and contents lines ending in a page number, are not headings
    const heading = text.length <= 80 && (allCaps || chapter) && (text.match(/\p{L}/gu) ?? []).length >= 4 && !/\s\d+$/.test(text) && !/^page\.?$/i.test(text);
    const tag = heading ? "h2" : "p";
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    return `<${tag}>${escaped}</${tag}>`;
  }).join("\n");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function plain(s: string): string {
  // why: one pass of the tag regex can leave a tag behind ("<scr<script>ipt>"), so strip until the text stops changing; lone '<' and '>' stay
  const text = stripTags(s.replace(/\r\n?/g, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n"));
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function descriptionOf(value: unknown): string | null {
  const paragraphs = plain(list(value).join("\n\n")).split(/\n[^\S\n]*\n/);
  return paragraphs.map((p) => p.trim()).filter((p) =>
    !/^(?:Book digitized by Google|Digitized by)\b/i.test(p) &&
    !(p.length <= 120 && /\b\d+(?:\.\d+)?\s*cm\.?$/i.test(p)),
  ).join("\n\n") || null;
}

function openMeta(m: Meta): Raw {
  const meta = m.metadata ?? {};
  if (!isOpen(meta, true)) throw new Error("Internet Archive: this item is not an open book (lending, restricted or not public domain)");
  return meta;
}


// ---- video and audio from curated open collections ----
type MediaKey = "prelinger" | "librivox" | "oldtimeradio";
interface MediaSource { collection: string; mediatype: "movies" | "audio"; type: "video" | "music" | "audiobook"; title: string; fields: string; lang: boolean; strict: boolean }
// why: the scrape API answers a sorted request from a cache keyed on sort, fields and count, not on q (seen 2026-12-09: Popular of one collection came back for another), so every source asks for its own field order
const MEDIA: Record<MediaKey, MediaSource> = {
  prelinger: { collection: "prelinger", mediatype: "movies", type: "video", title: "Prelinger Archives films", fields: "identifier,title,creator,date,licenseurl,mediatype,runtime,collection", lang: false, strict: false },
  librivox: { collection: "librivoxaudio", mediatype: "audio", type: "audiobook", title: "LibriVox recordings", fields: "identifier,creator,title,date,language,licenseurl,mediatype,runtime,collection", lang: true, strict: false },
  // why: oldtimeradio is uploaded by anyone, so an item needs an open licenseurl or a rights note saying public domain
  oldtimeradio: { collection: "oldtimeradio", mediatype: "audio", type: "music", title: "Old Time Radio", fields: "identifier,title,date,creator,rights,licenseurl,mediatype,runtime,collection", lang: false, strict: true },
};
const MEDIA_KEYS = Object.keys(MEDIA) as MediaKey[];
// why: NC and ND licences are left out until the repo decides on them
const OPEN_LICENCE = /^https?:\/\/creativecommons\.org\/(?:publicdomain\/(?:zero|mark)\/|licenses\/(?:publicdomain|by|by-sa)\/)/i;
const CLOSED_LICENCE = /-n[cd](?:[-/]|$)/i;

/** Whether a film or recording may be shown, from its licenseurl and rights values (curated sources pass when they declare nothing, oldtimeradio needs an open licence or a public-domain note). */
export function mediaLicenceOk(src: MediaSource, licenseurl: unknown, rights: unknown): boolean {
  const urls = list(licenseurl);
  if (urls.some((u) => CLOSED_LICENCE.test(u))) return false;
  const good = urls.some((u) => OPEN_LICENCE.test(u)) || list(rights).some((r) => /public domain/i.test(r));
  return good || (!src.strict && urls.length === 0);
}

/** "11:03", "1:02:03" or "90" (seconds) as seconds; null when it is none of them. */
export function runtimeSeconds(v: unknown): number | null {
  const s = first(v)?.trim() ?? "";
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return null;
  return Math.round(s.split(":").reduce((acc, p) => acc * 60 + Number(p), 0));
}

/** The scrape URL of a media source; sort is "downloads desc" or "publicdate desc". */
export function mediaUrl(key: MediaKey, sort: string, cursor: string | null): string {
  const src = MEDIA[key];
  const query = `collection:${src.collection} AND mediatype:${src.mediatype} AND NOT access-restricted-item:true` +
    (src.lang ? langClause() : "") +
    (key === "oldtimeradio" ? ' AND (licenseurl:*publicdomain* OR licenseurl:*licenses\\/by\\/* OR licenseurl:*licenses\\/by-sa\\/* OR rights:"public domain")' : "");
  return `${SCRAPE}?q=${enc(query)}&fields=${src.fields}&count=${COUNT}&sorts=${enc(sort)}` + (cursor ? `&cursor=${enc(cursor)}` : "");
}

function toMediaItem(id: string, m: Raw, src: MediaSource): Item {
  const name = first(m.creator);
  const who = name && !/^unknown$/i.test(name.trim()) ? prettyName(name) : null;
  const item: Item = {
    id,
    type: src.type,
    title: cleanTitle(first(m.title) ?? "") || id,
    url: `${SITE}/details/${id}`,
    thumbnail: `${SITE}/services/img/${id}`,
    creator: who ? { id: who, name: who } : null,
    durationSeconds: runtimeSeconds(m.runtime),
    publishedAtMillis: year(m.date),
    language: bcp47Of(first(m.language)),
  };
  // why: a Prelinger film is a whole work; audiobooks and radio stay ordinary media of their type
  if (src.type === "video") item.kind = "work";
  return item;
}

/** A scrape response of a media source as a page: only items that are in the source's collection and have an open licence. */
export function mediaListing(key: MediaKey, body: { items?: Raw[]; cursor?: string }): Page<Item> {
  const src = MEDIA[key];
  const items: Item[] = [];
  for (const d of body.items ?? []) {
    const id = first(d.identifier);
    if (id && ID.test(id) && first(d.mediatype) === src.mediatype && list(d.collection).includes(src.collection) && mediaLicenceOk(src, d.licenseurl, d.rights)) items.push(toMediaItem(id, d, src));
  }
  return { items, nextCursor: body.cursor ?? null };
}

/** The media source an item of the metadata API belongs to, or null (not in a curated collection, restricted, wrong mediatype or licence). */
export function mediaKeyOf(meta: Raw): MediaKey | null {
  if (first(meta["access-restricted-item"]) === "true") return null;
  const collections = list(meta.collection);
  const key = MEDIA_KEYS.find((k) => collections.includes(MEDIA[k].collection) && first(meta.mediatype) === MEDIA[k].mediatype);
  return key && mediaLicenceOk(MEDIA[key], meta.licenseurl, meta.rights) ? key : null;
}

const encPath = (name: string) => name.split("/").map(encodeURIComponent).join("/");
const downloadUrl = (id: string, name: string) => `${SITE}/download/${id}/${encPath(name)}`;
const publicFiles = (files: Raw[]) => files.filter((f): f is Raw & { name: string } => f.private !== "true" && typeof f.name === "string");
const AUDIO_FORMATS = ["64Kbps MP3", "VBR MP3", "128Kbps MP3", "32Kbps MP3", "24Kbps MP3", "MP3"];
const VIDEO_FORMATS = ["h.264", "MPEG4", "512Kb MPEG4", "h.264 HD", "Ogg Video"];

/** The MP3 files of an audio item in play order, all of one format: the first of AUDIO_FORMATS that is listed, else the MP3 format with the most files. */
export function audioFiles(files: Raw[]): Raw[] {
  const pub = publicFiles(files).filter((f) => /\.mp3$/i.test(f.name as string));
  const byFormat = new Map<string, Raw[]>();
  for (const f of pub) byFormat.set(String(f.format), [...(byFormat.get(String(f.format)) ?? []), f]);
  let hit = AUDIO_FORMATS.map((fmt) => byFormat.get(fmt)).find((l) => l?.length);
  if (!hit) for (const l of byFormat.values()) if (!hit || l.length > hit.length) hit = l;
  return (hit ?? []).sort((x, y) => (Number(x.track) || 0) - (Number(y.track) || 0) || (x.name as string).localeCompare(y.name as string, "en", { numeric: true }));
}

/** The playable video files of an item as streams, MP4 before OGV, tallest first. */
export function videoStreams(files: Raw[], id: string): Stream[] {
  const out: (Stream & { rank: number })[] = [];
  for (const f of publicFiles(files)) {
    const name = f.name as string;
    const ogv = /\.ogv$/i.test(name);
    if (!VIDEO_FORMATS.includes(String(f.format)) || !(ogv || /\.mp4$/i.test(name))) continue;
    const h = Number(f.height);
    out.push({ url: downloadUrl(id, name), kind: "progressive", mimeType: ogv ? "video/ogg" : "video/mp4", height: h > 0 ? h : null, rank: ogv ? 1 : 0 });
  }
  return out.sort((x, y) => x.rank - y.rank || (y.height ?? 0) - (x.height ?? 0)).map(({ rank, ...s }) => s);
}

const audioStream = (id: string, name: string): Stream => ({
  url: downloadUrl(id, name),
  kind: "audio-only",
  mimeType: /\.mp3$/i.test(name) ? "audio/mpeg" : /\.m4a$/i.test(name) ? "audio/mp4" : "audio/ogg",
});

async function mediaDetail(id: string, m: Meta, key: MediaKey): Promise<Detail> {
  const meta = m.metadata ?? {};
  const src = MEDIA[key];
  const detail: Detail = {
    item: toMediaItem(id, meta, src),
    description: descriptionOf(meta.description),
    category: categoryOf(meta.subject),
    views: null,
  };
  if (src.type !== "video") {
    const files = audioFiles(m.files ?? []);
    if (!files.length) throw new Error("Internet Archive: this item has no MP3");
    // why: an audiobook's chapters are its parts even when there is only one; a recording with one file plays as the item itself
    if (files.length > 1 || src.type === "audiobook") {
      detail.parts = files.map((f, i) => ({ id: `${id}/${f.name as string}`, title: first(f.title) ?? `Part ${i + 1}`, durationSeconds: runtimeSeconds(f.length) }));
      detail.partsKind = "parts";
    }
  } else if (!videoStreams(m.files ?? [], id).length) throw new Error("Internet Archive: this item has no MP4 or OGV");
  // why: year and genres sit on Detail for a work; tyba dev is still API 2.7.0, and an older host ignores fields it does not know
  if (src.type === "video") {
    detail.year = filmYear(meta);
    detail.genres = genresOf(meta.subject);
  }
  return detail;
}

const ITEM_LINK = /^https?:\/\/(?:www\.)?archive\.org\/(?:details|download|stream|embed)\/([^/?#]+)/i;

// why: one extension, four kinds of item; each feed says its own type (FeedSection.type, API 1.31.0) so Browse files it under Books, Videos, Audiobooks or Music before any item is loaded
const SECTIONS: { id: string; title: string; type: ContentType; key: MediaKey | null; sort: string }[] = [
  { id: "popular", title: "Popular", type: "book", key: null, sort: SORTS.popular },
  { id: "recent", title: "Recently added", type: "book", key: null, sort: SORTS.recent },
  ...MEDIA_KEYS.flatMap((k) => [
    { id: k, title: MEDIA[k].title, type: MEDIA[k].type, key: k, sort: SORTS.popular },
    { id: `${k}-recent`, title: `${MEDIA[k].title} (recently added)`, type: MEDIA[k].type, key: k, sort: SORTS.recent },
  ]),
];

/** The media source of an item's metadata (a film or recording), null for a book; throws when the item is neither open book nor open media. */
function kindOf(m: Meta): MediaKey | null {
  const meta = m.metadata ?? {};
  if (first(meta.mediatype) === "texts") {
    openMeta(m);
    return null;
  }
  const key = mediaKeyOf(meta);
  if (!key) throw new Error("Internet Archive: this item is not an open book, film or recording (lending, restricted or not in a curated collection)");
  return key;
}

const extension: Extension = {
  async feeds() {
    return SECTIONS.map(({ id, title, type }) => ({ id, title, type }));
  },
  async feed(cursor, section) {
    const c = checkCursor(cursor);
    const s = section === null || section === undefined ? SECTIONS[0] : SECTIONS.find((x) => x.id === section);
    if (!s) throw new Error(`Internet Archive: unknown feed ${section}`);
    return s.key ? mediaListing(s.key, await get(mediaUrl(s.key, s.sort, c))) : listing(await get(scrapeUrl(null, s.sort, c)));
  },
  async search(query, cursor) {
    const c = checkCursor(cursor);
    return listing(await get(scrapeUrl(sanitize(query), null, c)));
  },
  async detail(id) {
    const m = await itemMeta(id);
    const key = kindOf(m);
    if (key) return mediaDetail(id, m, key);
    const meta = m.metadata ?? {};
    const files = m.files ?? [];
    if (!djvuTextFile(files) && !epubFile(files, id)) throw new Error(NO_READABLE_TEXT);
    return {
      item: toItem(id, meta),
      description: descriptionOf(meta.description),
      category: categoryOf(meta.subject),
      views: null,
    };
  },
  // why: a part id is "<item>/<file>" from detail(); it is checked against the item's metadata again, so a made-up id never gets a URL
  async streams(id) {
    const slash = id.indexOf("/");
    if (slash > 0) {
      const item = checkId(id.slice(0, slash));
      const file = id.slice(slash + 1);
      const m = await itemMeta(item);
      const key = kindOf(m);
      if (!key || MEDIA[key].type === "video" || !audioFiles(m.files ?? []).some((f) => f.name === file)) throw new Error("Internet Archive: unknown part");
      return { streams: [audioStream(item, file)], playerHeaders: { "user-agent": UA } };
    }
    const m = await itemMeta(id);
    const key = kindOf(m);
    if (!key) throw new Error("Internet Archive: a book has no stream, open it as a book");
    if (MEDIA[key].type === "video") {
      const streams = videoStreams(m.files ?? [], id);
      if (!streams.length) throw new Error("Internet Archive: this item has no MP4 or OGV");
      const subtitles = filmSubtitles(m.files ?? [], id, bcp47Of(first((m.metadata ?? {}).language)));
      return { streams, ...(subtitles.length ? { subtitles } : {}), playerHeaders: { "user-agent": UA } };
    }
    const file = audioFiles(m.files ?? [])[0];
    if (!file) throw new Error("Internet Archive: this item has no MP3");
    return { streams: [audioStream(id, file.name as string)], playerHeaders: { "user-agent": UA } };
  },
  async book(id) {
    const m = await itemMeta(id);
    openMeta(m);
    const files = m.files ?? [];
    const headers = { "user-agent": UA };
    const original = publicFiles(files).find((f) => f.format === "EPUB" && f.source === "original");
    if (original) return { epub: downloadUrl(id, original.name), headers };
    const textFile = djvuTextFile(files);
    if (textFile) {
      const html = ocrHtml(await getBody(downloadUrl(id, textFile), "text/plain"));
      if (html) return { html, baseUrl: `${SITE}/details/${id}`, headers };
    }
    const file = epubFile(files, id);
    if (file) return { epub: downloadUrl(id, file), headers };
    throw new Error(NO_READABLE_TEXT);
  },
  async resolveUrl(url) {
    const id = ITEM_LINK.exec(url.trim())?.[1];
    return id && ID.test(id) ? { kind: "item", id } : null;
  },
};

globalThis.extension = extension;
