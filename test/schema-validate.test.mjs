import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { importTrace } from "../src/import.ts";
import { replayJournal } from "../src/replay.ts";

export const name = "schema-validate";

// A focused, dependency-free validator that enforces the NORMATIVE rules declared in
// the real schema file (top-level required, the v==4 conditional, the matching oneOf
// branch's required set, const/type of branch properties, and the call end ok:false →
// status conditional). It reads schemas/workfeed-event-v4.schema.json directly, so if
// the schema's constraints change the test follows them — this is what the old
// schema-docs test never did (it only checked doc/schema string agreement).
// NOTE: this enforces the schema SUBSET the producer relies on (required sets, consts, the
// v==4 and ok:false conditionals, basic types) — not full JSON-Schema draft-07 semantics. A
// complete validator such as Ajv can replace it later without touching the assertions below.
const schema = JSON.parse(readFileSync(new URL("../schemas/workfeed-event-v4.schema.json", import.meta.url), "utf8"));

function branchFor(t) {
  return schema.oneOf.find((b) => b?.properties?.t?.const === t);
}
function typeOk(prop, val) {
  if (prop.enum) return prop.enum.includes(val);
  switch (prop.type) {
    case "integer": return Number.isInteger(val);
    case "string": return typeof val === "string";
    case "boolean": return typeof val === "boolean";
    case "object": return val !== null && typeof val === "object";
    default: return true;
  }
}
function validateLine(e) {
  const errs = [];
  for (const r of schema.required) if (e[r] === undefined) errs.push(`missing required ${r}`);
  if (e.v !== undefined && schema.properties.v.enum && !schema.properties.v.enum.includes(e.v)) errs.push(`v not in enum`);
  const cond = schema.allOf?.[0];
  if (cond && cond.if.properties.v.const === e.v) for (const r of cond.then.required) if (e[r] === undefined) errs.push(`v4 missing ${r}`);
  const br = branchFor(e.t);
  if (!br) return [...errs, `no branch for t=${e.t}`];
  for (const r of br.required) if (e[r] === undefined) errs.push(`branch missing required ${r}`);
  for (const [k, prop] of Object.entries(br.properties || {})) {
    if (prop.const !== undefined && e[k] !== prop.const) errs.push(`${k} !== const ${prop.const}`);
    if (e[k] !== undefined && prop.type && !typeOk(prop, e[k])) errs.push(`${k} wrong type`);
  }
  const callCond = br.allOf?.[0];
  if (callCond) {
    const ip = callCond.if.properties;
    const reqMet = (callCond.if.required || []).every((k) => e[k] !== undefined);
    const phaseMatch = ip.phase ? e.phase === ip.phase.const : true;
    const okMatch = ip.ok ? e.ok === ip.ok.const : true;
    if (reqMet && phaseMatch && okMatch) for (const r of callCond.then.required) if (e[r] === undefined) errs.push(`ok:false missing ${r}`);
  }
  return errs;
}

const REQ = '{"n":1,"kind":"request","ts":1.0,"turn":0,"frame":"f","key":"input","keep":0,"add":[],"items":0,"sha":"s","bytes":1}\n';
const FIXTURE = fileURLToPath(new URL("./fixtures/trace", import.meta.url));
const SID = "20261219-130635-e4a74a";

/** stage the real fixture under a temp home as <home>/trace/<sid>/ */
function fixtureHome() {
  const home = mkdtempSync(join(tmpdir(), "fhwf-home-"));
  cpSync(FIXTURE, join(home, "trace", SID), { recursive: true });
  return home;
}

export async function run() {
  const assert = (await import("node:assert/strict")).default;

  // 1. every line the real fixture import emits is schema-valid, keys unique
  {
    const home = mkdtempSync(join(tmpdir(), "fhwf-sv-"));
    try {
      const out = join(home, "j.jsonl");
      importTrace({ sessionRoot: "20261219-130635-e4a74a", freehandHome: fixtureHome(), outPath: out, pid: 9 });
      const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.ok(lines.length > 0);
      for (const e of lines) assert.deepEqual(validateLine(e), [], `line invalid: ${JSON.stringify(e)}`);
      const keys = new Set(lines.map((e) => e.key));
      assert.equal(keys.size, lines.length, "keys unique within journal");
    } finally { rmSync(home, { recursive: true, force: true }); }
  }

  // 2. P0-4: a failed call with no provider status is normalized (status present) and
  //    the upstream error is preserved — the line stays schema-valid.
  {
    const home = mkdtempSync(join(tmpdir(), "fhwf-fail-"));
    try {
      const traceDir = join(home, "trace", "sid-fail");
      mkdirSync(traceDir, { recursive: true });
      writeFileSync(join(traceDir, "requests.jsonl"), REQ + '{"n":1,"kind":"response","ts":2.0,"ok":false,"error":"provider 503"}\n');
      writeFileSync(join(traceDir, "blobs.jsonl"), "");
      const out = join(home, "j.jsonl");
      importTrace({ sessionRoot: "sid-fail", freehandHome: home, outPath: out, pid: 1 });
      const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const end = lines.find((e) => e.t === "call" && e.phase === "end");
      assert.ok(end, "an end line was emitted");
      assert.equal(end.ok, false);
      assert.ok(end.status !== undefined, "status present on ok:false (P0-4)");
      assert.equal(end.error, "provider 503", "upstream error preserved (P0-4)");
      assert.deepEqual(validateLine(end), [], "failure line is schema-valid");
    } finally { rmSync(home, { recursive: true, force: true }); }
  }

  // 3. P0-2: two different sessions that reuse the same call number both survive in a
  //    shared journal — no silent drop.
  {
    const home = mkdtempSync(join(tmpdir(), "fhwf-multi-"));
    try {
      for (const sid of ["sid-A", "sid-B"]) {
        const d = join(home, "trace", sid);
        mkdirSync(d, { recursive: true });
        writeFileSync(join(d, "requests.jsonl"), REQ);
        writeFileSync(join(d, "blobs.jsonl"), "");
      }
      const out = join(home, "j.jsonl");
      const rA = importTrace({ sessionRoot: "sid-A", freehandHome: home, outPath: out, pid: 1 });
      const rB = importTrace({ sessionRoot: "sid-B", freehandHome: home, outPath: out, pid: 1 });
      assert.equal(rB.emitted, rA.emitted, "second session not swallowed by first (P0-2)");
      const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const starts = lines.filter((e) => e.t === "call" && e.phase === "start");
      assert.equal(starts.length, 2);
      assert.deepEqual(new Set(starts.map((e) => e.sid)), new Set(["sid-A", "sid-B"]));
      const r = replayJournal(out);
      assert.equal(r.calls.starts, 2);
    } finally { rmSync(home, { recursive: true, force: true }); }
  }

  // 4. P0-3: editing a checkpoint under the same cpId appends a revision line (visible),
  //    and replay reports it as a fact.
  {
    const proj = mkdtempSync(join(tmpdir(), "fhwf-rev-"));
    const home = fixtureHome();
    try {
      const cpDir = join(proj, ".workfeed", "checkpoints");
      mkdirSync(cpDir, { recursive: true });
      const cpPath = join(cpDir, "cp-001.json");
      writeFileSync(cpPath, JSON.stringify({ v: 1, id: "cp-001", task: 1, claim: "first", basis: ["b1"], supersedes: [], ts: "2026-12-19T13:10:00Z" }));
      const out = join(proj, "j.jsonl");
      importTrace({ sessionRoot: SID, freehandHome: home, outPath: out, projectRoot: proj, pid: 1 });
      // edit the claim under the same id
      writeFileSync(cpPath, JSON.stringify({ v: 1, id: "cp-001", task: 1, claim: "revised", basis: ["b2"], supersedes: [], ts: "2026-12-19T13:11:00Z" }));
      const r2 = importTrace({ sessionRoot: SID, freehandHome: home, outPath: out, projectRoot: proj, pid: 1 });
      assert.ok(r2.emitted >= 1, "revision appended, not skipped (P0-3)");
      const bLines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.t === "boundary");
      assert.equal(bLines.length, 2, "two boundary lines for the edited cpId");
      assert.notEqual(bLines[0].cpHash, bLines[1].cpHash, "cpHash differs across revision");
      const r = replayJournal(out);
      assert.equal(r.boundaries.revisions.length, 1, "replay reports the revision");
      assert.ok(r.anomalies.some((a) => a.startsWith("checkpoint revision:")));
    } finally { rmSync(proj, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); }
  }
}
