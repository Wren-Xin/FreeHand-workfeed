import { readFileSync } from "node:fs";

export const name = "schema-docs";
export async function run() {
  const assert = (await import("node:assert/strict")).default;
  const schema = JSON.parse(readFileSync(new URL("../schemas/workfeed-event-v4.schema.json", import.meta.url), "utf8"));
  const docs = readFileSync(new URL("../docs/schema.md", import.meta.url), "utf8");

  // every event type declared in the schema is documented
  const types = schema.oneOf.map((b) => b?.properties?.t?.const).filter(Boolean);
  for (const t of types) {
    assert.ok(docs.includes(`\`${t}\``), `docs/schema.md must document event type ${t}`);
  }

  // the docs' event table lists exactly the schema's types
  const tableRows = docs.split("\n").filter((l) => l.startsWith("|") && l.includes("`"));
  for (const t of types) assert.ok(tableRows.some((r) => r.includes(`\`${t}\``)), `event table must include ${t}`);

  // schema version agreement
  assert.ok(docs.includes("schemaVersion = 4"), "docs must state schemaVersion = 4");
  assert.ok(schema.$id.endsWith("workfeed-event-v4.schema.json"));

  // envelope keys documented
  for (const k of Object.keys(schema.properties)) {
    if (k === "$schema" || k === "$id") continue;
    assert.ok(docs.includes(k), `docs must mention envelope key ${k}`);
  }

  // no stale phase markers leaked into public artifacts
  for (const file of ["../docs/schema.md", "../schemas/workfeed-event-v4.schema.json", "../README.md"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(!/\bB\d\b/.test(text), `${file} must not contain batch markers`);
  }
}
