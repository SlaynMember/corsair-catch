# GSD State

## Mobile review branch

- `codex/mobile-storm-reef` starts at `9dd3ec83`. Keep production on `master` pending independent preview review.
- First draft covers touch ownership, portrait pause, staged loading, and a playable round trip through fishing, battle and Continue. Run `npm run smoke` and `npx playwright test e2e/voyage.spec.ts --workers=1` headlessly.

## Earlier milestone notes

**Active Milestone:** M002: Boss Battles
**Active Slice:** S01 complete — ready for S02
**Phase:** slice-complete
**Slice Branch:** gsd/M002/S01
**Next Action:** Plan and execute S02 (Boss Ships in Sailing)
**Last Updated:** 2026-03-15
**Requirements Status:** 15 active · 13 validated · 3 deferred · 0 out of scope

## Milestone Registry

- M001: Playtest Bug Fix Pass — ✅ COMPLETE
- M002: Boss Battles — S01 ✅, S02 pending, S03 pending
- M003: Battle Juice — QUEUED
- M004: Sound Effects — QUEUED
- M005: Fishing Depth — QUEUED
- M006: Island Scenes — QUEUED

## Recent Changes (March 15, 2026 evening)

Post-S01 polish pass committed to master:
- Beach3 TMX map fully rewritten (walkable zones, colliders, spawn position)
- Battle: opaque backdrop, removed wooden deck platforms, fixed pirate portrait ghost
- HUD: redesigned bag/team/volume buttons with Graphics API
- Chest no longer reappears after whiteout death
- Key hints ([C]/[T]/[I]) more visible in battle
- Rules: headless-only tests, auto-deploy on completion

## Blockers

- None
