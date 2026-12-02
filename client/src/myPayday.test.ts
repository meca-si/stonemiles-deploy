// myPayday.test.ts — the My payday control's defaults and words
// (cab fix, 2026-12-02). The load-bearing promise: with nothing
// stated, the control opens at Friday + every week — x's payday —
// so the common case is one tap on Save.

import { describe, expect, test } from "bun:test";
import {
  DEFAULT_PAYDAY_WEEKDAY,
  mostRecentWeekdayIso,
  paydayChoiceDefaults,
  paydayWords,
} from "./myPayday";

describe("paydayChoiceDefaults", () => {
  test("nothing stated opens at Friday + every week (x's payday)", () => {
    expect(paydayChoiceDefaults(null)).toEqual({ kind: "weekly", weekday: 5 });
    expect(paydayChoiceDefaults(undefined)).toEqual({ kind: "weekly", weekday: 5 });
    expect(paydayChoiceDefaults({ payCycleKind: "none", payWeekday: null })).toEqual({ kind: "weekly", weekday: 5 });
    expect(DEFAULT_PAYDAY_WEEKDAY).toBe(5);
  });

  test("a stated cycle opens as stated", () => {
    expect(paydayChoiceDefaults({ payCycleKind: "weekly", payWeekday: 2 })).toEqual({ kind: "weekly", weekday: 2 });
    expect(paydayChoiceDefaults({ payCycleKind: "biweekly", payWeekday: 5 })).toEqual({ kind: "biweekly", weekday: 5 });
  });

  test("a stated cycle with a broken weekday falls back to Friday", () => {
    expect(paydayChoiceDefaults({ payCycleKind: "weekly", payWeekday: null })).toEqual({ kind: "weekly", weekday: 5 });
    expect(paydayChoiceDefaults({ payCycleKind: "weekly", payWeekday: 9 })).toEqual({ kind: "weekly", weekday: 5 });
  });
});

describe("mostRecentWeekdayIso", () => {
  test("today counts when today is the weekday", () => {
    // 2026-12-04 is a Friday.
    expect(mostRecentWeekdayIso(5, Date.UTC(2026, 11, 4, 15, 0))).toBe("2026-12-04");
  });
  test("walks back to the last Friday", () => {
    // 2026-12-02 is a Wednesday; the last Friday was Nov 27.
    expect(mostRecentWeekdayIso(5, Date.UTC(2026, 11, 2, 12, 0))).toBe("2026-11-27");
    // Sunday Dec 6 → Friday Dec 4.
    expect(mostRecentWeekdayIso(5, Date.UTC(2026, 11, 6, 1, 0))).toBe("2026-12-04");
  });
});

describe("paydayWords", () => {
  test("plain words for each cycle", () => {
    expect(paydayWords("weekly", 5)).toBe("every Friday");
    expect(paydayWords("biweekly", 5)).toBe("every other Friday");
    expect(paydayWords("weekly", 1)).toBe("every Monday");
    expect(paydayWords("none", 5)).toBe("no set payday");
  });
});
