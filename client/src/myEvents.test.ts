// myEvents.test.ts — the Add-my-own model pins (cab fix,
// 2026-12-02, as corrected by x): three top-level choices, a
// doctor visit ONLY as a reason inside Home time, home time on
// the request flow, everything else straight on, and the
// driver's home-time status in plain words.

import { describe, expect, test } from "bun:test";
import {
  ADD_MY_OWN_CATEGORIES,
  HOME_TIME_REASONS,
  addMyOwnFlow,
  addMyOwnNote,
  homeTimeStatusWords,
} from "./myEvents";

describe("the form's top-level choices", () => {
  test("exactly Home time / Payday / Other — no doctor-visit category", () => {
    expect(ADD_MY_OWN_CATEGORIES.map((c) => c.label)).toEqual(["Home time", "Payday", "Other"]);
    expect(ADD_MY_OWN_CATEGORIES.map((c) => c.id)).toEqual(["home_time", "payday", "other"]);
  });

  test("a doctor visit appears ONLY as a reason inside Home time", () => {
    expect(HOME_TIME_REASONS.map((r) => r.label)).toEqual(["Doctor visit", "Family", "Personal / rest", "Other reason"]);
    // Each reason is an existing time-off request type.
    expect(HOME_TIME_REASONS.map((r) => r.id)).toEqual(["medical", "family", "personal", "home_time"]);
  });
});

describe("which door each choice walks through", () => {
  test("home time is the only request flow; payday and other go straight on", () => {
    expect(addMyOwnFlow("home_time")).toBe("request");
    expect(addMyOwnFlow("payday")).toBe("straight_on");
    expect(addMyOwnFlow("other")).toBe("straight_on");
  });

  test("the note says what happens before the driver sends", () => {
    expect(addMyOwnNote("home_time", true)).toContain("goes to the desk as a request");
    expect(addMyOwnNote("home_time", true)).toContain("dashed");
    expect(addMyOwnNote("home_time", false)).toContain("your own boss");
    expect(addMyOwnNote("payday", true)).toContain("no approval");
    expect(addMyOwnNote("other", false)).toContain("no approval");
  });
});

describe("home-time status in plain words", () => {
  test("x's three words, plus cancelled", () => {
    expect(homeTimeStatusWords("pending")).toBe("Waiting for approval");
    expect(homeTimeStatusWords("approved")).toBe("Approved");
    expect(homeTimeStatusWords("denied")).toBe("Declined");
    expect(homeTimeStatusWords("cancelled")).toBe("Cancelled");
  });
});
