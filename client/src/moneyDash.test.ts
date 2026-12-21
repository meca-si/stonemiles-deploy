import { describe, expect, test } from "bun:test";
import { dashMilesPace, dashSharePct, dashWeeksLabel } from "./moneyDash";

describe("dashMilesPace", () => {
  test("pace from sealed miles over recorded weeks", () => {
    expect(dashMilesPace(854, 3)).toEqual({ perWeek: 285, perMonth: 1234, perYear: 14803 });
  });
  test("no base, no pace — never invented", () => {
    expect(dashMilesPace(0, 3)).toEqual({ perWeek: null, perMonth: null, perYear: null });
    expect(dashMilesPace(900, 0)).toEqual({ perWeek: null, perMonth: null, perYear: null });
  });
});

describe("dashSharePct / dashWeeksLabel", () => {
  test("shares clamp and null on no whole", () => {
    expect(dashSharePct(7122.5, 12950)).toBe(55);
    expect(dashSharePct(5, 0)).toBeNull();
    expect(dashSharePct(200, 100)).toBe(100);
  });
  test("weeks label", () => {
    expect(dashWeeksLabel(1)).toBe("1 week");
    expect(dashWeeksLabel(3)).toBe("3 weeks");
    expect(dashWeeksLabel(0)).toBe("0 weeks");
  });
});
