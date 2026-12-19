import { locateTrace } from "../src/trace-locator.ts";
import assert from "node:assert/strict";

export const name = "trace-locator";

export async function run() {
  // session dir under $FREEHAND_HOME/sessions/<id> → $FREEHAND_HOME/trace/<id>
  const r1 = locateTrace("/root/freehand-home/sessions/20261219-130635-e4a74a");
  assert.equal(r1.traceDir, "/root/freehand-home/trace/20261219-130635-e4a74a");
  assert.equal(r1.via, "session-root");

  // trailing separators tolerated
  const r2 = locateTrace("C:\\fh\\sessions\\abc-123\\");
  assert.equal(r2.traceDir, "C:/fh/trace/abc-123");
  assert.equal(r2.via, "session-root");

  // non-session run root → hidden sibling .<name>.trace
  const r3 = locateTrace("/tmp/some-run");
  assert.equal(r3.traceDir, "/tmp/.some-run.trace");
  assert.equal(r3.via, "hidden-sibling");

  // bare session id + freehand home
  const r4 = locateTrace("20261219-130635-e4a74a", "/root/freehand-home");
  assert.equal(r4.traceDir, "/root/freehand-home/trace/20261219-130635-e4a74a");
  assert.equal(r4.via, "session-root");
}
