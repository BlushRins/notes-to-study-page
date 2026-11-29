# TODOS

## Skill

### Re-check Claude's transcription after every SKILL.md change

**What:** Keep the slice photo's hand-written lesson as a private local answer key (`~/study-pages/baseline/`) and re-run the M5 fidelity and box comparison whenever `SKILL.md` changes.

**Why:** A small prompt edit can quietly make Claude start "fixing" spelling or misplacing line boxes, which breaks the promise that your notes are never changed.

**Context:** M5 (see `docs/designs/notes-to-study-page.md`, Next Steps) builds this comparison once, with two pass bars: at least 95% of lines exact with zero "fixed" lines, and boxes on at least 80% of lines. This item makes it repeatable, for example as a `study.py check-baseline` step or a short script. The answer key holds your private notes, so it stays on your laptop and CI can't run it. Added by eng review decision D8 on 2026-11-29.

**Effort:** S
**Priority:** P2
**Depends on:** M5

## Completed
