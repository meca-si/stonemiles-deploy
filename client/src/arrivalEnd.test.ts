// Unit tests for the arrival auto-end countdown (arrivalEnd.ts).
// Run: bun test client/src/arrivalEnd.test.ts
import { describe, expect, test } from "bun:test";
import { ARRIVAL_AUTO_END_MS, arrivalAutoEndState } from "./arrivalEnd";

const T0 = 1_800_000_000_000;

describe("arrivalAutoEndState", () => {
  test("not arrived → not pending, never due", () => {
    expect(arrivalAutoEndState({ arrivedAtMs: null, nowMs: T0, cancelled: false })).toEqual({
      pending: false,
      due: false,
      secondsLeft: 0,
    });
  });

  test("fresh arrival → pending with the full countdown left", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0, cancelled: false });
    expect(s.pending).toBe(true);
    expect(s.due).toBe(false);
    expect(s.secondsLeft).toBe(Math.ceil(ARRIVAL_AUTO_END_MS / 1000));
  });

  test("mid-countdown → seconds left rounds up", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0 + 5_400, cancelled: false });
    expect(s.pending).toBe(true);
    expect(s.due).toBe(false);
    expect(s.secondsLeft).toBe(5); // 10s − 5.4s = 4.6s → 5
  });

  test("the countdown is x's universal 10-second popup window", () => {
    expect(ARRIVAL_AUTO_END_MS).toBe(10_000);
  });

  test("countdown elapsed → due", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0 + ARRIVAL_AUTO_END_MS, cancelled: false });
    expect(s.pending).toBe(true);
    expect(s.due).toBe(true);
    expect(s.secondsLeft).toBe(0);
  });

  test("long past the countdown → still due, never negative", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0 + ARRIVAL_AUTO_END_MS * 10, cancelled: false });
    expect(s.due).toBe(true);
    expect(s.secondsLeft).toBe(0);
  });

  test("driver cancelled (Keep route) → not pending even past the deadline", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0 + ARRIVAL_AUTO_END_MS * 10, cancelled: true });
    expect(s).toEqual({ pending: false, due: false, secondsLeft: 0 });
  });

  test("clock skew (now before arrival) → fresh countdown, not instantly due", () => {
    const s = arrivalAutoEndState({ arrivedAtMs: T0, nowMs: T0 - 60_000, cancelled: false });
    expect(s.pending).toBe(true);
    expect(s.due).toBe(false);
    expect(s.secondsLeft).toBe(Math.ceil(ARRIVAL_AUTO_END_MS / 1000));
  });
});
