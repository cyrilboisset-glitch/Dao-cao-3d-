# Phase 1 plan

## État d'avancement

Les étapes 1.1 à 1.9 sont **implémentées et testées** (74 tests unitaires, 100+ vérifications de bout en bout
dans Chromium : téléphone, tablette, PC, hors ligne). L'étape 1.10 (polish) est faite pour les raccourcis PC,
les messages d'erreur et le tactile ; **le passage de recette sur les trois appareils réels (Xiaomi 14T,
Redmi Pad SE, PC) et l'impression d'essai sur la Centauri Carbon 2 restent à faire** par l'utilisateur.
Écart au plan : « déplacer/pivoter » des formes se limite à la position et à l'axe X/Y/Z (pas de rotation libre).

## Plan initial

Rule: each step ends with something testable on the phone, the tablet and the PC, and a
short report. No step starts before the previous one is approved.

## Decisions taken up front (cost little now, very expensive later)

1. **The project is a list of operations, not a mesh.** Sketch, extrude, hole, fillet... are
   stored as data (parameters in mm); the shape is recomputed by replaying them. This gives
   undo/redo, autosave, export/import, and (phase 2) the editable operation tree and named
   variables, without rewriting anything.
2. **Sketch data model is constraint-ready**: entities + dimensions stored as values from day
   one; the constraint solver (phase 2) plugs in later.
3. **Printer and filament profiles exist from step 1.1** (Elegoo Centauri Carbon 2 profile,
   filament list with favourites). Clearances are *parameters per filament*, never constants.
   Phase 1 uses only the build volume; clearance values come in phase 2 and are starting
   points to be calibrated.
4. **Fail safe**: an operation that fails, or returns a non-watertight solid, is rejected with a
   plain message and the last valid shape is kept (the prototype showed OpenCascade can
   return a broken solid *without* raising an error).
5. **Memory discipline**: OpenCascade objects are freed explicitly; low-end tablet.
6. Units: mm everywhere. Z up.

## Steps

| # | Step | Testable result | Notes |
|---|------|-----------------|-------|
| 1.1 | App skeleton: Vite + TypeScript, installable PWA, offline cache of the WASM, three layouts (phone bottom bar, tablet side panels, PC), worker wiring, printer/filament profile data | Install on the Xiaomi and the Pad, launch in airplane mode | Precaching ~7 MB compressed WASM: check install time on mobile data |
| 1.2 | 3D viewer: touch navigation, preset views, ortho/perspective, lighter display while moving, picking of faces and edges | Select a face/edge on each device | Stable references to faces/edges across edits is the hardest open problem (see risks) |
| 1.3 | Document model + history: operation list, undo/redo, autosave (IndexedDB), project export/import (file), PNG capture | Close and reopen the app, nothing lost | Foundation for phase 2 |
| 1.4 | 3D primitives (box, cylinder, sphere, cone), move/rotate, booleans (union, subtract, intersect) | Build a bracket from primitives | Context menu appears on selection |
| 1.5 | 2D sketch: line, rectangle, circle, arc, polygon, ellipse, 2D fillet, grid and point snapping, editable dimensions with numeric keypad | Draw a dimensioned profile with finger and with stylus | No constraints yet (phase 2) |
| 1.6 | Extrude and revolve from a sketch, live preview with slider + numeric input | Sketch → solid | |
| 1.7 | Holes and drilling (simple, through/blind, counterbore, countersink) and 3D fillet/chamfer by tapping edges, radius slider with live preview | Tap an edge → Fillet → slider | Tangent-chain edge selection; refused-radius handling already prototyped |
| 1.8 | Measures (distance, angle, overall dimensions), watertight check shown to the user | Measure a part, see "étanche" | Check already prototyped (mesh edge pairing) |
| 1.9 | STL export (binary, mm, tolerance setting) with build-volume check (256³) | Print a test part | Real print on the Centauri Carbon 2 is the acceptance test |
| 1.10 | Polish: shortcuts on PC, stylus, error messages, performance pass on the Pad SE | Acceptance run on all 3 devices | |

## Risks

- **Engine speed on the Pad SE**: unknown until the step-0 report comes back. If too slow, the
  fallback is a lightweight mesh engine (faster, lighter, but no exact fillets/threads and no
  STEP export later): this would be a real trade-off to decide together.
- **Topological naming**: after editing an early operation, "the edge I filleted" may no longer
  have the same index. Needs a deliberate strategy in step 1.2/1.3 (e.g. selecting by geometric
  criteria rather than by index). Not solved by Replicad out of the box.
- **Download size / first load**: ~23 MB WASM (7.3 MB gzip). Fine once cached offline.
- **Licence**: see README.
