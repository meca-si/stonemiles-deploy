// Unit tests for mid-route stop suggestion timing
// (stopSuggestions.ts). Run: bun test client/src/stopSuggestions.test.ts
import { describe, expect, test } from "bun:test";
import {
  BREAK_MIN_REMAINING_MI,
  BREAK_SUGGEST_LEAD_H,
  REST_MIN_REMAINING_MI,
  REST_SUGGEST_LEAD_H,
  SUGGESTION_RETRY_EVERY_MI,
  dueSuggestionKinds,
  suggestionRefreshKey,
} from "./stopSuggestions";
import type { HosInput } from "./stopPlanner";

const hos = (over: Partial<HosInput> = {}): HosInput => ({
  hasData: true,
  driveRemainH: 9,
  windowRemainH: 12,
  breakRemainH: 6,
  ...over,
});

describe("dueSuggestionKinds", () => {
  test("fresh clocks, long route → nothing due", () => {
    expect(dueSuggestionKinds({ hos: hos(), plannedKinds: [], remainingMi: 600 })).toEqual([]);
  });

  test("break clock inside the lead → break due", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ breakRemainH: BREAK_SUGGEST_LEAD_H }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual(["break"]);
  });

  test("break clock just outside the lead → not due", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ breakRemainH: BREAK_SUGGEST_LEAD_H + 0.1 }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual([]);
  });

  test("a planned break covers it (including a combined fuel+break stop)", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ breakRemainH: 0.5 }), plannedKinds: ["fuel", "break"], remainingMi: 600 }),
    ).toEqual([]);
  });

  test("rest due off the tighter of drive / window clocks", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ driveRemainH: REST_SUGGEST_LEAD_H, windowRemainH: 9 }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual(["rest"]);
    expect(
      dueSuggestionKinds({ hos: hos({ driveRemainH: 9, windowRemainH: 1 }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual(["rest"]);
  });

  test("a planned rest covers it", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ driveRemainH: 1 }), plannedKinds: ["rest"], remainingMi: 600 }),
    ).toEqual([]);
  });

  test("both clocks low → both due, break first", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ breakRemainH: 0.25, driveRemainH: 1 }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual(["break", "rest"]);
  });

  test("destination closer than the minimum → nothing due (arriving is the stop)", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ breakRemainH: 0.25 }), plannedKinds: [], remainingMi: BREAK_MIN_REMAINING_MI }),
    ).toEqual([]);
    expect(
      dueSuggestionKinds({ hos: hos({ driveRemainH: 0.5 }), plannedKinds: [], remainingMi: REST_MIN_REMAINING_MI }),
    ).toEqual([]);
  });

  test("no HOS data → nothing due, never a guessed clock", () => {
    expect(
      dueSuggestionKinds({ hos: hos({ hasData: false, breakRemainH: 0, driveRemainH: 0 }), plannedKinds: [], remainingMi: 600 }),
    ).toEqual([]);
  });
});

describe("suggestionRefreshKey", () => {
  test("nothing due → null", () => {
    expect(suggestionRefreshKey([], 300)).toBeNull();
  });

  test("same due set, same bucket → same key; next bucket → new key", () => {
    const a = suggestionRefreshKey(["break"], 100);
    const b = suggestionRefreshKey(["break"], 100 + SUGGESTION_RETRY_EVERY_MI - 1);
    const c = suggestionRefreshKey(["break"], 100 + SUGGESTION_RETRY_EVERY_MI);
    expect(a).toBe(b);
    expect(c).not.toBe(a);
  });

  test("a new kind coming due changes the key inside the same bucket", () => {
    expect(suggestionRefreshKey(["break", "rest"], 100)).not.toBe(suggestionRefreshKey(["break"], 100));
    expect(suggestionRefreshKey(["rest", "break"], 100)).toBe(suggestionRefreshKey(["break", "rest"], 100));
  });
});
