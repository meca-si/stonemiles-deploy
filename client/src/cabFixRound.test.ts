// cabFixRound.test.ts — source pins for the 2026-12-02 cab-test
// fix round (x drove the morning builds and sent back six fixes).
// These pin the WIRING in App.tsx / CalendarPanel.tsx the way
// driveScreen.test.ts pins its round: the behaviors themselves
// (bearing source, popup timing, payday projection) are pinned by
// their own suites; what's pinned here is that the buttons and
// landings x asked for are actually on the faces he uses.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
const cal = readFileSync(new URL("./CalendarPanel.tsx", import.meta.url), "utf8");

describe("fix 1 — map style is a right-side icon, the left pill is gone", () => {
  test("no left-edge Map style pill remains", () => {
    expect(app).not.toContain("🗺 Map style");
    expect(app).not.toContain("left-2 top-1/2 z-[600]");
  });
  test("both rails carry the style button and the picker opens beside the stack", () => {
    const styleButtons = app.match(/aria-label=\{`Map style — the map is showing/g) ?? [];
    expect(styleButtons.length).toBe(2);
    expect(app).toContain("right-[4.75rem] top-1/2 z-[610]");
  });
});

describe("fix 2 — full-screen map button on both stacks", () => {
  test("both rails toggle the map size setting, icon flips to collapse", () => {
    // Two rail buttons + the older bottom-edge size pill — all
    // three drive the one size setting, so they can never
    // disagree about whether the map is full.
    const toggles = app.match(/chooseMapSize\(mapSize === "full" \? "normal" : "full"\)/g) ?? [];
    expect(toggles.length).toBe(3);
    const railButtons = app.match(/Full screen — make the map fill the whole screen/g) ?? [];
    expect(railButtons.length).toBe(2);
    expect(app).toContain('mapSize === "full" ? "⤡" : "⛶"');
    expect(app).toContain("Exit full screen — back to the normal view");
  });
});

describe("fix 3 — compass on the driving rail, one shared writer", () => {
  test("toggleHeadingUp is the single writer and both rails call it", () => {
    expect(app).toContain("const toggleHeadingUp = () => {");
    const calls = app.match(/onClick=\{\(\) => \{ tapFx\(\); toggleHeadingUp\(\); \}\}/g) ?? [];
    expect(calls.length).toBe(2);
  });
  test("both rails cap their height so landscape can't clip the stack", () => {
    const rails = app.match(/max-h-\[calc\(100%-1rem\)\][^"]*overflow-y-auto/g) ?? [];
    expect(rails.length).toBeGreaterThanOrEqual(2);
  });
});

describe("fix 4 — calendar back on the dock, one landing", () => {
  test("the dock is six across with a calendar button", () => {
    expect(app).toContain("grid grid-cols-6");
    expect(app).toContain('{ key: "calendar" as const, label: tr("Calendar", "Calendario"), icon: "📅", active: tab === "calendar" }');
  });
  test("openFullCalendar lands on the calendar tab, and the panel renders exactly once", () => {
    expect(app).toContain('const openFullCalendar = () => { tapFx(); setTab("calendar"); };');
    const panels = app.match(/<CalendarPanel/g) ?? [];
    expect(panels.length).toBe(1);
    const anchors = app.match(/id="calendar-panel"/g) ?? [];
    expect(anchors.length).toBe(1);
  });
});

describe("fixes 5+6 — calendar panel wiring", () => {
  test("the My payday control rides the stated-cycle settings action", () => {
    expect(cal).toContain("Save my payday");
    expect(cal).toContain('payWeekday: kind === "none" ? null : weekday');
  });
  test("the owner settings form sends the weekday for BOTH stated cycles", () => {
    expect(cal).toContain('payWeekday: cycle === "none" ? null : Number(weekday)');
  });
  test("Add my own routes home time through the request machinery", () => {
    expect(cal).toContain("＋ Add my own");
    expect(cal).toContain("api.requestOffDuty({");
    expect(cal).toContain("homeTimeStatusWords(r.status)");
  });
});
