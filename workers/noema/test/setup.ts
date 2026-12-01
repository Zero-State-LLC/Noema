import { beforeEach } from "vitest";
import { adminLoginThrottle } from "../src/admin-auth";
import { playLoginThrottle } from "../src/play-auth";
import { adminSessionThrottle, commandThrottle, deviceThrottle } from "../src/rate-limit";
import { resetWorldHeadReadCircuitForTests } from "../src/settle";

beforeEach(() => {
  commandThrottle.reset();
  deviceThrottle.reset();
  adminSessionThrottle.reset();
  adminLoginThrottle.reset();
  playLoginThrottle.reset();
  // Head-read circuits are module-global per world id; a failed read in one test
  // (often under a frozen Date.now) must not fail-fast reads in the next.
  resetWorldHeadReadCircuitForTests();
});
