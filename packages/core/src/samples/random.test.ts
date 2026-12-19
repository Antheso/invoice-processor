import { describe, expect, it } from "vitest";
import { createRandom } from "./random.ts";

describe("createRandom", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = createRandom(7);
    const b = createRandom(7);
    const draw = (r: typeof a) => [r.next(), r.int(1, 100), r.sample([1, 2, 3, 4, 5], 3)];
    expect(draw(a)).toEqual(draw(b));
  });

  it("keeps integers in range and samples without repeats", () => {
    const random = createRandom(1);
    for (let i = 0; i < 200; i++) {
      const n = random.int(3, 5);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
    const picked = random.sample(["a", "b", "c", "d"], 4);
    expect(new Set(picked).size).toBe(4);
  });
});
