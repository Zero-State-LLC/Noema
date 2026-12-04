<!-- SPDX-License-Identifier: LicenseRef-Zero-State-Proprietary-1.0 -->
# WATCH model inventory

Run from the Noema repository root after installing the Worker's locked dependencies. Node 24 was used for verification. The script uses the checkout's esbuild, Three.js, Meshopt decoder and sharp installation. Run it only against trusted checkout code. It executes the local model URL contract and the local public room graph. It needs no credentials or network connection.

## Verify the published-file set

```sh
node workers/noema/scripts/watch-asset-audit.mjs --root . --out /tmp/watch-check
node workers/noema/scripts/watch-asset-audit-negative.mjs .
```

Check mode exits nonzero on a model error or a stale receipt. The optional negative check mutates temporary copies of five assets and requires each defect to be rejected. It does not edit the checkout.

The output directory contains a compact `audit-summary.json` and a detailed `watch-production-manifest.json`. Keep these review artifacts outside the static web root. The production manifest includes source fingerprints when available.

The checker decodes embedded GLBs, Meshopt buffers, WebP and PNG images. It verifies finite transforms, primitive indices, animation samples, rig and socket compatibility across resident tiers, and current public exit directions and targets. It treats two north exits at Frontier Gate as distinct routes. Errors suppress replacement manifest creation. Use an empty directory for each staging run to keep earlier output separate.

## Stage replacement receipts after an intentional export

```sh
staged=$(mktemp -d)
node workers/noema/scripts/watch-asset-audit.mjs --root . --out "$staged" --stage
diff -ru workers/noema/public/assets/world/manifest.json "$staged/assets/world/manifest.json"
```

Inspect the reported changes first. Compare the source exports, validate changed clips and anchors, and update the appropriate cache key in `src/watch-asset-manifest.json`. Rebuild the stage and check the actual runtime. Then copy only reviewed receipts from the staged `assets/` tree into `workers/noema/public/assets/` and repeat check mode. The auditor never modifies a model or approves a visual change. Review the district and resident allowlists separately before adding new IDs.

## Reconcile editable sources

Add the following options to either command that invokes the main checker when the production source packs are available.

```sh
--sources /path/to/art-root --require-sources \
  --pack /path/to/foundry --pack /path/to/interiors --pack /path/to/overviews
```

The source root contains the legacy `WorldKit`, `Hall10`, `MotionKit`, `Production/props`, `Production/source`, `Production/receipt.json`, `Production/Provenance.md`, `generated_images`, and resident rig inputs referenced by the per-resident manifests. Each extra environment pack supplies `build.py`, `source/<name>.blend`, and `optimized/<name>.glb` or `runtime/<name>.glb`. Matching requires a byte-identical runtime export and the adjacent source and generator. The report hashes those files separately. It does not claim the source has been independently rebuilt. Record matching packs and their checksums with the release evidence. Keep third-party rights and attribution review separate from file validation.

## Interpret the report

- The asset-set hash covers sorted public paths and their full GLB hashes. Pair it with the tested Git revision for review. Material and animation IDs inherit the parent model's provenance and acceptance state.
- A contract-bound URL is a candidate for rendering. Fetch traces and captured frames establish actual use. Library exports may feed authoring workflows without being fetched. The clip-use list is a static hint and should be reviewed after changes to the runtime action dispatcher.
- Rest bounds include the model's node hierarchy. Apply scene transforms and animation envelopes before testing collisions. District overview and interior files represent distinct views. Only resident tiers are classified as interchangeable detail levels.
- GPU estimates count decoded vertex/index arrays and full RGBA8 mip chains per embedded image. Totals across all tiers and districts are inventory totals. They exclude driver allocations, shader resources and frame buffers. Measure concurrent residency, physical-device performance, camera visibility and material quality separately.
- Source matching is optional for public checkout checks. A zero source count without source flags means the source packs were not inspected.
