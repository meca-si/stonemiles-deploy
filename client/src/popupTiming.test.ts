// Unit tests for the universal map-popup auto-close timing
// (popupTiming.ts). Run: bun test client/src/popupTiming.test.ts
import { describe, expect, test } from "bun:test";
import { MAP_POPUP_AUTO_CLOSE_MS, popupShouldAutoClose } from "./popupTiming";

const T0 = 1_800_000_000_000;

describe("popupShouldAutoClose", () => {
  test("the window is x's 10 seconds", () => {
    expect(MAP_POPUP_AUTO_CLOSE_MS).toBe(10_000);
  });

  test("not open (null / 0) → never due", () => {
    expect(popupShouldAutoClose({ sinceMs: null, nowMs: T0 })).toBe(false);
    expect(popupShouldAutoClose({ sinceMs: 0, nowMs: T0 })).toBe(false);
  });

  test("just opened → not due", () => {
    expect(popupShouldAutoClose({ sinceMs: T0, nowMs: T0 })).toBe(false);
    expect(popupShouldAutoClose({ sinceMs: T0, nowMs: T0 + MAP_POPUP_AUTO_CLOSE_MS - 1 })).toBe(false);
  });

  test("exactly at the window → due", () => {
    expect(popupShouldAutoClose({ sinceMs: T0, nowMs: T0 + MAP_POPUP_AUTO_CLOSE_MS })).toBe(true);
  });

  test("long past the window → due", () => {
    expect(popupShouldAutoClose({ sinceMs: T0, nowMs: T0 + MAP_POPUP_AUTO_CLOSE_MS * 5 })).toBe(true);
  });

  test("interaction restarts the window (a later sinceMs is what counts)", () => {
    const touchedAt = T0 + MAP_POPUP_AUTO_CLOSE_MS - 1_000;
    expect(popupShouldAutoClose({ sinceMs: touchedAt, nowMs: T0 + MAP_POPUP_AUTO_CLOSE_MS + 1_000 })).toBe(false);
    expect(popupShouldAutoClose({ sinceMs: touchedAt, nowMs: touchedAt + MAP_POPUP_AUTO_CLOSE_MS })).toBe(true);
  });

  test("clock skew (now before since) → not due", () => {
    expect(popupShouldAutoClose({ sinceMs: T0, nowMs: T0 - 60_000 })).toBe(false);
  });
});
