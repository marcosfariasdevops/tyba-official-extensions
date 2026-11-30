// Runs the bundled extension against the real New Releases feed (trimmed) and an OPDS page shaped after it.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const lib = await import(`data:text/javascript,${encodeURIComponent((await build({ entryPoints: [src], bundle: true, write: false, format: "esm", target: "es2023" })).outputFiles[0].text)}`);
const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

const SITE = "https://standardebooks.org";
const NEW = SITE + "/feeds/atom/new-releases";
const OPDS = SITE + "/feeds/opds/all";
const UA = "tyba-official-extensions/1.0.0 (standard-ebooks)";
const HUME = "david-hume/an-enquiry-concerning-the-principles-of-morals";
const HUME_EPUB = `${SITE}/ebooks/${HUME}/downloads/david-hume_an-enquiry-concerning-the-principles-of-morals.epub?source=feed`;
const atom = fixture("new-releases.atom");
const opds = fixture("opds-search.xml");

/** Answers http from a URL -> [status, body] table; anything else is a 404 and is listed in `missed`. */
function run(table = {}, opts = {}) {
  const log = [];
  const missed = [];
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers ?? {} });
      const hit = table[url];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: {}, body: hit ? hit[1] : "" };
    },
  };
  globalThis.settings = { get: (k) => opts.settings?.[k] ?? null };
  const kv = new Map();
  globalThis.store = { get: async (k) => kv.get(k) ?? null, set: async (k, v) => void kv.set(k, v) };
  globalThis.readingLanguages = opts.languages;
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

const MAIL = { settings: { patronEmail: " a@b.c " } };
const q = (s, p = 1) => `${OPDS}?query=${s}&per-page=48&page=${p}`;

test("the new feed lists books with the feed's own URL, thumbnail, author and language, and sends no authorization", async () => {
  const { x, log, missed } = run({ [NEW]: [200, atom] });
  const page = await x.feed(null, "new");
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers["user-agent"], UA);
  assert.equal(log[0].headers.authorization, undefined);
  assert.equal(page.nextCursor, null);
  assert.equal(page.items.length, 2);
  assert.deepEqual(page.items[0], {
    id: HUME, type: "book", title: "An Enquiry Concerning the Principles of Morals", url: `${SITE}/ebooks/${HUME}`,
    thumbnail: `${SITE}/ebooks/${HUME}/downloads/cover-thumbnail.jpg`, creator: { id: "David Hume", name: "David Hume" },
    publishedAtMillis: Date.UTC(2026, 10, 30, 3, 17, 6), language: "en",
  });
  assert.equal(page.items[1].id, "italo-svevo/confessions-of-zeno/beryl-de-zoete");
  assert.deepEqual((await x.feed(null, null)).items.length, 2);
});

test("feeds lists All ebooks only with an email", async () => {
  assert.deepEqual((await run().x.feeds()).map((f) => f.id), ["new"]);
  assert.deepEqual((await run({}, MAIL).x.feeds()).map((f) => f.id), ["new", "all"]);
  assert.deepEqual((await run({}, { settings: { patronEmail: "  " } }).x.feeds()).map((f) => f.id), ["new"]);
});

test("search needs an email; with one it sends Basic auth to the OPDS URL and pages", async () => {
  const none = run();
  await assert.rejects(none.x.search("animal", null), /needs a Patrons Circle email/);
  await assert.rejects(none.x.feed(null, "all"), /needs a Patrons Circle email/);
  assert.equal(none.log.length, 0);
  const xml48 = opds.replace("</feed>", opds.match(/<entry>[\s\S]*<\/entry>/)[0].repeat(23) + "</feed>");
  const { x, log, missed } = run({ [q("animal%20farm")]: [200, xml48], [q("", 2)]: [200, opds] }, MAIL);
  const p = await x.search(" animal farm ", null);
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers.authorization, "Basic " + Buffer.from("a@b.c:").toString("base64"));
  assert.equal(log[0].headers["user-agent"], UA);
  assert.equal(p.items.length, 48);
  assert.equal(p.items[0].id, "george-orwell/animal-farm");
  assert.equal(p.items[0].thumbnail, `${SITE}/ebooks/george-orwell/animal-farm/downloads/cover-thumbnail.jpg`);
  assert.equal(p.nextCursor, "2");
  const all = await x.feed("2", "all");
  assert.equal(all.nextCursor, null);
  assert.equal(log[1].url, q("", 2));
});

test("a bad cursor throws before any request", async () => {
  const { x, log } = run({}, MAIL);
  for (const c of ["abc", "-1", "12345", "1&x=2"]) await assert.rejects(x.search("a", c), /bad page cursor/);
  await assert.rejects(x.feed("../x", "all"), /bad page cursor/);
  assert.equal(log.length, 0);
});

test("401 maps to the email message, which does not contain the email", async () => {
  const { x } = run({ [q("a")]: [401, "denied"], [NEW]: [503, ""] }, MAIL);
  await assert.rejects(x.search("a", null), (e) => /did not accept the Patrons Circle email/.test(e.message) && !e.message.includes("a@b.c"));
  await assert.rejects(x.feed(null, "new"), /busy/);
});

test("detail from the new feed: description, category and date", async () => {
  const { x, log } = run({ [NEW]: [200, atom] });
  const d = await x.detail(HUME);
  assert.equal(log.length, 1);
  assert.equal(d.item.title, "An Enquiry Concerning the Principles of Morals");
  assert.match(d.description, /^David Hume published The Enquiry Concerning the Principles of Morals in 1751/);
  assert.ok(d.description.includes("\n\n"));
  assert.ok(!/[<>]/.test(d.description));
  assert.equal(d.category, "Nonfiction");
  assert.equal(d.item.publishedAtMillis, Date.UTC(2026, 10, 30, 3, 17, 6));
  assert.equal(d.views, null);
  await assert.rejects(x.detail("../x"), /bad book id/);
});

test("an id missing from the feed throws the patron message, or falls back to OPDS with an email", async () => {
  const none = run({ [NEW]: [200, atom] });
  await assert.rejects(none.x.detail("george-orwell/animal-farm"), /Patrons Circle email opens the rest/);
  assert.equal(none.log.length, 1);
  const { x, log, missed } = run({ [NEW]: [200, atom], [q("animal%20farm")]: [200, opds] }, MAIL);
  const d = await x.detail("george-orwell/animal-farm");
  assert.deepEqual(missed, []);
  assert.equal(d.item.title, "Animal Farm");
  assert.equal(d.description, "About Animal Farm.");
  assert.equal(d.category, "Fiction");
  assert.equal(log[0].headers.authorization, undefined);
  assert.ok(log[1].headers.authorization.startsWith("Basic "));
  const b = await x.book("george-orwell/animal-farm");
  assert.equal(b.epub, `${SITE}/ebooks/george-orwell/animal-farm/downloads/george-orwell_animal-farm.epub?source=feed`);
});

test("book returns the recommended epub exactly as the feed gives it, with no authorization", async () => {
  const { x, log } = run({ [NEW]: [200, atom] }, MAIL);
  assert.deepEqual(await x.book(HUME), { epub: HUME_EPUB, headers: { "user-agent": UA } });
  assert.equal(log[0].headers.authorization, undefined);
});

test("resolveUrl takes book pages, downloads and text links, and nothing else", async () => {
  const { x, log } = run();
  for (const url of [
    `${SITE}/ebooks/${HUME}`,
    `https://www.standardebooks.org/ebooks/${HUME}?x=1#y`,
    `${HUME_EPUB}`,
    `${SITE}/ebooks/${HUME}/text/single-page`,
    `${SITE}/ebooks/${HUME}/downloads/cover.jpg`,
  ]) assert.deepEqual(await x.resolveUrl(url), { kind: "item", id: HUME }, url);
  assert.deepEqual(await x.resolveUrl(`${SITE}/ebooks/italo-svevo/confessions-of-zeno/beryl-de-zoete`), { kind: "item", id: "italo-svevo/confessions-of-zeno/beryl-de-zoete" });
  for (const url of [`${SITE}/ebooks/david-hume`, "https://example.org/ebooks/" + HUME, `${SITE}/`]) assert.equal(await x.resolveUrl(url), null, url);
  assert.equal(log.length, 0);
});

test("base64 matches Buffer for ASCII and non-ASCII input", () => {
  for (const s of ["", "a", "ab", "abc", "a@b.c:", "josé@exemplo.com.br:", "日本語:", "😀x"]) assert.equal(lib.base64(s), Buffer.from(s).toString("base64"), s);
});

test("no requested URL leaves the allowed set", async () => {
  const { x, log } = run({ [NEW]: [200, atom], [q("a")]: [200, opds], [q("")]: [200, opds], [q("x")]: [200, opds] }, MAIL);
  await x.feed(null, "new");
  await x.feed(null, "all");
  await x.search("a", null);
  await x.detail(HUME);
  await x.book(HUME);
  await x.detail("george-orwell/animal-farm").catch(() => {});
  await x.resolveUrl(`${SITE}/ebooks/${HUME}`);
  const epubs = new Set([...atom.matchAll(/href="([^"]+\.epub\?source=feed)"/g)].map((m) => m[1]));
  assert.ok(log.length > 3);
  for (const { url } of log) assert.ok(url === NEW || url.startsWith(OPDS + "?") || epubs.has(url), url);
});
