# TODOS

## Skill

### Re-check Claude's transcription after every SKILL.md change

**What:** Keep the slice photo's hand-written lesson as a private local answer key (`~/study-pages/baseline/`) and re-run the M5 fidelity and box comparison whenever `SKILL.md` changes.

**Why:** A small prompt edit can quietly make Claude start "fixing" spelling or misplacing line boxes, which breaks the promise that your notes are never changed.

**Context:** M5 (see `docs/designs/notes-to-study-page.md`, Next Steps) builds this comparison once, with two pass bars: at least 95% of lines exact with zero "fixed" lines, and boxes on at least 80% of lines. This item makes it repeatable, for example as a `study.py check-baseline` step or a short script. The answer key holds your private notes, so it stays on your laptop and CI can't run it. Added by eng review decision D8 on 2026-11-29.

**Effort:** S
**Priority:** P2
**Depends on:** M5

### Consider an all-JavaScript toolchain if the Claude app has Node

**What:** If M6 finds that the Claude app's sandbox can run Node, consider replacing `scripts/study.py`, `scripts/lesson.py` and the JSON widget manifests with one Node build in which each widget validates its own operations.

**Why:** Right now each widget's list of operations is written twice, once in its JSON manifest and once in code, and a test keeps them in sync. A single-language toolchain removes that duplicate list.

**Context:** This came out of the design-twice comparison in the eng review (Section 1, finding 5, in `docs/designs/notes-to-study-page.md`). Python was kept for v1 because nobody yet knows whether Node is available everywhere the skill runs. The decision point is the M6 phone test. Added by eng review decision D9 on 2026-11-29.

**Effort:** M
**Priority:** P3
**Depends on:** M6

## Completed
