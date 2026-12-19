Rebuild the workfeed evidence for this project:

1. Run the import/replay pipeline (see README "Usage" for the exact command; install with `npm i -D freehand-workfeed` if missing).
2. Read the generated digest, sections in this order: anomalies → boundary observations → evidence integrity → model calls.
3. Summarize in three short bullets: what the boundaries claim, whether evidence checks passed, where calls/retries clustered.
4. If `.workfeed/experience.md` exists, note whether this session's facts contradict any lesson there.

Keep conclusions and evidence separate. Facts only; no scores.
