// Unit tests for the planning-estimate diesel price resolution
// (client/src/fuelEstimate.ts) — the figure behind route card fuel $
// and net pay. Run: bun test client/src/fuelEstimate.test.ts

import { describe, expect, test } from "bun:test";
import { resolveEstimateDieselPrice } from "./fuelEstimate";

describe("resolveEstimateDieselPrice", () => {
  test("the driver's last logged purchase price wins over every other layer", () => {
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: 5.149, eiaNational: 6.02, profilePerGal: 3.89 }),
    ).toEqual({ perGal: 5.149, source: "lastPurchase" });
  });

  test("with no logged purchase, the EIA weekly average is used — the auto-updating layer", () => {
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: null, eiaNational: 6.02, profilePerGal: 3.89 }),
    ).toEqual({ perGal: 6.02, source: "eia" });
  });

  test("a stale hand-set profile value never shadows a fresh EIA week", () => {
    // The reported bug: profile still carried the $3.89 shipped
    // default while the market (and the driver) were at $5+.
    const est = resolveEstimateDieselPrice({ eiaNational: 5.95, profilePerGal: 3.89 });
    expect(est?.perGal).toBe(5.95);
    expect(est?.source).toBe("eia");
  });

  test("profile setting is the fallback when no real layer has landed", () => {
    expect(resolveEstimateDieselPrice({ profilePerGal: 3.89 })).toEqual({ perGal: 3.89, source: "profile" });
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: null, eiaNational: null, profilePerGal: 4.25 }),
    ).toEqual({ perGal: 4.25, source: "profile" });
  });

  test("implausible values are skipped layer by layer, never figured in", () => {
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: 0, eiaNational: Number.NaN, profilePerGal: 3.89 }),
    ).toEqual({ perGal: 3.89, source: "profile" });
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: 99, eiaNational: 6.02, profilePerGal: 3.89 }),
    ).toEqual({ perGal: 6.02, source: "eia" });
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: -1, eiaNational: 0.25, profilePerGal: 20 }),
    ).toBeNull();
  });

  test("nothing usable anywhere resolves to null — no invented price", () => {
    expect(resolveEstimateDieselPrice({})).toBeNull();
    expect(
      resolveEstimateDieselPrice({ lastPurchasePerGal: null, eiaNational: null, profilePerGal: null }),
    ).toBeNull();
    expect(resolveEstimateDieselPrice({ profilePerGal: 0 })).toBeNull();
  });

  test("band edges are accepted (the server EIA parser's $0.50–$15.00 band)", () => {
    expect(resolveEstimateDieselPrice({ eiaNational: 0.5 })?.perGal).toBe(0.5);
    expect(resolveEstimateDieselPrice({ eiaNational: 15 })?.perGal).toBe(15);
    expect(resolveEstimateDieselPrice({ eiaNational: 15.01, profilePerGal: 3.89 })?.source).toBe("profile");
  });
});
