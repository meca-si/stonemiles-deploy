// Planning-estimate diesel price — the per-gallon figure behind
// route option cards (fuel $ / net pay) and other planning math.
//
// Resolution order (the LoadBoard after-fuel pattern, x 2026-11-25,
// extended 2026-12-01 so the estimate UPDATES ITSELF instead of
// sitting on the hand-set profile value — the route card that
// figured fuel at the $3.89 profile default while the driver was
// paying $5.149 at the pump):
//
//   1. The driver's own LAST LOGGED PURCHASE price — their real
//      money, most recent first. An actual they entered, used as an
//      estimate input; logged purchases themselves are never
//      rewritten by this module.
//   2. The EIA WEEKLY NATIONAL AVERAGE — served by the server's EIA
//      snapshot (server/src/eiaDiesel.ts: keyless fetch of EIA's
//      official weekly pages, refreshed weekly with a last-good
//      fallback, labelled regional context everywhere it shows).
//      This is the auto-updating layer: no hand-set value to go
//      stale.
//   3. The profile's diesel-price SETTING — now only the fallback
//      for when neither real layer has reached the device (offline
//      first run, tier without the price-data read yet).
//
// Plausibility guards mirror the server EIA parser's band
// ($0.50–$15.00): an implausible value from any layer is skipped,
// never figured into an estimate. Pure and framework-free so the
// exact production resolution is unit-testable (fuelEstimate.test.ts).

export type EstimateDieselSource = "lastPurchase" | "eia" | "profile";

export type EstimateDieselPrice = {
  perGal: number;
  source: EstimateDieselSource;
};

function plausible(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0.5 && n <= 15;
}

export function resolveEstimateDieselPrice(input: {
  lastPurchasePerGal?: number | null;
  eiaNational?: number | null;
  profilePerGal?: number | null;
}): EstimateDieselPrice | null {
  if (plausible(input.lastPurchasePerGal)) {
    return { perGal: input.lastPurchasePerGal, source: "lastPurchase" };
  }
  if (plausible(input.eiaNational)) {
    return { perGal: input.eiaNational, source: "eia" };
  }
  if (plausible(input.profilePerGal)) {
    return { perGal: input.profilePerGal, source: "profile" };
  }
  return null;
}
