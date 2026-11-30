# Home slices 36–39: bounded local qualification and admission packet

Date: 2026-11-30 UTC. Product source: `310b64084ccce97b446b1ae7a5f3b041541ee1b8`.
Branch: `test/home-qualification-20261130`. Scope: local only, issue #785 read with all six current comments, including November 27 hosted historical measurement. No canonical matrix states or issue dispositions change.

## Existing checks first

All **223 existing tests in 14 files passed**, before adding the browser harness:

- `s7-home-field-boundary` 1, `home-hero-legibility` 3, `brand-baseline` 15.
- `gc1-s7` 3, `gc2-s7` 3, `gc4-s7` 2, `gc5-s7` 2.
- `play-email-login` 27, `rfc0120-principal` 7, `rfc-0120-play-and-events` 8, `auth-security` 16.
- `watch-live` 114, `rfc0120-observation` 5, `web-presence-checklist` 17.

Commands: `cd workers/noema && npx vitest run test/s7* test/home* test/brand-baseline.test.ts`, then the eight admission/GC files above, then the final three projection/checklist files above. Existing expected provider-failure stderr occurred in the provider fallback test. No confirmed product defect was found, so no product edit or speculative TDD fix was made.

## Slice 36: public privacy boundary

The existing `watch-live.test.ts` MESSAGE_DELIVERED test supplies a private body and recipient in its source event and asserts both absent from the public projection. Existing hidden-room/entity coverage passed. The maintained excerpt test supplies public lines with private/research/command fields and confirms public-only selection. These are fixture-backed projection and excerpt checks, not universal privacy proof.

Actual anonymous local `GET /v1/watch/live` returned 200 and 2,090 decoded bytes from a new isolated local world. **There is no accepted private-message source witness in that HTTP world's state.** Its empty/quiet response cannot prove source-present/public-absent endpoint privacy. No agent was enrolled or commanded, no cohort ran, and no hosted privacy sweep was performed. Two browser field-injection cases additionally prove the actual rendered excerpt ignores selected nonpublic sibling fields, not that a compromised public line can be sanitized.

### Local source-witness followthrough

`test/home-public-source-witness.test.ts` adds two actual Worker-to-DO handler cases with ordinary and Unicode/markup-looking private text. Authenticated Agent commands create both Players and deliver MESSAGE. Retained message state and recipient LOOK independently witness the exact private source before and after fixture reconstruction. Anonymous, seal-free GET requests traverse all four live/map route aliases. Each requires public Arrival data while excluding message text, recipient ID, hidden-room sentinel and both credentials. Actual live responses feed the shipped `homeExcerptFromLive` helper, which must produce non-fallback public copy without either private text or recipient ID. No product source or privacy rule changed.

The two new cases plus maintained Home field-boundary and mounted HTTP tests pass **24 tests**, with tracked-declaration types passing. Platform storage and namespace transport are faked, application handlers are real, and unexpected outbound network is forbidden. Fixture reconstruction is not hosted eviction. This closes the previously unexercised local endpoint-to-Home source-witness path, not the separately required hosted privacy sweep, real provider review, browser rendering, AT or human comprehension gates. The earlier quiet-world browser receipt remains unchanged.

## Slice 37: real local browser fallback

`workers/noema/scripts/home-local-qualification.mjs` executed Chromium 159.0.8154.6 against local Wrangler on loopback port 8796, with local persistence and `DEFAULT_WORLD_ID=test.home.qualification.20261130`. No hosted Worker or external storage was created.

**12 browser cases passed:** 390px and 1280px, each with healthy quiet feed, browser connection-refused abort, HTTP 503, malformed JSON, a delayed feed exceeding the actual four-second AbortController timer, and injected private/research/command sibling fields. Each asserted busy-state settlement, no uncaught page exception, no non-GET browser request, and Continue-to-WATCH destination. All eight failure cases retained the Watch pointer and hid the live badge. Both injection cases displayed exactly the two selected public lines and the live badge. Healthy quiet cases intentionally retained the pointer.

Route abort is actual browser network failure injection, not a physical cable disconnect or proof of every network failure mode. Timeout is real elapsed time, not fake timers. Fonts were deliberately blocked to keep this a local-only campaign. Browser request-failure records include those expected blocks, plus the induced abort/timeouts. Raw details are in `browser-local.json`.

## Slice 38: actual local transfer and assets

Two additional fresh cache-disabled browser contexts measured actual local Home HTML and assets, one per viewport, with service workers blocked. The hero image returned HTTP 200. Both decoded HTML bodies measured **40,424 bytes** and recompressed to **11,448 bytes** with Node default gzip, below the pre-existing HTML-only **184,320-byte** limit. This recompression is not a claim about HTTP Content-Encoding. The hero's actual encoded response body was **217,847 bytes**. Local live feed encoded/decoded body sizes were **737/2,090 bytes**, and icon **196/224 bytes**. CDP completed-response accounting measured **232,273 bytes per navigation**, not TLS/NIC traffic. All individual transfer sizes and durations are retained in JSON.

These two samples are not a performance distribution, hosted transfer measurement, regression verdict, LCP/INP certification, or new total-page/latency budget. External font fetches were blocked and reported as failed, not counted as successful zero-byte fonts. No loaded-font claim is made. Local font fallback means this is not visual design acceptance. Modern-web-guidance performance guidance was consulted before harness work, with no product UI change applied.

## Slice 39: admission assessment, not admission authorization

Automated local RFC-0120 evidence supports the bounded implementation: human magic-link mint/verify produces a HumanPrincipal without `player_id` or action-submit scope, agent-required command admission rejects humans, and Home's email copy promises watching with Continue pointing to `/watch`. Legacy names (`playEmailGateMarkup`, `/v1/play/login/request`, session key prefix) are not evidence of human inhabit permission. Email transport is mocked in tests. **No actual email was sent, callback was redeemed, real provider was exercised, or independent human admission/privacy review performed.**

Prepared decision: retain #785's external admission/privacy gates. Root/owner must select an independent reviewer and explicitly authorize any resources or contact before execution. Review must trace real email request, provider data handling, callback/token claims, Watch/Connect destination and command refusal, while keeping human identity separate from Agent Player identity. This packet itself neither recruits a reviewer nor approves a cohort or spend.

Human first-read remains **0/3, NOT_COMPUTABLE**, using the unchanged `docs/785-human-first-read-template.md`: owner-supplied consenting unprimed readers, 60 seconds each, all identify agents and Watch, at least two identify a public change actually displayed. Actual assistive-technology executions: **0**. Human comprehension claims: **0**. No substitution of automated screenshots/assertions for either.

## Reproduce locally

With dependencies installed and an isolated Wrangler local process already listening:

```sh
SOURCE_COMMIT=$(git rev-parse HEAD) \
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
CHROMIUM_PATH=/absolute/path/to/chrome \
BASE=http://127.0.0.1:8796 \
node workers/noema/scripts/home-local-qualification.mjs
```

The harness refuses non-loopback BASE hosts. It issues anonymous GETs only and never submits the email form. The retained source pin names the product under test; the harness and report are additions on top of that pin. Raw observations from the final run are authoritative for sample timings. Initial harness development also executed the same 14 navigations, so the full local session performed **28 browser navigations and two extra Node endpoint GETs**, not just the retained final 14. No production requests, deployments, resource provisioning, push, or review-state transitions were performed. Temporary shared dependency symlink and isolated local service/state are removed after collection.
