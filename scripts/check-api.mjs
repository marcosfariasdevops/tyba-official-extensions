// Fails when tyba's extension API moved and this repo's guidance did not.
// Usage: node scripts/check-api.mjs <path to tyba's Api.kt>
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path) throw new Error("usage: node scripts/check-api.mjs <path to Api.kt>");
const api = readFileSync(path, "utf8");
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const problems = [];

const version = /const val API_VERSION: String = "([\d.]+)"/.exec(api)?.[1];
if (!version) throw new Error(`no API_VERSION in ${path}`);
const escaped = version.replaceAll(".", "\\.");

// each file that states which API it describes, and how it says so
for (const [file, says] of [
  ["sdk/tyba.d.ts", `mirror of tyba :extension-api ${escaped}\\b`],
  ["docs/writing-an-extension.md", `\\(now ${escaped}\\)`],
  ["docs/writing-an-extension.md", `^\\|[^|\\n]*\\b${escaped}\\b`],
  ["docs/quick-extension-prompt.md", `for extension API ${escaped}\\b`],
  ["README.md", `extension API ${escaped}\\b`],
  ["ARCHITECTURE.md", `extension API \\(${escaped} now\\b`],
]) {
  if (!new RegExp(says, "m").test(read(file))) problems.push(`${file} does not say API ${version} (expected /${says}/)`);
}

// why: a number can be raised without the content, so every property of the API's data classes must be in the SDK too
const sdk = read("sdk/tyba.d.ts");
const code = api.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
for (const { 0: head, 1: name, index } of code.matchAll(/data class (\w+)(?:<\w+>)?\(/g)) {
  // the constructor ends at the bracket that closes it; annotations and defaults bring brackets of their own
  let end = index + head.length;
  for (let depth = 1; depth && end < code.length; end++) depth += code[end] === "(" ? 1 : code[end] === ")" ? -1 : 0;
  for (const [, field] of code.slice(index, end).matchAll(/\bval (\w+):/g)) {
    if (!new RegExp(`\\b${field}\\b`).test(sdk)) problems.push(`sdk/tyba.d.ts lacks ${name}.${field}`);
  }
}

if (problems.length) {
  console.error(`tyba's extension API (${version}) and this repo's guidance differ:\n- ${problems.join("\n- ")}`);
  console.error("Update the files above; see AGENTS.md, \"When tyba's extension API gains a version\".");
  process.exit(1);
}
console.log(`guidance matches extension API ${version}`);
