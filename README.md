# Dao-cao-3d

CAD/DAO 3D app (installable PWA, offline) to design industrial parts and export them as STL
for a 3D printer (Elegoo Centauri Carbon 2). Targets: Android phone, tablet, Windows PC.
UI in French, code and comments in English.

Stack under evaluation: TypeScript, Three.js (display), OpenCascade B-rep kernel compiled to
WebAssembly through [Replicad](https://replicad.xyz), running in a web worker.

## Status

- **Step 0 — engine validation prototype**: done on a Linux server, **to be run on the Redmi Pad SE**
  (see `prototype/`). No decision on the engine is final until that test is done.
- Phase 1 plan: `docs/PLAN-PHASE-1.md` (waiting for approval).

## Run the prototype

```bash
cd prototype
npm install
npm run dev        # development server (http://localhost:5173, also reachable on the LAN)
npm run build      # static build in prototype/dist
npm run preview    # serve the build
```

Open it, wait for "Moteur prêt", move the fillet slider, then press **Lancer le test complet**
and **Copier le rapport**. The report (timings, device info, verdict) is what decides step 0.

## What the prototype exercises

2D sketch with 2D fillet → extrusion → boolean cut (holes, counterbore) → boolean union →
revolution → intersection → 3D fillet → chamfer → display meshing → watertight check →
binary STL export; plus a 36-hole plate (heavy case) and a live fillet slider (20 successive
rebuilds). Everything runs in a web worker; the UI thread only draws.

## Licences to keep in mind

`replicad-opencascadejs` (OpenCascade compiled to WASM) is LGPL-2.1. Fine for a personal tool;
to be re-checked before any distribution (e.g. as part of a paid training product).
