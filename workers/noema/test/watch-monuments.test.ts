import { expect, it } from "vitest";
import { displayWorks } from "../src/watch";

it("shows one counted memorial without losing operational stations or changing world evidence", () => {
  const memorial = { label: "memorial-economic", entity_type: "MONUMENT", condition_band: "ok" };
  const station = { label: "generator", entity_type: "INFRASTRUCTURE" };
  const input = [...Array(32).fill(memorial), station, station, { ...memorial, condition_band: "failed" }];
  const result = displayWorks(input);
  expect(result).toEqual([{ ...memorial, displayCount: 32 }, station, station, input[34]]);
  expect(input).toHaveLength(35);
  expect(memorial).not.toHaveProperty("displayCount");
  expect(displayWorks(result)).toEqual(result);
});
