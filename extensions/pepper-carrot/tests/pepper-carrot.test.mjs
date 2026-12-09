// Runs the bundled extension against episodes.json (tests/fixtures, trimmed from the real index) with http, store and readingLanguages stubbed.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const index = readFileSync(new URL("./fixtures/episodes.json", import.meta.url), "utf8");
const UA = "tyba-official-extensions/1.0.0 (pepper-carrot; +https://github.com/marcosfariasdevops/tyba-official-extensions)";

function run(answer = () => [200, index], langs = undefined) {
  const log = [];
  const memory = new Map();
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const [status, body, headers] = answer(url);
      return { url, status, headers: headers ?? {}, body };
    },
  };
  globalThis.store = { get: (k) => memory.get(k) ?? null, set: (k, v) => (v === null ? memory.delete(k) : memory.set(k, v)) };
  globalThis.settings = { get: () => null };
  if (langs === undefined) delete globalThis.readingLanguages;
  else globalThis.readingLanguages = langs;
  new Function(code)();
  return { x: globalThis.extension, log, memory };
}

const B = "https://www.peppercarrot.com/0_sources";

test("feed lists the newest episode first, each in the first reading language it has, English otherwise", async () => {
  const { x, log } = run(undefined, ["pt-BR", "en"]);
  const page = await x.feed(null, "latest");
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items.map((i) => i.id), [
    "ep39_The-Tavern:pt", "ep24_The-Unity-Tree:pt", "ep14_The-Dragon-s-Tooth:pt", "ep08_Pepper-s-Birthday-Party:pt", "ep01_Potion-of-Flight:pt",
  ]);
  assert.equal(page.items[0].title, "Episode 39: The Tavern");
  assert.equal(page.items[3].title, "Episode 8: Pepper's Birthday Party");
  assert.equal(page.items[0].language, "pt");
  assert.equal(page.items[0].url, "https://www.peppercarrot.com/pt/webcomic/ep39_The-Tavern.html");
  assert.equal(page.items[0].type, "comic");
  assert.equal(page.items[0].creator.name, "David Revoy");
  assert.equal(page.items[0].thumbnail, B + "/ep39_The-Tavern/low-res/pt_Pepper-and-Carrot_by-David-Revoy_E39.jpg");
  assert.deepEqual(page.items[0].entry, { seriesId: "pepper-carrot", seriesTitle: "Pepper&Carrot", sectionId: "episodes", section: 1, number: 39 });
  assert.equal(log.length, 1);
  assert.equal(log[0].url, B + "/episodes.json");
});

test("an episode without the reading language falls through to the next, then to English", async () => {
  const list = JSON.parse(index);
  list[0].translated_languages = ["en", "fr"]; // ep01
  const answer = () => [200, JSON.stringify(list)];
  let r = run(answer, ["de", "fr"]);
  let ids = (await r.x.section("pepper-carrot", "episodes", null)).items.map((i) => i.id);
  assert.equal(ids[0], "ep01_Potion-of-Flight:fr");
  r = run(answer, ["ja-JP"]);
  ids = (await r.x.section("pepper-carrot", "episodes", null)).items.map((i) => i.id);
  assert.equal(ids[0], "ep01_Potion-of-Flight:en");
  list[0].translated_languages = ["en"];
  r = run(answer, ["ko"]);
  ids = (await r.x.section("pepper-carrot", "episodes", null)).items.map((i) => i.id);
  assert.equal(ids[0], "ep01_Potion-of-Flight:en");
  r = run(answer);
  ids = (await r.x.section("pepper-carrot", "episodes", null)).items.map((i) => i.id);
  assert.equal(ids[0], "ep01_Potion-of-Flight:en");
});

test("site codes map to ISO tags: zh from cn, nb from no, es from es before mx, and Gallo has none", async () => {
  const list = [{ name: "ep01_Potion-of-Flight", total_pages: 4, translated_languages: ["cn", "en", "go", "mx", "es", "no", "kr"] }];
  const answer = () => [200, JSON.stringify(list)];
  for (const [tag, id, lang] of [["zh-Hans", "cn", "zh"], ["nb", "no", "nb"], ["no", "no", "nb"], ["es-MX", "es", "es"], ["ko", "kr", "ko"], ["gl", "en", "en"]]) {
    const r = run(answer, [tag]);
    const [item] = (await r.x.feed(null, "latest")).items;
    assert.equal(item.id, "ep01_Potion-of-Flight:" + id, tag);
    assert.equal(item.language, lang, tag);
  }
});

test("series: one section of every episode, English poster from the newest, languages as ISO tags", async () => {
  const { x } = run(undefined, ["en"]);
  const s = await x.series("pepper-carrot");
  assert.equal(s.title, "Pepper&Carrot");
  assert.equal(s.sections.length, 1);
  assert.equal(s.sections[0].entryCount, 5);
  assert.equal(s.entryLabel, "episode");
  assert.equal(s.poster, B + "/ep39_The-Tavern/low-res/en_Pepper-and-Carrot_by-David-Revoy_E39.jpg");
  assert.match(s.description, /David Revoy/);
  assert.match(s.description, /CC BY 4\.0/);
  assert.ok(s.languages.includes("zh") && s.languages.includes("ast") && !s.languages.includes("cn"));
  await assert.rejects(x.series("other"), /bad series/);
  await assert.rejects(x.section("other", "episodes", "20"), /bad section/);
});

test("section lists episodes oldest first, 20 a page with a cursor", async () => {
  const list = Array.from({ length: 25 }, (_, i) => ({ name: `ep${String(i + 1).padStart(2, "0")}_Test`, total_pages: 3, translated_languages: ["en"] }));
  const { x } = run(() => [200, JSON.stringify(list)], ["en"]);
  const first = await x.section("pepper-carrot", "episodes", null);
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].entry.number, 1);
  assert.equal(first.nextCursor, "20");
  const second = await x.section("pepper-carrot", "episodes", "20");
  assert.equal(second.items.length, 5);
  assert.equal(second.nextCursor, null);
  await assert.rejects(x.section("pepper-carrot", "episodes", "x"), /bad page cursor/);
  await assert.rejects(x.section("pepper-carrot", "nope", null), /bad section/);
  await assert.rejects(x.section("pepper-carrot", "nope", "20"), /bad section/);
});

test("pages builds low-res page URLs 00 to total_pages in the chosen translation, with the User-Agent", async () => {
  const { x } = run(undefined, ["en"]);
  const p = await x.pages("ep01_Potion-of-Flight:fr");
  assert.deepEqual(p.images.map((i) => i.url.slice(-10)), ["E01P00.jpg", "E01P01.jpg", "E01P02.jpg", "E01P03.jpg", "E01P04.jpg"]);
  assert.equal(p.images[0].url, B + "/ep01_Potion-of-Flight/low-res/fr_Pepper-and-Carrot_by-David-Revoy_E01P00.jpg");
  assert.equal(p.headers["user-agent"], UA);
  const few = run(() => [200, JSON.stringify([{ name: "ep01_Potion-of-Flight", total_pages: 4, translated_languages: ["en"] }])]);
  await assert.rejects(few.x.pages("ep01_Potion-of-Flight:gd"), /no gd translation/);
  await assert.rejects(x.pages("ep99_Missing:en"), /no episode/);
});

test("ids that do not fit the directory pattern never build a request", async () => {
  const { x, log } = run();
  for (const id of ["../etc:en", "ep01_Potion-of-Flight", "ep01_Potion-of-Flight:xx", "ep01_Potion-of-Flight:en:x", "ep1_a:en", "ep01_a/b:en"]) {
    await assert.rejects(x.pages(id), /bad id/, id);
    await assert.rejects(x.detail(id), /bad id/, id);
  }
  assert.equal(log.length, 0);
});

test("detail carries the credit and needs no request", async () => {
  const { x, log } = run(undefined, ["en"]);
  const d = await x.detail("ep24_The-Unity-Tree:en");
  assert.equal(d.item.title, "Episode 24: The Unity Tree");
  assert.equal(d.item.url, "https://www.peppercarrot.com/en/webcomic/ep24_The-Unity-Tree.html");
  assert.equal((await x.detail("ep24_The-Unity-Tree:cn")).item.url, "https://www.peppercarrot.com/cn/webcomic/ep24_The-Unity-Tree.html");
  assert.match(d.description, /CC BY 4\.0/);
  assert.equal(log.length, 0);
});

test("search finds the series card by name, episodes by title or number", async () => {
  const { x } = run(undefined, ["en"]);
  let page = await x.search("pepper", null);
  assert.equal(page.items[0].kind, "series");
  assert.equal(page.items[0].id, "pepper-carrot");
  page = await x.search("tavern", null);
  assert.deepEqual(page.items.map((i) => i.id), ["ep39_The-Tavern:en"]);
  page = await x.search("dragon's", null);
  assert.deepEqual(page.items.map((i) => i.id), ["ep14_The-Dragon-s-Tooth:en"]);
  page = await x.search("24", null);
  assert.deepEqual(page.items.map((i) => i.id), ["ep24_The-Unity-Tree:en"]);
  page = await x.search("zzz", null);
  assert.deepEqual(page.items, []);
});

test("a 429 or 503 stops requests until Retry-After has passed; other errors name the status", async () => {
  let r = run(() => [429, "", { "Retry-After": "120" }]);
  await assert.rejects(r.x.feed(null, "latest"), /in 120 s/);
  r.log.length = 0;
  await assert.rejects(r.x.feed(null, "latest"), /try again in 1(19|20) s/);
  assert.equal(r.log.length, 0);
  r = run(() => [503, "", { "retry-after": new Date(Date.now() + 90000).toUTCString() }]);
  await assert.rejects(r.x.feed(null, "latest"), /in (89|90|91) s/);
  r = run(() => [503, ""]);
  await assert.rejects(r.x.feed(null, "latest"), /in 60 s/);
  r = run(() => [500, ""]);
  await assert.rejects(r.x.feed(null, "latest"), /HTTP 500/);
});

test("every request carries the User-Agent with its contact URL", async () => {
  const r = run(undefined, ["en"]);
  await r.x.feed(null, "latest");
  await r.x.pages("ep01_Potion-of-Flight:en");
  for (const l of r.log) assert.equal(l.headers["user-agent"], UA);
});

test("resolveUrl takes episode pages and source paths, nothing else", async () => {
  const { x, log } = run(undefined, ["fr"]);
  assert.deepEqual(await x.resolveUrl("https://www.peppercarrot.com/en/webcomic/ep24_The-Unity-Tree.html"), { kind: "item", id: "ep24_The-Unity-Tree:fr" });
  assert.deepEqual(await x.resolveUrl("https://peppercarrot.com/0_sources/ep01_Potion-of-Flight/"), { kind: "item", id: "ep01_Potion-of-Flight:fr" });
  for (const u of ["https://www.peppercarrot.com/en/webcomic/", "https://evil.example/www.peppercarrot.com/en/webcomic/ep24_The-Unity-Tree.html", "https://www.peppercarrot.com.evil.example/en/webcomic/ep24_The-Unity-Tree.html", "http://www.peppercarrot.com/en/webcomic/ep24_The-Unity-Tree.html", "nope"]) {
    assert.equal(await x.resolveUrl(u), null, u);
  }
  assert.equal(log.length, 0);
});

test("search pages the series card and the hits as one list, with no hit skipped", async () => {
  const list = Array.from({ length: 25 }, (_, i) => ({ name: `ep${String(i + 1).padStart(2, "0")}_Pepper-test`, total_pages: 3, translated_languages: ["en"] }));
  const { x } = run(() => [200, JSON.stringify(list)], ["en"]);
  const first = await x.search("pepper", null);
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].kind, "series");
  assert.equal(first.nextCursor, "20");
  const second = await x.search("pepper", first.nextCursor);
  assert.equal(second.nextCursor, null);
  const numbers = [...first.items, ...second.items].filter((i) => i.kind !== "series").map((i) => i.entry.number);
  assert.deepEqual(numbers, Array.from({ length: 25 }, (_, i) => i + 1));
  const e = await x.search("e", null);
  assert.ok(e.items.every((i) => i.kind !== "series"));
  assert.equal(e.items.length, 20);
  assert.equal(e.items[0].entry.number, 1);
  assert.equal((await x.search("e", e.nextCursor)).items.length, 5);
});

test("the series card matches the start of a name word, or three characters of the name", async () => {
  const { x } = run(undefined, ["en"]);
  const card = async (q) => (await x.search(q, null)).items.some((i) => i.kind === "series");
  for (const q of ["", "p", "pe", "car", "pepper&c", "per car"]) assert.equal(await card(q), q !== "per car", q);
  for (const q of ["e", "r", "pp", "arrot", "ep"]) assert.equal(await card(q) , q === "arrot", q);
});
