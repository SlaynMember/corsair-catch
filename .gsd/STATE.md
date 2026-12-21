# GSD State

## Shore prompts and fleet selection

- [Latest combined draft](https://6b28bfc9a846e6343446e54b--corsair-catch-demo.netlify.app/) includes a follow-up to keep the new role label clear of burn and paralysis. The battle test measures space for the badge even if no effect lands, including after swapping crew.
- A slow background preview and the sailing loader could both insert the same ship into the texture cache. Reuse loaded hulls, use a different key for a gameplay request still in flight, and retry any missing previews on return. `e2e/fleet-loading.spec.ts` holds the first preview across Set Sail and then checks the boat, docking and reopening the fleet.
- [Shore and fleet draft](https://6b28bc624735e7f7c146e212--corsair-catch-demo.netlify.app/) on `codex/shore-and-fleet` follows `dc38258`. The chart and crew drafts remain separate for review.
- Home Beach, West Cove and East Pier now resolve the visible prompt and the action from the same target and range. Prompts sit six screen pixels from the art in the 1280×720 game view. The label can move underneath to avoid clipping or hiding the captain. The mobile HUD separates Log from Volume.
- The fleet has five pages of four ships. Page controls change the preview, Back cancels, and only Set Sail equips an unlocked ship. On keyboard use A/D or left/right to select, W/S or up/down to page, Space to confirm and Escape to go back.
- Run `npx playwright test e2e/shore.spec.ts --workers=1` and `npm test`. The new-game path walks to the chest and resumes after choosing a starter. Side interactions and an alternate equipped ship use Continue fixtures. Use `VOYAGE_URL` for a hosted draft and `SHOTS` for captures.

## Crew expeditions

- `codex/crew-expeditions` follows `c374e50`. [Crew draft](https://6b28b9bd75a0ace4dd1fe55a--corsair-catch-demo.netlify.app/) is separate from the map draft. Keep production unchanged.
- Open LOG or L on a shore or pier. Field log records bites and catches across eight habitats. Two tide visitors alternate per habitat. Rig a lure, wait for the tide, and watch for an optional gold survey window on island casts. Glints appear in the log, crew and battles.
- Crew lets you make a lead and choose a role. Three successful damaging moves teach Breaker Cut. A displaced fourth move can be exchanged. A two-point bond shields the first hit. The battle menu previews type multipliers.
- Win at Coral Atoll or Skull Island with a bonded companion to reveal Lantern Shoal. Check Charts in the log. The Dread Corsair and Storm Crest remain separate.
- Run `npx playwright test e2e/expedition.spec.ts --workers=1` for fresh keyboard and touch trips, plus a saved two-member crew that swaps mid-fight on Skull Island. The survey, damage, accuracy and enemy choices use ordinary rolls. `tests/expedition.test.ts` covers migration, all habitats and the numeric effects and thresholds.

## Chart repairs for review

- `codex/chart-repairs` from `63ee7b5`. Keep this checkpoint separate from the subsequent crew work. No default branch or production change.
- [Draft](https://6b28b84f58f9415066e20ce0--corsair-catch-demo.netlify.app/) and [inventory and reproduction instructions](../CHARTS.md).
- Chart changes cover both shore exits, fishing surfaces, shared hull and foot checks, fallback maps and resumable ports. The chest is optional. Leaving or casting without picking a fish provisions Tidecrawler and a rod.
- The new `e2e/charts.spec.ts` includes a fresh five-port keyboard voyage and separate seeded migration and coast checks. Continue upgrades the existing slot in place. The follow-up draft aligns course taps with the scrolled camera and adds a touch regression. Physical handset testing remains open.

## Mobile review branch

- `codex/mobile-storm-reef` starts at `9dd3ec83`. Keep production on `master` pending independent preview review.
- First draft covers touch ownership, portrait pause, staged loading, and a playable round trip through fishing, battle and Continue. Run `npm run smoke` and `npx playwright test e2e/voyage.spec.ts --workers=1` headlessly.
- Second draft adds Storm Reef at the eastern tip of the northern island (770, 600). The HUD gives offsets to the destination. Land a local catch on the pier and head right for the Dread Corsair. Five catches fill a starter crew. The victory crest appears on the ship and beside SHIP after Continue. The safe return point is Home Beach.
- The latest revision keeps the home label clear of the ship, marks the intended berth and shows the course and coordinates. It resets Phaser touch pointers on blur, pause, hiding and portrait rotation, including releases that occur while input is disabled.
- The draft for independent review is [Storm Reef](https://6b28966e952f34e5addde56c--corsair-catch-demo.netlify.app/). Saves are scoped to each preview origin.
- Check both keyboard and touch. The Playwright voyage suite exercises the actual title screen, including a loss fixture and an older save. The wild net check controls its random roll. The full Storm Reef fight uses ordinary gameplay rolls.
- Run `npm test`, `npx tsc --noEmit`, `npm run smoke` and `npx playwright test e2e/voyage.spec.ts --workers=1`. To measure a compiled preview, run `node scripts/measure-entry.mjs <url> 3`.
- Follow-up review should include a physical phone, suspend and resume, and a portrait rotation with an active joystick. Other non-home docks still use the original fallback. The reef opponent is stationed on the pier.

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
