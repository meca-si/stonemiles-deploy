import { describe, expect, test } from "bun:test";
import {
  SPLASH_FADE_MS,
  SPLASH_MAX_MS,
  SPLASH_MIN_MS,
  splashShouldFade,
} from "./bootSignal";

describe("splash timing (x, 2026-12-21: 10–15 seconds)", () => {
  test("minimum hold 10s, fully gone by 15s, fade fits inside the max", () => {
    expect(SPLASH_MIN_MS).toBe(10_000);
    expect(SPLASH_MAX_MS).toBe(15_000);
    expect(SPLASH_MIN_MS + SPLASH_FADE_MS).toBeLessThanOrEqual(SPLASH_MAX_MS);
  });

  test("never fades before 10s, even when boot is ready instantly", () => {
    expect(splashShouldFade(0, true)).toBe(false);
    expect(splashShouldFade(9_999, true)).toBe(false);
    expect(splashShouldFade(10_000, true)).toBe(true);
  });

  test("waits for boot readiness past the minimum (max timer caps it)", () => {
    expect(splashShouldFade(12_000, false)).toBe(false);
    expect(splashShouldFade(12_000, true)).toBe(true);
  });
});
