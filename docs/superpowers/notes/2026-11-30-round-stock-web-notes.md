# 2026-11-30 — round-stock thin-web notes

- `2026-11-14-minimum-remaining-material-design.md` listed all round-stock webs as unassessed.
  This change narrows that gap: thin webs between round-stock **bores** (axial × axial, axial ×
  transverse, transverse × transverse) and between a bore and a notch are now advisory
  `cut-web-review` findings. The unassessed line `'Minimum remaining material on round stock'`
  is removed from `manufacturingChecks`.
- Round-stock geometry moved to `src/scene/roundStockGeometry.ts` so the intersection pass and the
  web pass share one definition of finished extent, axial/transverse bores, radial segments and
  linear ranges. `drillingIntersections.ts` keeps only its verdicts; its existing 32 tests still
  pass unchanged.
- Distances are deliberately conservative lower bounds. Axial × transverse combines the axial
  separation (including the transverse radius) with the radial separation to the flat inner end
  (which the transverse radius does not extend past). Transverse × transverse uses the capsule
  bound from `segmentDistance` minus both radii. Bore × notch combines exact radial and axial
  ranges as a hypotenuse. An early advisory is preferred to a missed thin wall.
- Still unassessed: notch-to-notch thin webs and angled end cuts. Both stay covered by the existing
  `'Cut interactions involving bevelled edges or round-stock notches'` line; notch overlap geometry
  was not extended in this change.
- Square `end` cuts only move the finished datum; they never act as web obstacles, matching the
  intersection pass. Non-finite or non-positive geometry is skipped rather than guessed.
- Findings attach to the earlier cut and use the same `M<n>` operation references as board webs;
  round-stock cuts carry no component or joint provenance, so those fields stay null.
