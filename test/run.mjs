// Test runner — each test file exports { name, run }.
const suites = [
  "trace-locator.test.mjs",
  "import.test.mjs",
  "replay.test.mjs",
  "checkpoints.test.mjs",
  "schema-docs.test.mjs",
  "schema-validate.test.mjs",
];
let failed = 0;
for (const file of suites) {
  const mod = await import(`./${file}`);
  try {
    await mod.run();
    console.log(`PASS ${mod.name ?? file}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${mod.name ?? file}: ${err?.message ?? err}`);
    if (err?.stack) console.log(err.stack);
  }
}
console.log(failed === 0 ? "ALL SUITES PASS" : `${failed} SUITE(S) FAILED`);
process.exitCode = failed === 0 ? 0 : 1;
