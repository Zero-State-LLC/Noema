# WATCH civilization browser qualification

**Status:** Draft source qualification, 2026-11-30. OBSERVED local browser evidence, not a production rollout or accessibility certification.

## Interface and environment

The actual candidate `watchHtml`, compiled follow logic and existing 3D bundles were served by `workers/noema/test/watch-follow-preview.mjs` on loopback. Every page carried the visible **SYNTHETIC LOCAL WATCH FIXTURE. Not a live world.** marker and `world.synthetic-watch-preview`. No production world commands, credentials or backend proxy were used. The preview's unimplemented shell health endpoint can show `offline`; that is not an observation of production health.

Browser: the installed Brave/Chromium desktop browser, through the existing browser tool. Desktop CSS viewport was 1201 by 687 with device-pixel ratio 2. Responsive checks used same-origin iframes loading the actual page at CSS widths 320, 375, 414 and 768. These are rendered-browser layout checks, not physical mobile, touch or assistive-technology qualification.

## OBSERVED checks

- Desktop 3D rendered the bounded synthetic topology and two public inhabitants. Native roster controls were present, with `aria-pressed`, public names and public offices only. Clicking Rivet followed the visible Generator Hall location, selected followed history and updated the pressed state.
- Duplicate labels, removal and hidden-location fixtures each cleared the followed location and history instead of resurrecting a last-known location. The page stated that the inhabitant was absent or not unambiguously public.
- Stale evidence and HTTP 503 cleared current follow evidence and exposed unavailable/stale wording. A repeated public head is described as unchanged, not proof of health or quiescence.
- A hostile public-label fixture displayed `<img src=x onerror=alert(1)>` and escaped script text literally. No `img` or `script` nodes appeared in the history output.
- At all four narrow iframe widths, document scroll width equaled the CSS viewport width. The two public roster targets remained at least 46.75 CSS pixels high. Existing TEXT disclosure remained available.
- The explicit test-only flags `preview_no_webgl=1&preview_reduce_motion=1` ran before the actual product scripts at the real public preview URL. Browser `matchMedia` reported reduced motion and WebGL contexts were unavailable. The actual page showed the 3D-unavailable explanation and populated the text map from `/v1/watch/live`, including public sites, routes, deeds and native follow controls. At width 375 it had no horizontal overflow. No product IO, location or UI implementation was replaced by the test fixture.
- Follow selection did not add a Controller or private telemetry endpoint. Only the existing public live/map read paths and explicit test-fixture controls were used.

Browser receipts were captured between 15:41Z and 15:52Z on 2026-11-30. In-session screenshots show the actual desktop 3D view and narrow rendered page. They are local review artifacts, not a hosted deployment identity. Source qualification is bound to the eventual candidate commit in the consolidated delivery packet.

## Independently aging retained evidence (2026-11-30 16:19Z to 16:25Z)

Independent review finding4742002824 was repaired tests-first in `9f1f2b912f6f55a8209e94865fa29e01729d2afd`. The actual Brave candidate page used the same synthetic loopback preview with WebGL unavailable and reduced motion. Polling was paused using its native control. At16:20:05.557Z the page displayed `refreshed 10s ago`; at16:21:10.554Z it displayed `refreshed 75s ago`, still paused and with only the initial public live request in resource entries. No clock or product code was replaced in this browser check.

After an explicit synthetic fixture advance and one resumed read, polling was paused again. At16:25:20.334Z both arrival and progress labels read `0s ago`. At16:25:50.237Z both read `29s ago`, still paused, with the public live request count unchanged at two. This proves the actual retained-label repaint path, not transport-latency or production-world health. Pending transport and focus/privacy retention are covered separately by actual embedded-script DOM tests. Fresh independent review of this exact repair reported no major issues in receipt7284602872.

## Limitations and remaining gates

The browser driver's synthetic Enter action did not reliably perform a native button default action. No keyboard-only acceptance or screen-reader qualification is claimed from that action, native element semantics or DOM tests. Outstanding WATCH acceptance issues #783 and #784 remain independent gates. Actual assistive-technology testing, physical low-performance/mobile devices, sustained spectator load, production freshness and live consequence attribution are NOT_COMPUTABLE from this local fixture campaign.

The WebGL-unavailable environment is deliberately forced by the test-only preview. It establishes the actual fallback path with public data, not hardware performance. No new public projection fields, private goals, relationship memory, prompts, predictions or operator controls are introduced by this UI slice.

## Room Activity reflow regression check

Use the local WATCH preview with WebGL enabled, a public room with eight named
residents, and enough public activity to scroll the drawer. Use the same tab
throughout. Run once with reduced motion and once with motion enabled.

1. At 375 × 812 CSS pixels, open Activity and follow a named resident from
   the roster. Keep Activity open.
2. Resize to 568 × 320, 667 × 375, 812 × 375, 844 × 390, 1024 × 640,
   768 × 1024, 320 × 720 and back to 375 × 812.
3. At each size, check that the Follow toggle remains pressed and that
   hitting the center of the followed nameplate with `document.elementFromPoint`
   resolves to that resident's button or a child. The drawer must not cover
   the room. Check that the recent activity list scrolls independently.
4. Sweep the viewport between portrait and landscape with the drawer open.
   In a ResizeObserver registered after room initialization, compare the
   label overlay's client width and height with the room frame's client
   dimensions. Record observed deliveries, since browsers may combine
   consecutive viewport changes. Verify both dimensions after settling.

This check covers browser layout and selection continuity. Physical rotation,
touch input and live moving-agent tracking require separate evidence.

### Exit clearance during Follow

Keep Activity open in Focus mode with eight public residents and one east
exit. Follow Mica in Outer Works and include 812 × 375 and 844 × 390 in
the sweep. Check the compact marker before moving the pointer over it.

- Compare the exit rectangle with visible resident nameplates. Exclude inert
  offscreen labels. No visible nameplate should intersect the exit.
- Check that the center hit resolves to the exit button. Its accessible name
  must include both the direction and the public destination.
- Hover the exit and compare its rectangle with the original. Its position
  and size must remain stable. The destination must fit inside the room frame.
- Click through to Frontier Gate and use Enter on the return exit. Confirm
  that the room title returns to Outer Works.
