import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("./plain.ts", import.meta.url).pathname;
const { stripTags } = await import("data:text/javascript," + encodeURIComponent((await build({ entryPoints: [src], bundle: true, write: false, format: "esm", target: "es2023" })).outputFiles[0].text));

test("stripTags drops real tags and keeps text that only looks like one", () => {
  assert.equal(stripTags("<b>bold</b>"), "bold");
  assert.equal(stripTags("<br/>x"), "x");
  assert.equal(stripTags("I <3 cats"), "I <3 cats");
  assert.equal(stripTags("a < b > c"), "a < b > c");
  assert.equal(stripTags("1 < 2"), "1 < 2");
  assert.equal(stripTags("1 > 0"), "1 > 0");
  assert.equal(stripTags("<!-- hide -->shown"), "shown");
});

test("stripTags keeps going until a nested leftover cannot rebuild a tag", () => {
  assert.equal(stripTags("<scr<script>ipt>"), "");
  assert.ok(!/<script/i.test(stripTags("<scr<script>ipt>alert(1)</scr</script>ipt>")));
  assert.equal(stripTags("<<b>script>x"), "x");
  assert.equal(stripTags("<scr<script>ipt>alert(1)</scr</script>ipt>"), "alert(1)");
});
