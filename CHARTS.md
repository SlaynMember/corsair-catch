# Chart repair notes

This branch starts at `63ee7b5`. Run `npm test`, `npx tsc --noEmit`, `npm run smoke` and `npx playwright test e2e/charts.spec.ts e2e/voyage.spec.ts --workers=1`. Set `VOYAGE_URL` to exercise a hosted draft. `SHOTS` writes optional game captures.

## Reproduction and scope

| Severity | Starting build | Repair and regression |
| --- | --- | --- |
| Blocker | Continue an old save at (1195, 460), walk east. Beach 2 started at (105, 430) inside its return area. Holding right stopped at x=137. The walk bounds excluded the far end of the pier. | Arrive at (245, 384), walk to x≈1200, cast, reload on the pier and walk west to Home. |
| Blocker | Walk west from (63, 460) on Home, then east in the cove. Player stopped at x=1218 before the exit at 1230. | Arrive at (1160, 535). Walk east through the right edge and arrive at (62, 460). |
| High | The cove used a rectangular envelope around disconnected banks. The west and south fishing strips overlapped cliffs, water or blocking geometry. The post-duel action guard also blocked future casts. | Test the footprint against the union of walkable surfaces. Flood every bank and exit in unit tests. Walk to the south strip in the browser. The completed-duel branch was identified by inspection. |
| High | At sea, sailing north to roughly (400, 3026) and reloading returned to the home chest. Three named docks routed to Home and discarded the arrival name. The old reef checkpoint also wrote a home coordinate. | Save the scene, position, port and course beside legacy Home fields. Sail to every marker in one keyboard run. Continue on the water and at a pier. Non-home landings share a pier layout and use the local fishing pool. Only the Reef awards the crest. |
| High | A save at (-800, 9841) could enter the cove before the player moved. Landing inside a prop or exit was unchecked. | Reject impossible spawns independently of the party, inventory and achievements. Check a legacy save and a point inside an island in the browser. |
| High | The fallback data had unreachable exits and missing banks. The native 1376×768 objects were used directly against a 1280×720 scene. | Normalize the TMX source image to the viewport. Browser tests compare each parsed chart with its backup, then repeat the trip with empty map responses. |
| Medium | Several scenery and interaction coordinates were off the displayed coast. One outer shore required Escape to close crew or bag panels. | Reposition crates, markers, patrols and entry lanes. Use one foot point for interactions and an explicit close target. |

The keyboard coast tests use a legacy position to approach the first exit. The five-port course starts at New Game and uses the free Tidecrawler provision. Docking still requires an action close to a pier. Course selection is Q or a tap on the heading. Escape or BACK at sea returns Home. Camera and world edge tests cover the southwest corner. Automated tests do not establish physical handset behaviour.

Map edits belong in `public/maps/beach*bounds.tmx` in the original image coordinates. Keep `src/data/coast-backup.json` in 1280×720 coordinates. The parity test catches any drift. The default save key is unchanged. Continue restores travel, never an unfinished battle or casting overlay.
