# WATCH visual review checkpoint · 2026-12-03

Integration checkpoint. [M4 #1060](https://github.com/Zero-State-LLC/Noema/pull/1060) merged at ce8ba98. The original stacked #1064 closed without merging. Its changes were transferred to current main, preserving the M1 changes. A regression test covers late history responses after resuming the same world. The acceptance contract is [Specs #503](https://github.com/Zero-State-LLC/Noema-Specs/pull/503), compatible with governance #502. No release or production action.

## Reproduce

From workers/noema run npm ci, npm run build:watch-stage, npx tsc --noEmit, npx vitest run, then node test/watch-follow-preview.mjs --check. Run the same preview without --check for Chromium. Use the synthetic local page, visit the overview, select Generator Hall and Relay Quarter, compare two public records, scrub Home and return. Switch the fixture through quiet, normal, incident, fail and normal. Confirm that a failed refresh removes the old SVG, occupancy, chooser and room, then recovers. Repeat in TEXT and with reduced motion. Synthetic observations do not establish live population or performance.

## Baselines and scope

| Repository | Default head prefix | Integration evidence |
| --- | --- | --- |
| Noema | fec14e0 | M4 5f0c3e517ef07c4f61c55cf1647c3ea47c707993. v0.1.0-rc1 resolves to e843a971 |
| Noema-Specs | 7ab17a7 | #502 1d48943. v0.1.0-rc1 resolves to 9e5c511c |
| noema-client | 5441fb5 | Controller only |
| Noema-Orin | 39dad7b | #370 merged. No fleet activation |

Production source 9aa3f7e is the December 2 receipt only. Live version and Project 18 fields remain unverified. M1 #1059, M2 #1062, M5 #1061 and M6 #1063 are separate workstreams. M1 merged before M4. Reconcile the other workstreams before release.

## Work and evidence

| Work | Candidate and next gate |
| --- | --- |
| V0–2 | Baseline identified. WI-1 through WI-7 proposed. Review both drafts together. |
| V3–5 | Original procedural terrain, batched industrial details, ten roof profiles, camera and cleanup. No external assets or paid rendering. Two synthetic locations viewed. Review all remaining districts and improve ground depth. |
| V6–8 | Time-bound public deed illustration, filtered replay, explicit cause links, bounded comparison and cross-world cursor checks. Validate populated diplomacy, sustained agent motion and separate STUDY authorization. |
| V9–10 | Chromium software rendering. Eight layout widths from 320 to 3840 without document overflow on the fallback path. Measure real GPU, physical mobile and assistive technology before sign-off. |
| V11–12 | Independent pre-repair scores 64 and 70. Both fail 90 overall and 80 percent in each category. Recheck after repairs. Keep release open. |

Rubric order is environment, composition, lighting, motion, interaction, inspection, originality, responsive access. Review A scored 12/10/9/5/11/6/7/4. Review B scored 14/11/10/6/11/6/8/4. Deductions include flat light, repeated headline, sparse terrain, simple figures, old actions appearing current, stale fallback labels, sparse public evidence and missing physical checks. The repair pass retires stale markers on read failure, labels brief reenactments, removes old actions and resolves exit names. A new independent score is required.

The local team split environment, rooms, timeline, spec, baseline reconciliation and two reviews. The integration owner controls the generated hashes. No public world commands or new research requests are needed. Record final CI, captures and performance separately on the exact reviewed tree.

## Environment pass · base a9b54852

The next pass replaces radial scratches with deterministic, co-registered mineral, relief and roughness layers. Ground contact samples the triangulated terrain. One instanced talus assembly excludes public sites and route approaches. Six automaton frames share the overview silhouette grammar. Room interiors add weathering, layered supports and faceted ridgelines. All art is procedural. No asset service, private fields, fleet activation or production writes were involved.

Chromium software rendering covered desktop and phone overview, ten isolated synthetic room designs, and integrated Generator Hall and Relay Quarter. The independent review of the intermediate build rated the four art categories 16/20, 11/15, 12/15 and 8/10. Combined with prior functional evidence this gives a provisional 76/100. The final pass adjusted rock contact and removed a false central shade in rooms without a plinth. The art review does not qualify hardware performance, populated institutions, screen readers or motion in the final build.

Final gzip sizes in bytes are 32,046 for the overview, 28,376 for the room, 10,389 for inspection and 149,668 for the vendor module. Repeat builds matched. Remaining art work includes differentiated floor plans, consistent room and overview residents, and mobile figure readability. Keep the release gate open.
