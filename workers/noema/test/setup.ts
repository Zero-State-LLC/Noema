import { beforeEach } from "vitest";
import { adminLoginThrottle } from "../src/admin-auth";
import { playLoginThrottle } from "../src/play-auth";
import {
  adminSessionThrottle,
  commandThrottle,
  deviceDecisionThrottle,
  deviceThrottle,
  deviceTokenThrottle,
} from "../src/rate-limit";
import { resetWorldHeadReadCircuitForTests } from "../src/settle";
import { donateClaimThrottle } from "../src/x402";

beforeEach(() => {
  commandThrottle.reset();
  deviceThrottle.reset();
  deviceTokenThrottle.reset();
  deviceDecisionThrottle.reset();
  adminSessionThrottle.reset();
  adminLoginThrottle.reset();
  playLoginThrottle.reset();
  // Head-read circuits are module-global per world id; a failed read in one test
  // (often under a frozen Date.now) must not fail-fast reads in the next.
  resetWorldHeadReadCircuitForTests();
  // The donation claim is a 24h single-use key; a settled payment in one test must
  // not read as a replay in the next.
  donateClaimThrottle.reset();
});
