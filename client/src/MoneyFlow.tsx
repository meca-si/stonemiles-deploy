// MoneyFlow.tsx — the Money & Flow batch (owner green light
// 2026-11-06): document expiry wallet, "Who owes me" board, true
// rate per load, TONU + layover claim logger, maintenance countdown,
// and the breakdown downtime + cost log. The IFTA estimator half of
// the batch lives in NextLevel's IftaPanel (extended in the same
// pass: Q4 2026 published rates, "rate not loaded", planning label).
//
// Every number here comes from the driver's own records through
// server actions; the math lives in moneyMath.ts (unit-tested) and,
// for invoicing + P&L (TMS queue item 3), server/src/invoicing.ts.
// Records and documents only — nothing here moves money, dispatches
// help, or files a tax return; an invoice is a document the driver
// sends, and marking one paid only records the payment. Working
// driver tools on every plan, following the Trailer Package pattern;
// the document vault's own Gold gate on saving a document is
// unchanged (its message surfaces here when it applies).

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { api } from "./api";
import { MyDqfCard } from "./DqfPanel";
import { MyHomeTimeCard } from "./HomeTimePanel";
import { MySafetyCard } from "./SafetyEquipmentPanel";
import { InvoiceFactoringPanel, ReceivablesPanel } from "./FactoringPanel";
import { AccountingPanel } from "./AccountingPanel";
import { t as tt, type Lang } from "./i18n";
import { Section, XBar, downloadTextFile, money } from "./NextLevel";
import { dashMilesPace, dashSharePct, dashWeeksLabel } from "./moneyDash";
import {
  AGING_LABEL,
  CLAIM_KINDS,
  DOC_TIER_LABEL,
  MAINTENANCE_ITEMS,
  MAINTENANCE_LOG_CATEGORIES,
  WALLET_DOC_KINDS,
  avgLoggedFuelPrice,
  breakdownTotals,
  buildOwedBoard,
  claimKindLabel,
  currentOdometerFrom,
  docAlertTier,
  fuelBasisFor,
  maintenanceLogCategoryLabel,
  maintenanceLogTotal,
  maintenanceStatusFor,
  owedTotals,
  pieSlices,
  trueRateFor,
  truckSummaryLine,
  type ClaimKind,
  type MaintenanceItemKey,
  type MaintenanceLogCategory,
} from "./moneyMath";

type Banner = (s: string | null) => void;

const inputCls = "w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-[var(--text)]";
const labelCls = "block text-xs font-bold uppercase tracking-wide text-[var(--dim)] mb-1";
const smallBtn = "btn-press rounded-xl bg-[var(--surface2)] border border-[var(--border)] px-3 py-2 text-sm font-bold";

function laneOf(l: { pickupCity: string | null; pickupState: string | null; deliveryCity: string | null; deliveryState: string | null }): string {
  const a = [l.pickupCity, l.pickupState].filter(Boolean).join(", ");
  const b = [l.deliveryCity, l.deliveryState].filter(Boolean).join(", ");
  return a || b ? `${a || "?"} → ${b || "?"}` : "Lane not on file";
}

// ---------- 1) Document expiry wallet -----------------------------------------

export function ExpiryWalletPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["personal-docs"], queryFn: () => api.listPersonalDocs({}) });
  const docs = list.data?.docs ?? [];
  const [kind, setKind] = useState<string>("medical");
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);

  // For each wallet kind, the entry that matters is the one expiring
  // soonest (a renewed card filed beside the old one shouldn't hide
  // the old one's expiry — soonest wins, which is also the safest).
  const byKind = useMemo(() => {
    const map = new Map<string, (typeof docs)[number]>();
    for (const k of WALLET_DOC_KINDS) {
      const ofKind = docs.filter((d) => d.kind === k.key);
      if (ofKind.length === 0) continue;
      const withDate = ofKind.filter((d) => d.daysLeft != null).sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
      map.set(k.key, (withDate[0] ?? ofKind[0])!);
    }
    return map;
  }, [docs]);

  const alerts = docs.filter((d) => {
    // CDL + medical nag through the credential alerts below (60-day
    // window, per-threshold dismissal, TWIC alongside) — this banner
    // list keeps the wallet's other kinds on their 30 / 14 / 7 tiers.
    if (d.kind === "cdl" || d.kind === "medical") return false;
    const t = docAlertTier(d.daysLeft);
    return t === "expired" || t === "due7" || t === "due14" || t === "due30";
  });

  // Credential expiry alerts (TMS queue item 1): the server's
  // credentialAlerts rules over the dates already on file — this
  // panel is the credentials' own screen, and the Driver-tab strip
  // nags from the same query.
  const credQ = useQuery({ queryKey: ["credential-alerts"], queryFn: () => api.getCredentialAlerts({}) });
  const dismissCred = (key: string, threshold: number) => {
    void api
      .dismissCredentialAlert({ credentialKey: key as "cdl" | "medical" | "twic", threshold })
      .then((r) => {
        if (r.error) {
          setBanner(r.error);
          return;
        }
        setBanner("Alert dismissed for this round — the next mark will remind you again, and a renewed card restarts the watch.");
        void queryClient.invalidateQueries({ queryKey: ["credential-alerts"] });
      })
      .catch(() => setBanner("Couldn't dismiss that alert — try again."));
  };

  const tierCls = (tier: string) =>
    tier === "expired"
      ? "bg-red-900/50 text-red-200"
      : tier === "due7"
        ? "bg-red-900/30 text-red-200"
        : tier === "due14"
          ? "bg-amber-900/40 text-amber-200"
          : tier === "due30"
            ? "bg-amber-900/25 text-amber-100"
            : "bg-[var(--surface2)] text-[var(--dim)]";

  return (
    <Section title={tt(lang, "money.expiryWallet")} ariaLabel="Document expiry wallet">
      <p className="text-sm text-[var(--dim)]">
        The five dates that can park your truck. Enter each expiry once and this wallet watches it for you — the credential alerts below watch CDL, medical card, and TWIC at <strong className="text-[var(--text)]">60, 30, and 7 days out</strong>; the rest alert at <strong className="text-[var(--text)]">30, 14, and 7 days out</strong>, and an expired state the day it lapses. Alerts are <strong className="text-[var(--text)]">in-app only</strong>: they show here, on the Driver tab, and in the Morning Briefing — the app doesn't send push notifications. The document files themselves live in the Document Vault just below; this wallet tracks the dates.
      </p>
      <div className="mt-3 rounded-xl border border-[var(--border)] px-3 py-2.5">
        <p className="text-sm font-bold">{tt(lang, "money.credentialAlerts")}</p>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          The three credentials that can park you. Dismiss an alert and that round goes quiet — the next mark still reminds you, and a renewed card starts the watch over. CDL + medical dates come from the vault below; the TWIC date lives on your profile (Settings → My social profile).
        </p>
        {(credQ.data?.alerts ?? []).map((a) => (
          <div key={a.key} className={`mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${a.threshold === 0 || a.threshold === 7 ? "bg-red-900/40 text-red-100" : "bg-amber-900/40 text-amber-100"}`} role="alert">
            <span>
              {a.threshold === 0
                ? `⛔ ${a.label} EXPIRED ${Math.abs(a.daysLeft ?? 0)} days ago — renew before you roll.`
                : a.daysLeft === 0
                  ? `⏰ ${a.label} expires TODAY.`
                  : `⏰ ${a.label} expires in ${a.daysLeft} days.`}
            </span>
            <button
              type="button"
              className="btn-press shrink-0 rounded-lg bg-black/25 px-2.5 py-1 text-xs font-bold"
              aria-label={`Dismiss the ${a.label} expiry alert for this round`}
              onClick={() => dismissCred(a.key, a.threshold)}
            >
              Dismiss
            </button>
          </div>
        ))}
        <div className="mt-2 space-y-1.5">
          {(credQ.data?.credentials ?? []).map((c) => (
            <div key={c.key} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="min-w-0">
                <strong>{c.label}</strong>
                <span className="block truncate text-xs text-[var(--dim)]">
                  {c.expiresOn ? `Expires ${new Date(`${c.expiresOn}T12:00:00`).toLocaleDateString()}` : "No expiry date on file"}
                </span>
              </span>
              <span className="shrink-0 text-xs font-bold text-[var(--dim)]">
                {c.threshold == null
                  ? c.expiresOn
                    ? "Current"
                    : "Not added"
                  : c.threshold === 0
                    ? "EXPIRED"
                    : `Due within ${c.threshold} days${c.daysLeft != null ? ` · ${c.daysLeft}d left` : ""}`}
                {c.dismissed ? " · dismissed this round" : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
      {alerts.map((d) => (
        <p key={d.id} className={`mt-2 rounded-xl px-3 py-2 text-sm font-semibold ${tierCls(docAlertTier(d.daysLeft))}`} role="alert">
          {docAlertTier(d.daysLeft) === "expired"
            ? `⛔ ${d.label} EXPIRED ${Math.abs(d.daysLeft ?? 0)} days ago — renew before you roll.`
            : d.daysLeft === 0
              ? `⏰ ${d.label} expires TODAY.`
              : `⏰ ${d.label} expires in ${d.daysLeft} days (${DOC_TIER_LABEL[docAlertTier(d.daysLeft)]}).`}
        </p>
      ))}
      <div className="mt-3 space-y-1.5">
        {WALLET_DOC_KINDS.map((k) => {
          const d = byKind.get(k.key);
          const tier = d ? docAlertTier(d.daysLeft) : "no_date";
          return (
            <div key={k.key} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="min-w-0">
                <strong>{k.label}</strong>
                <span className="block truncate text-xs text-[var(--dim)]">
                  {d
                    ? `${d.label}${d.expiresAt ? ` · expires ${new Date(d.expiresAt).toLocaleDateString()}` : " · no expiry date entered"}`
                    : "Not in the wallet yet — add its expiry below."}
                </span>
              </span>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${tierCls(tier)}`}>
                {d && d.daysLeft != null && tier !== "ok" ? `${DOC_TIER_LABEL[tier]}${d.daysLeft >= 0 ? ` · ${d.daysLeft}d` : ""}` : d ? DOC_TIER_LABEL[tier] : "Not added"}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3">
        <div>
          <label className={labelCls} htmlFor="wallet-kind">Document</label>
          <select id="wallet-kind" className={inputCls} value={kind} aria-label="Expiry wallet document kind" onChange={(e) => setKind(e.target.value)}>
            {WALLET_DOC_KINDS.map((k) => (
              <option key={k.key} value={k.key}>{k.label}</option>
            ))}
            <option value="ifta_licence">IFTA licence</option>
            <option value="other">Other document</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="wallet-label">Label</label>
          <input id="wallet-label" className={inputCls} value={label} aria-label="Expiry wallet document label" placeholder={WALLET_DOC_KINDS.find((k) => k.key === kind)?.label ?? "Document"} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label className={labelCls} htmlFor="wallet-expiry">Expiry date</label>
          <input id="wallet-expiry" type="date" className={inputCls} value={expiry} aria-label="Expiry wallet expiry date" onChange={(e) => setExpiry(e.target.value)} />
        </div>
      </div>
      <button
        type="button"
        disabled={busy || !expiry}
        className="btn-neon btn-press mt-2 rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
        aria-label="Save this expiry date to the wallet"
        onClick={() => {
          setBusy(true);
          const finalLabel = label.trim() || WALLET_DOC_KINDS.find((k) => k.key === kind)?.label || "Document";
          void api
            .savePersonalDoc({ kind: kind as "cdl" | "medical" | "insurance" | "registration" | "ifta_licence" | "dot_inspection" | "other", label: finalLabel, expiresAt: new Date(expiry + "T12:00:00").toISOString(), docNumberLast4: null, notes: null, dataBase64: null, mime: null })
            .then((r) => {
              if (r.error) {
                setBanner(r.error);
                return;
              }
              setBanner(`${finalLabel} expiry saved — the wallet now watches that date (30 / 14 / 7-day alerts + expired, in-app).`);
              setLabel("");
              setExpiry("");
              void queryClient.invalidateQueries({ queryKey: ["personal-docs"] });
              void queryClient.invalidateQueries({ queryKey: ["copilot-briefing"] });
            })
            .catch(() => setBanner("Couldn't save that expiry — try again."))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Saving…" : "Save expiry date"}
      </button>
      <p className="mt-2 text-xs text-[var(--dim)]">To attach the document file itself, or fix a date, use the Document Vault below — same records, one wallet.</p>
    </Section>
  );
}

// ---------- 2) Who owes me ------------------------------------------------------

export function OwedBoardPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["owed-board"], queryFn: () => api.getOwedBoard({}) });
  const rows = useMemo(
    () =>
      buildOwedBoard(
        (q.data?.rows ?? []).map((r) => ({
          loadId: r.loadId,
          deliveredAtMs: Date.parse(r.deliveredAt),
          freight: r.freight,
          claimsTotal: r.claimsTotal,
          paidTotal: r.paidTotal,
        })),
        Date.now(),
      ),
    [q.data],
  );
  const totals = owedTotals(rows);
  const byId = new Map((q.data?.rows ?? []).map((r) => [r.loadId, r]));
  const [payFor, setPayFor] = useState<number | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payNote, setPayNote] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <Section title={tt(lang, "money.owed")} ariaLabel="Who owes me board">
      <p className="text-sm text-[var(--dim)]">
        Every delivered (POD-sealed) load whose pay hasn't been recorded yet — freight plus any sealed claim events (TONU / layover / assist), minus the payments you've recorded. <strong className="text-[var(--text)]">Oldest first.</strong> Recording a payment is a record only: this board tracks what's owed — it doesn't send invoices or move money. A load leaves the board when its recorded payments cover what's owed.
      </p>
      {q.isLoading && <p className="mt-3 text-sm text-[var(--dim)]">Reading your delivered loads…</p>}
      {!q.isLoading && rows.length === 0 && (
        <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">Nothing outstanding — every delivered load on file has its pay recorded. When a delivery seals and the money hasn't landed, it shows up here.</p>
      )}
      {rows.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{money(totals.totalRemaining)}</div>
            <div className="text-[11px] text-[var(--dim)]">still owed{totals.loadsNoAmount > 0 ? ` (+${totals.loadsNoAmount} load${totals.loadsNoAmount === 1 ? "" : "s"} with no amount on file)` : ""}</div>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{totals.loadsOwing}</div>
            <div className="text-[11px] text-[var(--dim)]">loads waiting</div>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{totals.oldestDays}d</div>
            <div className="text-[11px] text-[var(--dim)]">oldest outstanding</div>
          </div>
        </div>
      )}
      <div className="mt-3 space-y-2">
        {rows.map((r) => {
          const src = byId.get(r.loadId);
          if (!src) return null;
          return (
            <div key={r.loadId} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold">Load #{r.loadId} · {laneOf(src)}</span>
                <span className="shrink-0 font-condensed text-lg font-bold">{r.remaining != null ? money(r.remaining) : "amount not on file"}</span>
              </div>
              <div className="text-xs text-[var(--dim)]">
                {src.shipper ?? "Shipper not listed"}{src.brokerCompany || src.brokerName ? ` · ${src.brokerCompany ?? src.brokerName}` : ""} · delivered {new Date(src.deliveredAt).toLocaleDateString()} ·{" "}
                <span className={r.aging === "late" || r.aging === "stale" ? "font-bold text-red-300" : r.aging === "watch" ? "font-bold text-amber-200" : ""}>
                  {r.daysOutstanding} days out ({AGING_LABEL[r.aging]})
                </span>
              </div>
              <div className="mt-0.5 text-xs text-[var(--dim)]">
                {r.freight != null ? `Freight ${money(r.freight)}` : "Freight: no rate on file — add the rate on the load to track the amount"}
                {r.claimsTotal > 0 ? ` · claims ${money(r.claimsTotal)}` : ""}
                {r.paidTotal > 0 ? ` · paid so far ${money(r.paidTotal)}` : " · nothing paid yet"}
              </div>
              {src.payments.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  {src.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface)] px-2.5 py-1.5 text-xs">
                      <span>Paid {money(p.amount)} · {new Date(p.paidAt).toLocaleDateString()}{p.note ? ` · ${p.note}` : ""}</span>
                      <button
                        type="button"
                        className="shrink-0 font-bold underline"
                        aria-label={`Remove the ${money(p.amount)} payment recorded on load ${r.loadId}`}
                        onClick={() =>
                          void api
                            .deleteLoadPayment({ id: p.id })
                            .then(() => {
                              void queryClient.invalidateQueries({ queryKey: ["owed-board"] });
                              setBanner("Payment record removed (the removal is sealed too). The load is back on the board for that amount.");
                            })
                            .catch(() => setBanner("Couldn't remove that payment record — check your connection and try again."))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {payFor === r.loadId ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls} htmlFor={`pay-amt-${r.loadId}`}>Amount received ($)</label>
                    <input id={`pay-amt-${r.loadId}`} type="number" inputMode="decimal" className={inputCls} value={payAmt} aria-label={`Payment amount received for load ${r.loadId}`} onChange={(e) => setPayAmt(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor={`pay-note-${r.loadId}`}>How it came (optional)</label>
                    <input id={`pay-note-${r.loadId}`} className={inputCls} value={payNote} aria-label={`How the payment for load ${r.loadId} arrived`} placeholder="Check, ACH, factoring…" onChange={(e) => setPayNote(e.target.value)} />
                  </div>
                  <div className="col-span-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy || !(parseFloat(payAmt) > 0)}
                      className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
                      aria-label={`Save the payment received for load ${r.loadId}`}
                      onClick={() => {
                        setBusy(true);
                        void api
                          .recordLoadPayment({ loadId: r.loadId, amount: parseFloat(payAmt), paidAt: new Date().toISOString(), note: payNote.trim() || null })
                          .then(() => {
                            setBanner(`Payment recorded & sealed on Load #${r.loadId}.`);
                            setPayFor(null);
                            setPayAmt("");
                            setPayNote("");
                            void queryClient.invalidateQueries({ queryKey: ["owed-board"] });
                          })
                          .catch(() => setBanner("Couldn't record that payment — check your connection and try again."))
                          .finally(() => setBusy(false));
                      }}
                    >
                      {busy ? "Saving…" : "Record payment"}
                    </button>
                    <button type="button" className={smallBtn} aria-label="Cancel recording a payment" onClick={() => setPayFor(null)}>Cancel</button>
                  </div>
                  {!(parseFloat(payAmt) > 0) && (
                    <p className="col-span-2 text-xs text-[var(--dim)]">Enter the amount received to record the payment.</p>
                  )}
                </div>
              ) : (
                <button type="button" className={`${smallBtn} mt-2`} aria-label={`Record a payment received for load ${r.loadId}`} onClick={() => { setPayFor(r.loadId); setPayAmt(r.remaining != null ? String(r.remaining) : ""); setPayNote(""); }}>
                  💵 Record payment received
                </button>
              )}
            </div>
          );
        })}
      </div>
      <XBar label="Claims + payments export" filename="stonemiles-money-flow.txt" setBanner={setBanner} resolve={async () => (await api.exportMoneyFlow({})).text} />
    </Section>
  );
}

// ---------- 2b) My settlement — what my sealed loads paid me ---------------------
// TMS queue item 2: the driver's OWN sealed loads with pay figured
// per line from their own My Pay setting (server: settlement.ts via
// getMySettlement). Read-only — no edits, no money movement; the
// fleet's money stays the fleet's, this is the driver's own cut.

export function SettlementPanel({ lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const q = useQuery({ queryKey: ["my-settlement"], queryFn: () => api.getMySettlement({}) });
  const d = q.data;
  const lines = d?.lines ?? [];
  return (
    <Section title={tt(lang, "money.mySettlementTitle")} ariaLabel="My settlement — what my sealed loads paid me">
      <p className="text-sm text-[var(--dim)]">
        Every load you've <strong className="text-[var(--text)]">delivered and sealed</strong>, with what it paid <strong className="text-[var(--text)]">you</strong> figured line by line from your own pay setting in <strong className="text-[var(--text)]">Settings → My pay</strong>
        {d ? (
          <>
            {" "}— right now:{" "}
            <strong className="text-[var(--text)]">
              {d.payBasis === "percent"
                ? d.driverPayPct != null
                  ? `${d.driverPayPct}% of each load's pay`
                  : "percent of each load's pay (percent not set yet)"
                : d.driverCpm != null
                  ? `$${d.driverCpm.toFixed(2)}/mi`
                  : "$0.55/mi standard (your CPM isn't set)"}
            </strong>
            {d.companyName ? <> at <strong className="text-[var(--text)]">{d.companyName}</strong></> : null}.
          </>
        ) : (
          "."
        )}{" "}
        Read-only: this view figures your cut from the sealed record — it doesn't move money, and only your own loads ever show here.
      </p>
      {q.isLoading && <p className="mt-3 text-sm text-[var(--dim)]">Reading your sealed loads…</p>}
      {!q.isLoading && lines.length === 0 && (
        <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">No sealed loads yet — when a delivery seals, its line lands here with your pay figured on it.</p>
      )}
      {lines.length > 0 && d && (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{money(d.totalPay)}</div>
            <div className="text-[11px] text-[var(--dim)]">your pay, figured</div>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{lines.length}</div>
            <div className="text-[11px] text-[var(--dim)]">sealed loads</div>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <div className="font-condensed text-xl font-bold">{money(d.totalGross)}</div>
            <div className="text-[11px] text-[var(--dim)]">load pay it ran on{d.unfigured > 0 ? ` · ${d.unfigured} not figured` : ""}</div>
          </div>
        </div>
      )}
      <div className="mt-3 space-y-2">
        {lines.map((l) => (
          <div key={l.loadId} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-bold">Load #{l.loadId} · {laneOf(l)}</span>
              <span className="shrink-0 font-condensed text-lg font-bold">{l.pay != null ? money(l.pay) : "not figured"}</span>
            </div>
            <div className="text-xs text-[var(--dim)]">
              {l.shipper ?? "Shipper not listed"}
              {l.referenceNumber ? ` · Ref ${l.referenceNumber}` : ""} · sealed {new Date(l.sealedAt).toLocaleDateString()}
            </div>
            <div className="mt-0.5 text-xs text-[var(--dim)]">
              {l.gross != null ? `Load pay ${money(l.gross)}${l.extraCharges > 0 ? ` (rate ${money(l.rate ?? 0)} + ${money(l.extraCharges)} charges)` : ""}` : "Load pay: no rate on file"}
              {l.loadedMiles != null ? ` · ${l.loadedMiles.toLocaleString()} loaded mi` : " · loaded miles not on file"}
              {l.deadheadMiles != null ? ` · ${l.deadheadMiles.toLocaleString()} deadhead mi (not paid miles)` : ""}
            </div>
            <div className="mt-0.5 text-xs">{l.basisNote}</div>
          </div>
        ))}
      </div>
      {d && d.unfigured > 0 && (
        <p className="mt-2 text-xs text-[var(--dim)]">{d.unfigured} line{d.unfigured === 1 ? " is" : "s are"} not figured — each one says why on its line. Nothing is ever guessed: no rate or no miles on file means no number until the record has it.</p>
      )}
    </Section>
  );
}

// ---------- 2c) Settlement check — should-paid vs did-paid, AUTOMATIC -----------
// Owner's build (2026-11-15): every Pay Book entry is checked
// AUTOMATICALLY against the driver's sealed loads (server:
// settlementCheck.ts — badges ride listPayEntries, this panel is
// the detail behind getSettlementCheck). The window anchors only
// to the entry's actual pay date and the payer's PAY LAG (the
// driver's own per-carrier setting, default 0 = same week —
// arrears are never assumed, and no weekday is ever assumed), and
// it is PRINTED on the result. VERIFY + EDIT: the driver can set
// the payer's lag, override THIS settlement's window, and hold
// loads out / pull loads in — edits are stored per entry, take
// effect on the next read, and an edited check is labelled as
// edited on its face. Overrides never touch sealed loads or the
// entry's own figures. The check reads the settlement AS RECORDED
// in the Pay Book — it does not read the carrier's statement.

const CHECK_STATUS_STYLE: Record<string, string> = {
  matches: "bg-emerald-500/15 text-emerald-300",
  short: "bg-red-500/15 text-red-300",
  over: "bg-sky-500/15 text-sky-300",
  no_data: "bg-[var(--surface)] text-[var(--dim)]",
};

export function SettlementCheckPanel({ setBanner }: { setBanner: Banner }) {
  const queryClient = useQueryClient();
  const listQ = useQuery({ queryKey: ["pay-entries"], queryFn: () => api.listPayEntries({ limit: 300 }) });
  const entries = (listQ.data?.entries ?? []).filter((e) => !e.isForm);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selId = selectedId ?? entries[0]?.id ?? null;
  const [editingWindow, setEditingWindow] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [lagInput, setLagInput] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ["settlement-check", selId],
    queryFn: () => api.getSettlementCheck({ payEntryId: selId! }),
    enabled: selId != null,
  });
  const d = q.data;
  const shownLag = lagInput ?? d?.lagDays ?? 0;

  const pickEntry = (id: number) => {
    setSelectedId(id);
    setEditingWindow(false);
    setLagInput(null);
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["pay-entries"] });
    void queryClient.invalidateQueries({ queryKey: ["settlement-check"] });
  };

  // Save one piece of this entry's override, preserving the rest.
  const saveOverride = (patch: Partial<{ windowFromMs: number | null; windowToMs: number | null; excludedLoadIds: number[]; includedLoadIds: number[] }>) => {
    if (!d?.entry) return;
    const cur = d.override;
    setBusy(true);
    void api.setSettlementCheckOverride({
      payEntryId: d.entry.id,
      windowFromMs: patch.windowFromMs !== undefined ? patch.windowFromMs : cur?.windowFromIso ? Date.parse(cur.windowFromIso) : null,
      windowToMs: patch.windowToMs !== undefined ? patch.windowToMs : cur?.windowToIso ? Date.parse(cur.windowToIso) : null,
      excludedLoadIds: patch.excludedLoadIds ?? cur?.excludedLoadIds ?? [],
      includedLoadIds: patch.includedLoadIds ?? cur?.includedLoadIds ?? [],
    })
      .then((r) => {
        if (r.ok) refresh();
        else setBanner(r.error ?? "That edit didn't save.");
      })
      .catch(() => setBanner("That edit didn't save — try again."))
      .finally(() => setBusy(false));
  };

  return (
    <Section title="🧾 Settlement check — should vs did" ariaLabel="Settlement check — what you should have been paid vs what the settlement paid">
      <p className="text-sm text-[var(--dim)]">
        Every settlement in your Pay Book is checked <strong className="text-[var(--text)]">automatically</strong>: what your{" "}
        <strong className="text-[var(--text)]">sealed loads</strong> in its window should have paid you (your Settings → My pay setting) against what the settlement{" "}
        <strong className="text-[var(--text)]">actually paid</strong> — a shortage is flagged with the amount. The check reads the settlement{" "}
        <strong className="text-[var(--text)]">as recorded in your Pay Book</strong> (logged by hand or filed from a stub) — it doesn't read the carrier's statement itself.
      </p>
      {listQ.isLoading && <p className="mt-3 text-sm text-[var(--dim)]">Reading your Pay Book…</p>}
      {!listQ.isLoading && entries.length === 0 && (
        <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
          No pay recorded yet — log a settlement in your Pay Book and its check runs itself here: expected pay from your sealed loads vs the settlement's gross, deductions itemized, and any shortage flagged in plain dollars.
        </p>
      )}
      {entries.length > 0 && (
        <div className="mt-3">
          <label className={labelCls} htmlFor="settlement-check-entry">Settlement to check</label>
          <select
            id="settlement-check-entry"
            className={inputCls}
            value={selId ?? ""}
            onChange={(ev) => pickEntry(Number(ev.target.value))}
          >
            {entries.map((e) => (
              <option key={e.id} value={e.id}>
                {e.payer} · {money(e.gross)} · paid {new Date(e.paidAt).toLocaleDateString()}
                {e.check ? (e.check.status === "short" ? ` · SHORT ${money(-e.check.difference)}` : e.check.status === "over" ? ` · OVER ${money(e.check.difference)}` : e.check.status === "matches" ? " · ✓ matches" : " · not enough data") : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      {selId != null && q.isLoading && <p className="mt-3 text-sm text-[var(--dim)]">Running the check…</p>}
      {d && !d.found && (
        <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">That entry isn't in your Pay Book anymore — pick another settlement above.</p>
      )}
      {d && d.found && d.entry && (
        <div className="mt-3 space-y-3">
          <div className={`rounded-xl px-3 py-2.5 text-sm font-bold ${CHECK_STATUS_STYLE[d.status] ?? CHECK_STATUS_STYLE.no_data}`}>
            {d.status === "matches" && <>✓ Matches — this settlement covers what your sealed loads in the window should have paid.</>}
            {d.status === "short" && <>SHORT {money(d.shortBy)} — this settlement paid less than your sealed loads say it should have.</>}
            {d.status === "over" && <>OVER {money(d.overBy)} — this settlement paid more than your sealed loads in the window figure. Worth a look: a load may be missing from the app, or the window may be off.</>}
            {d.status === "no_data" && <>{d.statusReason ?? "Not enough data to run this check yet."}</>}
          </div>
          {d.adjusted && d.adjustmentNotes.length > 0 && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed">
              <div className="font-bold uppercase tracking-wide">Edited by you</div>
              {d.adjustmentNotes.map((n) => (
                <p key={n} className="mt-0.5">{n}</p>
              ))}
              <button
                type="button"
                className="mt-1.5 font-bold underline"
                disabled={busy}
                aria-label="Clear all my edits on this check"
                onClick={() => {
                  if (!d.entry) return;
                  setBusy(true);
                  void api.clearSettlementCheckOverride({ payEntryId: d.entry.id })
                    .then((r) => {
                      if (r.ok) refresh();
                      else setBanner(r.error ?? "Those edits didn't clear.");
                    })
                    .catch(() => setBanner("Those edits didn't clear — try again."))
                    .finally(() => setBusy(false));
                }}
              >
                Clear all my edits — back to the raw automatic check
              </button>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <div className="font-condensed text-xl font-bold">{money(d.expectedTotal)}</div>
              <div className="text-[11px] text-[var(--dim)]">expected — sealed loads</div>
            </div>
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <div className="font-condensed text-xl font-bold">{money(d.actualGross)}</div>
              <div className="text-[11px] text-[var(--dim)]">settlement gross</div>
            </div>
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <div className="font-condensed text-xl font-bold">{d.status === "no_data" ? "—" : `${d.difference > 0 ? "+" : d.difference < 0 ? "−" : ""}${money(Math.abs(d.difference))}`}</div>
              <div className="text-[11px] text-[var(--dim)]">difference</div>
            </div>
          </div>
          {d.window && (
            <div className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-xs leading-relaxed text-[var(--dim)]">
              {d.window.basis}
              {!editingWindow && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="font-bold text-[var(--text)] underline"
                    aria-label="Adjust this settlement's window dates"
                    onClick={() => {
                      setFromDate(d.window!.fromIso.slice(0, 10));
                      setToDate(d.window!.toIso.slice(0, 10));
                      setEditingWindow(true);
                    }}
                  >
                    Adjust dates
                  </button>
                  {d.override?.windowFromIso && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="font-bold text-[var(--text)] underline"
                        disabled={busy}
                        aria-label="Back to the automatic window"
                        onClick={() => saveOverride({ windowFromMs: null, windowToMs: null })}
                      >
                        Back to automatic
                      </button>
                    </>
                  )}
                </>
              )}
              {editingWindow && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <span className="min-w-[130px] flex-1">
                    <label className={labelCls} htmlFor="settlement-check-from">From</label>
                    <input id="settlement-check-from" type="date" className={inputCls} value={fromDate} onChange={(ev) => setFromDate(ev.target.value)} />
                  </span>
                  <span className="min-w-[130px] flex-1">
                    <label className={labelCls} htmlFor="settlement-check-to">Through</label>
                    <input id="settlement-check-to" type="date" className={inputCls} value={toDate} onChange={(ev) => setToDate(ev.target.value)} />
                  </span>
                  <button
                    type="button"
                    className={smallBtn}
                    disabled={busy}
                    aria-label="Save these window dates for this settlement's check"
                    onClick={() => {
                      const f = Date.parse(`${fromDate}T00:00:00.000Z`);
                      const t = Date.parse(`${toDate}T00:00:00.000Z`) + 86399999;
                      if (!Number.isFinite(f) || !Number.isFinite(t) || f > t) {
                        setBanner("Pick a from date and a through date, from first.");
                        return;
                      }
                      saveOverride({ windowFromMs: f, windowToMs: t });
                      setEditingWindow(false);
                    }}
                  >
                    Save dates
                  </button>
                  <button type="button" className={smallBtn} aria-label="Cancel adjusting the dates" onClick={() => setEditingWindow(false)}>Cancel</button>
                </div>
              )}
            </div>
          )}
          {/* Pay lag — set once per carrier; drives every automatic window for that payer. */}
          <div className="rounded-xl bg-[var(--surface2)] px-3 py-2.5">
            <div className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">How long after the work does {d.entry.payer} pay?</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={`${smallBtn} ${shownLag === 0 ? "ring-2 ring-[var(--accent)]" : ""}`} aria-label="Set pay lag to 0 days — same week" onClick={() => setLagInput(0)}>Same week · 0</button>
              <button type="button" className={`${smallBtn} ${shownLag === 7 ? "ring-2 ring-[var(--accent)]" : ""}`} aria-label="Set pay lag to 7 days — a week in the hole" onClick={() => setLagInput(7)}>A week in the hole · 7</button>
              <span className="flex items-center gap-1.5 text-sm">
                <input
                  type="number"
                  min={0}
                  max={30}
                  className="w-20 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2"
                  aria-label="Custom pay lag in days, 0 to 30"
                  value={shownLag}
                  onChange={(ev) => setLagInput(Math.min(30, Math.max(0, Math.round(Number(ev.target.value) || 0))))}
                />
                days
              </span>
              <button
                type="button"
                className={smallBtn}
                disabled={busy || shownLag === d.lagDays}
                aria-label={`Save the pay lag for ${d.entry.payer}`}
                onClick={() => {
                  setBusy(true);
                  void api.setPayerPayLag({ payer: d.entry!.payer, lagDays: shownLag })
                    .then(() => {
                      setBanner(`Pay lag for ${d.entry!.payer} set to ${shownLag} day${shownLag === 1 ? "" : "s"} — its settlement checks now run on that lag.`);
                      setLagInput(null);
                      refresh();
                    })
                    .catch(() => setBanner("That pay lag didn't save — check your connection and try again."))
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Saving…" : "Save lag"}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[var(--dim)]">Set it once per carrier — it drives the automatic window on every {d.entry.payer} settlement, badges included. The window is never picked to fit the numbers; it comes from this setting.</p>
          </div>
          {d.lines.length > 0 && (
            <div className="space-y-2">
              {d.lines.map((l) => (
                <div key={l.loadId} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">Load #{l.loadId} · {l.label}{l.pulledIn ? " · pulled in by you" : ""}</span>
                    <span className="shrink-0 font-condensed text-lg font-bold">{l.expectedPay != null ? money(l.expectedPay) : "not figured"}</span>
                  </div>
                  <div className="text-xs text-[var(--dim)]">Delivered {new Date(l.deliveredAtIso).toLocaleDateString()}</div>
                  <div className="mt-0.5 text-xs">{l.basisNote}</div>
                  <button
                    type="button"
                    className="mt-1.5 text-xs font-bold underline"
                    disabled={busy}
                    aria-label={l.pulledIn ? `Remove load ${l.loadId} from this check` : `Hold load ${l.loadId} out of this check`}
                    onClick={() => {
                      if (l.pulledIn) saveOverride({ includedLoadIds: (d.override?.includedLoadIds ?? []).filter((id) => id !== l.loadId) });
                      else saveOverride({ excludedLoadIds: [...(d.override?.excludedLoadIds ?? []), l.loadId] });
                    }}
                  >
                    {l.pulledIn ? "Remove from this check" : "Hold out of this check"}
                  </button>
                </div>
              ))}
            </div>
          )}
          {d.lines.length === 0 && d.status === "no_data" && (
            <p className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">No sealed loads counted in this check — when a delivery seals inside the window, or you pull one in below, this check figures itself.</p>
          )}
          {d.heldOut.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Held out of this check by you</div>
              {d.heldOut.map((l) => (
                <div key={l.loadId} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm opacity-80">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">Load #{l.loadId} · {l.label}</span>
                    <span className="shrink-0 font-condensed text-lg font-bold">{l.expectedPay != null ? money(l.expectedPay) : "not figured"}</span>
                  </div>
                  <div className="text-xs text-[var(--dim)]">Delivered {new Date(l.deliveredAtIso).toLocaleDateString()} · in the window, but not counted</div>
                  <button
                    type="button"
                    className="mt-1.5 text-xs font-bold underline"
                    disabled={busy}
                    aria-label={`Put load ${l.loadId} back into this check`}
                    onClick={() => saveOverride({ excludedLoadIds: (d.override?.excludedLoadIds ?? []).filter((id) => id !== l.loadId) })}
                  >
                    Put back in this check
                  </button>
                </div>
              ))}
            </div>
          )}
          {d.otherLoads.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Other sealed loads near this window — pull one in if it was paid on this settlement</div>
              {d.otherLoads.map((l) => (
                <div key={l.loadId} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">Load #{l.loadId} · {l.label}</span>
                    <span className="shrink-0 font-condensed text-lg font-bold">{l.expectedPay != null ? money(l.expectedPay) : "not figured"}</span>
                  </div>
                  <div className="text-xs text-[var(--dim)]">Delivered {new Date(l.deliveredAtIso).toLocaleDateString()}</div>
                  <button
                    type="button"
                    className="mt-1.5 text-xs font-bold underline"
                    disabled={busy}
                    aria-label={`Pull load ${l.loadId} into this check`}
                    onClick={() => saveOverride({ includedLoadIds: [...(d.override?.includedLoadIds ?? []), l.loadId] })}
                  >
                    Pull into this check
                  </button>
                </div>
              ))}
            </div>
          )}
          {d.unfigured.length > 0 && (
            <p className="text-xs leading-relaxed text-[var(--dim)]">
              {d.unfigured.length} load{d.unfigured.length === 1 ? " is" : "s are"} not figured and NOT counted in the expected total — {d.unfigured.map((u) => `Load #${u.loadId}: ${u.reason}`).join(" ")}
            </p>
          )}
          {d.deductionBreakdown.length > 0 && (
            <div className="rounded-xl bg-[var(--surface2)] px-3 py-2.5">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">What came out of this settlement</div>
              {d.itemizedLines.length > 0 && (
                <div className="mt-2 space-y-1">
                  {d.itemizedLines.map((l, i) => (
                    <div key={`${l.label}-${i}`} className="flex items-baseline justify-between text-sm">
                      <span>{l.label} <span className="text-xs text-[var(--dim)]">· {l.category}</span></span>
                      <span className="tnum">{money(l.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2 space-y-1 border-t border-[var(--border)] pt-2">
                {d.deductionBreakdown.map((b) => (
                  <div key={b.category} className="flex items-baseline justify-between text-sm">
                    <span className="font-semibold">{b.category}</span>
                    <span className="tnum">{money(b.amount)}</span>
                  </div>
                ))}
                <div className="flex items-baseline justify-between text-sm font-bold">
                  <span>Total taken out</span>
                  <span className="tnum">{money(d.totalDeductions + d.withheld)}</span>
                </div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <div className="font-condensed text-xl font-bold">{money(d.expectedNet)}</div>
              <div className="text-[11px] text-[var(--dim)]">you should have kept</div>
            </div>
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <div className="font-condensed text-xl font-bold">{money(d.actualNet)}</div>
              <div className="text-[11px] text-[var(--dim)]">you actually kept</div>
            </div>
          </div>
          {d.perDiem > 0 && (
            <p className="text-xs text-[var(--dim)]">Plus {money(d.perDiem)} per diem on this settlement — non-taxable, paid separately, never counted in the gross or the nets above.</p>
          )}
          {!d.entryMathOk && <p className="rounded-xl bg-red-500/10 px-3 py-2.5 text-xs leading-relaxed text-red-300">{d.entryMathNote}</p>}
          <p className="text-[11px] leading-relaxed text-[var(--dim)]">{d.note}</p>
        </div>
      )}
    </Section>
  );
}

// ---------- 3) True rate per load ------------------------------------------------

export function TrueRatePanel({ setBanner, mpg, lang = "en" }: { setBanner: Banner; mpg: number; lang?: Lang }) {
  const queryClient = useQueryClient();
  const profileQ = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile({}) });
  // The driver's OWN saved fee percentages (Settings → My pay) — their
  // factoring company / their dispatcher, never platform fees. Only
  // ever what the driver saved; 0 = no deduction shown.
  const factoringPct = profileQ.data?.profile?.factoringPct ?? 0;
  const dispatcherPct = profileQ.data?.profile?.dispatcherPct ?? 0;
  const loadsQ = useQuery({ queryKey: ["loads"], queryFn: () => api.listLoads({ limit: 50 }) });
  const fuelQ = useQuery({ queryKey: ["fuel-purchases"], queryFn: () => api.listFuelPurchases({ limit: 200 }) });
  const expQ = useQuery({ queryKey: ["expenses-all"], queryFn: () => api.listExpenses({ limit: 300 }) });
  const [dhFor, setDhFor] = useState<number | null>(null);
  const [dhVal, setDhVal] = useState("");
  const [busy, setBusy] = useState(false);

  const avgPrice = useMemo(() => avgLoggedFuelPrice(fuelQ.data?.purchases ?? []), [fuelQ.data]);
  const linkedFuelByLoad = useMemo(() => {
    const map = new Map<number, number>();
    for (const e of expQ.data?.expenses ?? []) {
      if (e.category === "fuel" && e.loadId != null) map.set(e.loadId, Math.round(((map.get(e.loadId) ?? 0) + e.amount) * 100) / 100);
    }
    return map;
  }, [expQ.data]);

  const loads = (loadsQ.data?.loads ?? []).filter((l) => l.rate != null || l.loadedMiles != null);
  return (
    <Section title={tt(lang, "money.trueRateTitle")} ariaLabel="True rate per load">
      <p className="text-sm text-[var(--dim)]">
        The honest number: <strong className="text-[var(--text)]">total pay ÷ every mile — loaded + deadhead</strong> — not just the loaded miles the rate con quotes. Net-after-fuel uses fuel you've <strong className="text-[var(--text)]">logged against the load</strong> (a fuel expense filed on it) where it exists; otherwise it's figured from your logged fuel purchases' average price and your truck's MPG and labelled an <strong className="text-[var(--text)]">estimate</strong>, plainly. No logged fuel price anywhere → no net figure is shown. Nothing is fabricated.
      </p>
      {loadsQ.isLoading && <p className="mt-3 text-sm text-[var(--dim)]">Reading your loads…</p>}
      {!loadsQ.isLoading && loads.length === 0 && <p className="mt-3 text-sm text-[var(--dim)]">No loads with a rate or miles on file yet — add a load and its true rate figures itself here.</p>}
      <div className="mt-3 space-y-2">
        {loads.map((l) => {
          const totalPay = l.rate != null ? Math.round((l.rate + l.extraCharges + l.claimsTotal) * 100) / 100 : null;
          const basis = fuelBasisFor({
            linkedFuelCost: linkedFuelByLoad.get(l.id) ?? null,
            totalMiles: l.loadedMiles != null ? l.loadedMiles + (l.deadheadMiles ?? 0) : null,
            mpg,
            avgLoggedPricePerGallon: avgPrice,
          });
          const tr = trueRateFor({ totalPay, loadedMiles: l.loadedMiles, deadheadMiles: l.deadheadMiles, factoringPct, dispatcherPct }, basis);
          return (
            <div key={l.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold">Load #{l.id} · {laneOf(l)}</span>
                <span className="shrink-0 text-xs font-bold text-[var(--dim)]">{l.podSealed ? "Delivered" : l.status === "picked_up" ? "Picked up" : "Booked"}</span>
              </div>
              {tr.grossPerMile != null ? (
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="font-condensed text-2xl font-bold text-[var(--ok)]">${tr.grossPerMile.toFixed(2)}/mi</span>
                  <span className="text-xs text-[var(--dim)]">true rate · {money(totalPay ?? 0)} ÷ {tr.totalMiles} mi ({l.loadedMiles} loaded + {l.deadheadMiles ?? 0} deadhead{l.deadheadMiles == null ? " — deadhead not recorded" : ""})</span>
                  {tr.netPerMile != null && (
                    <span className="font-condensed text-lg font-bold">
                      ${tr.netPerMile.toFixed(2)}/mi <span className="font-sans text-xs font-semibold text-[var(--dim)]">net after fuel ({money(basis.kind !== "none" ? basis.fuelCost : 0)} {basis.kind === "logged" ? "logged on this load" : "ESTIMATE — from your logged fuel prices + MPG, not logged for this load"})</span>
                    </span>
                  )}
                  {tr.netPerMile == null && <span className="text-xs text-[var(--dim)]">Net after fuel: not shown — no fuel logged for this load and no logged fuel price to estimate from.</span>}
                  {tr.netAfterFeesPerMile != null && (
                    <span className="font-condensed text-lg font-bold">
                      ${tr.netAfterFeesPerMile.toFixed(2)}/mi <span className="font-sans text-xs font-semibold text-[var(--dim)]">{tt(lang, "money.netAfterFees")} ({[tr.fees.factoringAmt > 0 ? `factoring ${tr.fees.factoringPct}% −${money(tr.fees.factoringAmt)}` : null, tr.fees.dispatcherAmt > 0 ? `dispatcher ${tr.fees.dispatcherPct}% −${money(tr.fees.dispatcherAmt)}` : null].filter(Boolean).join(" · ")})</span>
                    </span>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-xs text-[var(--dim)]">
                  True rate needs pay + loaded miles on file{l.rate == null ? " — this load has no rate yet" : " — this load has no loaded miles yet"}. Add them on the load and it figures itself.
                </p>
              )}
              {l.claimsTotal > 0 && <p className="mt-0.5 text-xs text-[var(--dim)]">Includes {money(l.claimsTotal)} of sealed claim events in the pay.</p>}
              {dhFor === l.id ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[140px] flex-1">
                    <label className={labelCls} htmlFor={`dh-${l.id}`}>Deadhead miles to pickup</label>
                    <input id={`dh-${l.id}`} type="number" inputMode="decimal" className={inputCls} value={dhVal} aria-label={`Deadhead miles for load ${l.id}`} onChange={(e) => setDhVal(e.target.value)} />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
                    aria-label={`Save deadhead miles for load ${l.id}`}
                    onClick={() => {
                      setBusy(true);
                      void api
                        .saveLoad({
                          id: l.id,
                          shipper: l.shipper,
                          pickupCity: l.pickupCity,
                          pickupState: l.pickupState,
                          deliveryCity: l.deliveryCity,
                          deliveryState: l.deliveryState,
                          pickupText: l.pickupText,
                          deliveryText: l.deliveryText,
                          rate: l.rate,
                          weightLbs: l.weightLbs,
                          commodity: l.commodity,
                          hazmat: l.hazmat,
                          docDataBase64: null,
                          docMime: null,
                          deadheadMiles: dhVal.trim() === "" ? null : parseFloat(dhVal),
                        })
                        .then(() => {
                          setBanner(`Deadhead saved on Load #${l.id} — its true rate now counts every mile.`);
                          setDhFor(null);
                          void queryClient.invalidateQueries({ queryKey: ["loads"] });
                        })
                        .catch(() => setBanner("Couldn't save that deadhead — try again."))
                        .finally(() => setBusy(false));
                    }}
                  >
                    {busy ? "Saving…" : "Save deadhead"}
                  </button>
                  <button type="button" className={smallBtn} aria-label="Cancel editing deadhead" onClick={() => setDhFor(null)}>Cancel</button>
                </div>
              ) : (
                <button type="button" className={`${smallBtn} mt-2`} aria-label={`${l.deadheadMiles != null ? "Edit" : "Add"} deadhead miles for load ${l.id}`} onClick={() => { setDhFor(l.id); setDhVal(l.deadheadMiles != null ? String(l.deadheadMiles) : ""); }}>
                  🚚 {l.deadheadMiles != null ? `Deadhead: ${l.deadheadMiles} mi — edit` : "Add deadhead miles"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {factoringPct <= 0 && dispatcherPct <= 0 && (
        <p className="mt-2 text-xs text-[var(--dim)]">Pay a factoring company or a dispatcher out of each load? Set YOUR factoring / dispatcher % in Settings → My pay and this panel takes them out of every load's rate too — your own costs only, never platform fees.</p>
      )}
      <p className="mt-2 text-xs text-[var(--dim)]">Before you book, the same math runs in the Worth-It Advisor (Loads tab) from the rate, loaded miles, and deadhead you type there. To log fuel against a specific load, file it as a fuel expense on that load in Money Truth — then its net reads "logged", not "estimate".</p>
    </Section>
  );
}

// ---------- 4) TONU + layover logger ----------------------------------------------

export function ClaimsPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const loadsQ = useQuery({ queryKey: ["loads"], queryFn: () => api.listLoads({ limit: 50 }) });
  const claimsQ = useQuery({ queryKey: ["claim-events"], queryFn: () => api.listClaimEvents({ limit: 100 }) });
  const [kind, setKind] = useState<ClaimKind>("tonu");
  const [loadId, setLoadId] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const loads = loadsQ.data?.loads ?? [];
  const events = claimsQ.data?.events ?? [];

  const log = (k: ClaimKind) => {
    if (!(parseFloat(amount) >= 0) || amount.trim() === "") {
      setBanner("Enter the claim amount first — you set the amount; the app never suggests one. Then tap the event.");
      return;
    }
    setBusy(true);
    void api
      .logClaimEvent({ loadId: loadId ? parseInt(loadId, 10) : null, kind: k, amount: parseFloat(amount), note: note.trim() || null, occurredAt: new Date().toISOString() })
      .then(() => {
        setBanner(`${claimKindLabel(k)} logged & sealed${loadId ? ` on Load #${loadId}` : ""} — it rides the load record, the Who-owes-me board, and the exports.`);
        setAmount("");
        setNote("");
        void queryClient.invalidateQueries({ queryKey: ["claim-events"] });
        void queryClient.invalidateQueries({ queryKey: ["loads"] });
        void queryClient.invalidateQueries({ queryKey: ["owed-board"] });
      })
      .catch(() => setBanner("Couldn't log that claim event — try again."))
      .finally(() => setBusy(false));
  };

  return (
    <Section title={tt(lang, "money.tonu")} ariaLabel="TONU and layover claim logger">
      <p className="text-sm text-[var(--dim)]">
        The money drivers eat because nobody wrote it down: a <strong className="text-[var(--text)]">TONU</strong> (truck ordered, not used), a <strong className="text-[var(--text)]">layover</strong>, a <strong className="text-[var(--text)]">driver assist</strong>. Enter the amount <em>you're</em> claiming, tap the event, and it's timestamped and sealed into the load's record — beside Detention Pay, not instead of it (detention keeps its own arrival/departure tracker on each load). Claims ride the load's exports and count on the Who-owes-me board until the load is paid.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div>
          <label className={labelCls} htmlFor="claim-load">Load (optional)</label>
          <select id="claim-load" className={inputCls} value={loadId} aria-label="Load this claim belongs to" onChange={(e) => setLoadId(e.target.value)}>
            <option value="">No load — standalone claim</option>
            {loads.map((l) => (
              <option key={l.id} value={l.id}>#{l.id} · {laneOf(l)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="claim-amt">Amount you're claiming ($)</label>
          <input id="claim-amt" type="number" inputMode="decimal" className={inputCls} value={amount} aria-label="Claim amount in dollars" onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="col-span-2">
          <label className={labelCls} htmlFor="claim-note">Note (optional)</label>
          <input id="claim-note" className={inputCls} value={note} aria-label="Claim note" placeholder="e.g. Drove 84 mi to the shipper, load cancelled at the gate" onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {CLAIM_KINDS.map((k) => (
          <button
            key={k.key}
            type="button"
            disabled={busy}
            className={`btn-press rounded-xl border px-2 py-3 text-sm font-bold disabled:opacity-50 ${kind === k.key ? "border-[var(--accent)] bg-[var(--surface2)]" : "border-[var(--border)] bg-[var(--surface2)]"}`}
            aria-label={`Log a ${k.label} claim event now`}
            onClick={() => {
              setKind(k.key);
              log(k.key);
            }}
          >
            {k.key === "tonu" ? "🚫 TONU" : k.key === "layover" ? "🌙 Layover" : "🤝 Driver assist"}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-[var(--dim)]">One tap logs it at this moment, sealed. The amount is yours to set — check your rate con's terms for what the load actually promises.</p>
      <div className="mt-3 space-y-1.5">
        {events.slice(0, 10).map((e) => (
          <div key={e.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
            <span className="min-w-0">
              <strong>{claimKindLabel(e.kind)}</strong> · {money(e.amount)}
              <span className="block truncate text-xs text-[var(--dim)]">{new Date(e.occurredAt).toLocaleString()}{e.loadId != null ? ` · Load #${e.loadId}` : " · standalone"}{e.note ? ` · ${e.note}` : ""} · sealed ✓</span>
            </span>
            <button
              type="button"
              className="shrink-0 text-xs font-bold underline"
              aria-label={`Remove this ${claimKindLabel(e.kind)} claim of ${money(e.amount)}`}
              onClick={() =>
                void api
                  .deleteClaimEvent({ id: e.id })
                  .then(() => {
                    void queryClient.invalidateQueries({ queryKey: ["claim-events"] });
                    void queryClient.invalidateQueries({ queryKey: ["loads"] });
                    void queryClient.invalidateQueries({ queryKey: ["owed-board"] });
                    setBanner("Claim event removed (the removal is sealed too).");
                  })
                  .catch(() => setBanner("Couldn't remove that claim event — check your connection and try again."))
              }
            >
              Remove
            </button>
          </div>
        ))}
        {events.length === 0 && !claimsQ.isLoading && <p className="text-xs text-[var(--dim)]">No claim events logged yet.</p>}
      </div>
    </Section>
  );
}

// ---------- 5) Maintenance countdown ---------------------------------------------

export function MaintenancePanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["maintenance"], queryFn: () => api.getMaintenance({}) });
  const fuelQ = useQuery({ queryKey: ["fuel-purchases"], queryFn: () => api.listFuelPurchases({ limit: 200 }) });
  const [editFor, setEditFor] = useState<string | null>(null);
  const [interval, setIntervalVal] = useState("");
  const [lastOdo, setLastOdo] = useState("");
  const [lastDate, setLastDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [manualOdo, setManualOdo] = useState("");

  const saved = new Map((q.data?.services ?? []).map((s) => [s.item, s]));
  // Odometer cross-check from the client-visible fuel log too: the
  // server's figure (fuel + DVIR + daily logs) is the one shown; the
  // fuel-log max is only a fallback while the query loads.
  const fuelOdo = currentOdometerFrom((fuelQ.data?.purchases ?? []).map((p) => p.odometer));
  const currentOdo = q.data?.currentOdometer ?? fuelOdo;
  const shownOdo = manualOdo.trim() !== "" && parseFloat(manualOdo) > 0 ? parseFloat(manualOdo) : currentOdo;

  const stateCls = (st: string) =>
    st === "overdue" ? "bg-red-900/50 text-red-200" : st === "due" ? "bg-red-900/30 text-red-200" : st === "due_soon" ? "bg-amber-900/40 text-amber-200" : st === "ok" ? "bg-emerald-900/40 text-emerald-200" : "bg-[var(--surface)] text-[var(--dim)]";

  return (
    <Section title={tt(lang, "money.maintenanceTitle")} ariaLabel="Maintenance countdown">
      <p className="text-sm text-[var(--dim)]">
        Service tracked the way trucks actually wear: by miles. Set each interval and the odometer at the last service; the countdown runs off the newest odometer the app already records{q.data?.odometerSource ? ` (right now: ${q.data.odometerSource})` : ""}. The annual DOT inspection also counts down by its 12-month date when you run it date-based. Intervals are <strong className="text-[var(--text)]">yours to set</strong> — the starting numbers below are labelled defaults, not gospel.
      </p>
      <p className="mt-2 text-sm">
        <a href="#maintenance-log" className="font-bold underline">📓 Maintenance log — every repair, with receipts ↓</a>
        <span className="text-[var(--dim)]"> The countdown says when; the log below keeps what was actually done, what it cost, and the paperwork — all of it downloads as one truck record.</span>
      </p>
      <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
        <span className="text-[var(--dim)]">Current odometer (from your records): </span>
        <strong className="font-condensed text-lg">{currentOdo != null ? `${currentOdo.toLocaleString()} mi` : "no odometer reading recorded yet"}</strong>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label className={labelCls} htmlFor="maint-manual-odo">Check against a different odometer</label>
            <input id="maint-manual-odo" type="number" inputMode="decimal" className={inputCls} value={manualOdo} aria-label="Odometer reading to check the countdown against" placeholder="e.g. what's on the dash now" onChange={(e) => setManualOdo(e.target.value)} />
          </div>
          <span className="pb-2.5 text-xs text-[var(--dim)]">Display only — it doesn't rewrite any record. Log the dash reading with a fuel purchase or DVIR and it becomes the record.</span>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {MAINTENANCE_ITEMS.map((item) => {
          const s = saved.get(item.key);
          const intervalMi = s?.intervalMiles ?? item.defaultIntervalMi;
          const status = maintenanceStatusFor({
            key: item.key,
            intervalMi,
            lastDoneOdometer: s?.lastDoneOdometer ?? null,
            lastDoneAtMs: s?.lastDoneAt ? Date.parse(s.lastDoneAt) : null,
            currentOdometer: shownOdo,
            nowMs: Date.now(),
          });
          const statusText =
            status.state === "unknown"
              ? s
                ? "Countdown needs an odometer baseline — edit and add the odometer (or date) at the last service."
                : "Not set up yet — the default interval is shown; save your own baseline to start the countdown."
              : status.milesRemaining != null
                ? status.state === "overdue"
                  ? `OVERDUE by ${Math.abs(status.milesRemaining).toLocaleString()} mi`
                  : status.state === "due"
                    ? "DUE NOW"
                    : `${status.milesRemaining.toLocaleString()} mi left`
                : status.daysRemaining != null
                  ? status.state === "overdue"
                    ? `OVERDUE by ${Math.abs(status.daysRemaining)} days`
                    : status.state === "due"
                      ? "DUE TODAY"
                      : `${status.daysRemaining} days left (12-month rule)`
                  : "";
          return (
            <div key={item.key} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{item.label}</span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${stateCls(status.state)}`}>{statusText}</span>
              </div>
              <div className="mt-0.5 text-xs text-[var(--dim)]">
                {s
                  ? `Every ${intervalMi > 0 ? `${intervalMi.toLocaleString()} mi` : "12 months (date-based)"}${s.lastDoneOdometer != null ? ` · last done at ${s.lastDoneOdometer.toLocaleString()} mi` : ""}${s.lastDoneAt ? ` · ${new Date(s.lastDoneAt).toLocaleDateString()}` : ""}${s.note ? ` · ${s.note}` : ""}`
                  : `Default interval: ${item.defaultIntervalMi > 0 ? `${item.defaultIntervalMi.toLocaleString()} mi (a common starting point — change it to your truck's spec)` : "12 months (the federal annual-inspection rule)"} · not saved yet`}
              </div>
              {editFor === item.key ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls} htmlFor={`mi-int-${item.key}`}>Interval (miles — 0 = date-based, DOT annual)</label>
                    <input id={`mi-int-${item.key}`} type="number" inputMode="decimal" className={inputCls} value={interval} aria-label={`Service interval in miles for ${item.label}`} onChange={(e) => setIntervalVal(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor={`mi-odo-${item.key}`}>Odometer at last service</label>
                    <input id={`mi-odo-${item.key}`} type="number" inputMode="decimal" className={inputCls} value={lastOdo} aria-label={`Odometer at last service for ${item.label}`} onChange={(e) => setLastOdo(e.target.value)} />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className={labelCls} htmlFor={`mi-date-${item.key}`}>Date of last service</label>
                    <input id={`mi-date-${item.key}`} type="date" className={inputCls} value={lastDate} aria-label={`Date of last service for ${item.label}`} onChange={(e) => setLastDate(e.target.value)} />
                  </div>
                  <div className="col-span-2 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
                      aria-label={`Save the ${item.label} service setup`}
                      onClick={() => {
                        setBusy(true);
                        void api
                          .saveMaintenanceService({
                            item: item.key as MaintenanceItemKey,
                            intervalMiles: interval.trim() === "" ? item.defaultIntervalMi : parseFloat(interval),
                            lastDoneOdometer: lastOdo.trim() === "" ? null : parseFloat(lastOdo),
                            lastDoneAt: lastDate ? new Date(lastDate + "T12:00:00").toISOString() : null,
                            note: null,
                          })
                          .then(() => {
                            setBanner(`${item.label} saved — the countdown runs from your numbers now.`);
                            setEditFor(null);
                            void queryClient.invalidateQueries({ queryKey: ["maintenance"] });
                          })
                          .catch(() => setBanner("Couldn't save that service — try again."))
                          .finally(() => setBusy(false));
                      }}
                    >
                      {busy ? "Saving…" : "Save service"}
                    </button>
                    <button type="button" className={smallBtn} aria-label="Cancel editing this service" onClick={() => setEditFor(null)}>Cancel</button>
                  </div>
                  <p className="col-span-2 text-xs text-[var(--dim)]">Just had it done? Set "odometer at last service" to today's dash reading and the date to today — the countdown restarts from there.</p>
                </div>
              ) : (
                <button
                  type="button"
                  className={`${smallBtn} mt-2`}
                  aria-label={`${s ? "Edit" : "Set up"} the ${item.label} countdown`}
                  onClick={() => {
                    setEditFor(item.key);
                    setIntervalVal(String(intervalMi));
                    setLastOdo(s?.lastDoneOdometer != null ? String(s.lastDoneOdometer) : "");
                    setLastDate(s?.lastDoneAt ? s.lastDoneAt.slice(0, 10) : "");
                  }}
                >
                  {s ? "✏️ Edit interval / mark serviced" : "➕ Set up countdown"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// ---------- 5b) Maintenance log — the truck's full record -----------------------
// Beside the countdown above: the countdown says WHEN service comes
// due; this log is WHAT WAS DONE — every service and repair on the
// driver's own truck, with the receipt or paperwork attached (same
// blob store as the Document Vault) and the whole record — truck
// identity + specs + log — downloadable as one file.

type LogForm = {
  performedAt: string;
  odometer: string;
  category: MaintenanceLogCategory;
  // Maintenance Sheet (2026-11-24): the record kind — a scheduled
  // service / PM, or a repair that came up — plus the parts used
  // and, on an oil change, the oil itself (brand + weight).
  kind: "service" | "repair";
  description: string;
  shop: string;
  cost: string;
  parts: { name: string; partNumber: string }[];
  oilBrand: string;
  oilWeight: string;
  nextDueMiles: string;
  nextDueAt: string;
  notes: string;
};

const EMPTY_LOG_FORM: LogForm = { performedAt: "", odometer: "", category: "oil", kind: "service", description: "", shop: "", cost: "", parts: [], oilBrand: "", oilWeight: "", nextDueMiles: "", nextDueAt: "", notes: "" };

export function MaintenanceLogPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["maintenance-log"], queryFn: () => api.listMaintenanceLog({}) });
  const entries = q.data?.entries ?? [];
  const total = q.data ? maintenanceLogTotal(entries) : 0;
  const truckLine = q.data ? truckSummaryLine(q.data.truck) : "";
  const [form, setForm] = useState<LogForm>(EMPTY_LOG_FORM);
  const [editId, setEditId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachFor, setAttachFor] = useState<number | null>(null);
  const [attachLabel, setAttachLabel] = useState("Receipt");
  const [attachFile, setAttachFile] = useState<{ base64: string; mime: string } | null>(null);
  // DVIR repair certification (A5, 49 CFR 396.11(a)(2)): closing an
  // entry that clears a DVIR defect first collects who certifies the
  // repair and the determination — the server refuses the close
  // without them.
  const [certFor, setCertFor] = useState<number | null>(null);
  const [certName, setCertName] = useState("");
  const [certDetermination, setCertDetermination] = useState<"repaired" | "repair_not_necessary">("repaired");
  const set = (patch: Partial<LogForm>) => setForm((f) => ({ ...f, ...patch }));
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["maintenance-log"] });

  const viewAttachment = (id: number) => {
    void api.getMaintenanceLogAttachmentFile({ id }).then((r) => {
      if (r.url) window.open(r.url, "_blank");
      else setBanner("That attachment has no file — it's a label-only note on the entry.");
    });
  };

  return (
    <Section title={tt(lang, "money.maintenanceLogTitle")} ariaLabel="Maintenance log">
      <p className="text-sm text-[var(--dim)]">
        Every service and repair on your truck, in one record — what was done, where, what it cost, and the receipt or paperwork filed on the entry. Log a <strong className="text-[var(--text)]">scheduled service</strong> or the <strong className="text-[var(--text)]">repair that came up</strong>, with the parts used — and on an oil change, the oil itself. Any entry prints as a <strong className="text-[var(--text)]">Maintenance Sheet</strong>: the clean one-page record you send your carrier when they ask for maintenance paper. The countdown above says when the next service comes due; this log is the proof of the ones already done. Name your truck in <strong className="text-[var(--text)]">Settings → Truck → My Truck</strong> and this record — and its download — carries that truck's name.
      </p>
      {truckLine && <p className="mt-2 text-sm font-bold">🚛 {truckLine}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
          Total logged cost: <strong className="font-condensed text-lg">{money(total)}</strong> · {entries.length} entr{entries.length === 1 ? "y" : "ies"}
        </span>
        <button
          type="button"
          className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold"
          aria-label="Download truck record — truck identity, specs, and the full maintenance log as a spreadsheet"
          onClick={() => {
            void api.exportTruckRecord({})
              .then((r) => {
                downloadTextFile("stonemiles-truck-record.csv", r.csv, "text/csv");
                setBanner(`Truck record downloaded: stonemiles-truck-record.csv — your truck's identity and specs over the full maintenance log (${r.entryCount} entries, ${money(r.totalCost)} total).`);
              })
              .catch(() => setBanner("Couldn't build the truck record — try again."));
          }}
        >
          ⬇ Download truck record
        </button>
        <button
          type="button"
          className={smallBtn}
          aria-label="Download the printable text version of the truck record"
          onClick={() => {
            void api.exportTruckRecord({})
              .then((r) => {
                downloadTextFile("stonemiles-truck-record.txt", r.text);
                setBanner("Printable truck record downloaded: stonemiles-truck-record.txt.");
              })
              .catch(() => setBanner("Couldn't build the truck record — try again."));
          }}
        >
          Printable version
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {entries.map((e) => (
          <div key={e.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{maintenanceLogCategoryLabel(e.category)} — {e.description}</span>
              <span className="shrink-0 font-condensed text-lg font-bold">{money(e.cost)}</span>
            </div>
            {e.status === "draft" && (
              <p className="mt-1 rounded-lg bg-amber-900/40 px-2 py-1 text-xs font-semibold text-amber-200" role="status">
                📝 Draft from DVIR{e.dvirId != null ? ` #${e.dvirId}` : ""} — check it, fill in the shop and cost, then Edit → Save to confirm it. It stays an open defect until you mark it Closed below.
              </p>
            )}
            {e.status === "closed" && (
              <p className="mt-1 text-xs font-semibold text-emerald-300">✅ Closed — work done{e.dvirId != null ? "; the DVIR defect is cleared" : ""}.</p>
            )}
            <div className="mt-0.5 text-xs text-[var(--dim)]">
              {new Date(e.performedAt).toLocaleDateString()}
              {` · ${e.kind === "repair" ? "🔧 Repair — unscheduled fix" : "🗓️ Scheduled service"}`}
              {e.odometer != null ? ` · ${e.odometer.toLocaleString()} mi` : ""}
              {e.shop ? ` · ${e.shop}` : ""}
              {e.nextDueMiles != null ? ` · next due ${e.nextDueMiles.toLocaleString()} mi` : ""}
              {e.nextDueAt ? ` · next due ${new Date(e.nextDueAt).toLocaleDateString()}` : ""}
            </div>
            {(e.oilBrand || e.oilWeight) && (
              <p className="mt-1 text-xs">🛢️ Oil: {[e.oilBrand, e.oilWeight].filter(Boolean).join(" ")}</p>
            )}
            {e.parts.length > 0 && (
              <p className="mt-1 text-xs">Parts: {e.parts.map((p) => `${p.name}${p.partNumber ? ` (#${p.partNumber})` : ""}`).join(" · ")}</p>
            )}
            {e.notes && <p className="mt-1 text-xs">{e.notes}</p>}
            {e.attachments.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {e.attachments.map((a) => (
                  <span key={a.id} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface)] px-2 py-1 text-xs font-semibold">
                    📎 {a.label}
                    {a.hasFile && (
                      <button type="button" className="underline" aria-label={`Download ${a.label}`} onClick={() => viewAttachment(a.id)}>Download</button>
                    )}
                    <button
                      type="button"
                      className="underline"
                      aria-label={`Remove attachment ${a.label}`}
                      onClick={() => void api.deleteMaintenanceLogAttachment({ id: a.id }).then(() => { setBanner("Attachment removed."); invalidate(); }).catch(() => setBanner("Couldn't remove that attachment — try again."))}
                    >
                      Remove
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={smallBtn}
                aria-label={`Edit log entry ${e.description}`}
                onClick={() => {
                  setEditId(e.id);
                  setForm({
                    performedAt: e.performedAt.slice(0, 10),
                    odometer: e.odometer != null ? String(e.odometer) : "",
                    category: (MAINTENANCE_LOG_CATEGORIES.some((c) => c.key === e.category) ? e.category : "other") as MaintenanceLogCategory,
                    kind: e.kind === "repair" ? "repair" : "service",
                    description: e.description,
                    shop: e.shop ?? "",
                    cost: String(e.cost),
                    parts: e.parts.map((p) => ({ name: p.name, partNumber: p.partNumber ?? "" })),
                    oilBrand: e.oilBrand ?? "",
                    oilWeight: e.oilWeight ?? "",
                    nextDueMiles: e.nextDueMiles != null ? String(e.nextDueMiles) : "",
                    nextDueAt: e.nextDueAt ? e.nextDueAt.slice(0, 10) : "",
                    notes: e.notes ?? "",
                  });
                }}
              >
                ✏️ Edit
              </button>
              <button
                type="button"
                className={smallBtn}
                aria-label={`Attach a receipt or paperwork to ${e.description}`}
                onClick={() => { setAttachFor(attachFor === e.id ? null : e.id); setAttachLabel("Receipt"); setAttachFile(null); }}
              >
                📎 Attach receipt / paperwork
              </button>
              <button
                type="button"
                className={smallBtn}
                aria-label={`Download the maintenance sheet for ${e.description} — the one-page PDF record to send your carrier`}
                onClick={() => {
                  void api.getLibraryDocument({ ref: `maintenance-sheet:${e.id}` })
                    .then((doc) => {
                      if (!doc.ok || !doc.dataBase64 || !doc.filename) { setBanner(doc.error ?? "Couldn't build that maintenance sheet — try again."); return; }
                      savePdfBase64(doc.filename, doc.dataBase64);
                      setBanner(`Maintenance sheet downloaded: ${doc.filename} — the carrier-sendable record for this ${e.kind === "repair" ? "repair" : "service"}.`);
                    })
                    .catch(() => setBanner("Couldn't build that maintenance sheet — try again."));
                }}
              >
                📄 Maintenance sheet (PDF)
              </button>
              <button
                type="button"
                className={smallBtn}
                aria-label={`Download the maintenance sheet for ${e.description} as plain text`}
                onClick={() => {
                  void api.exportMaintenanceSheet({ id: e.id })
                    .then((r) => { downloadTextFile(r.filename, r.text); setBanner(`Maintenance sheet downloaded: ${r.filename}.`); })
                    .catch(() => setBanner("Couldn't build that maintenance sheet — try again."));
                }}
              >
                Sheet (.txt)
              </button>
              {e.status !== "closed" ? (
                <button
                  type="button"
                  className={smallBtn}
                  aria-label={`Mark log entry ${e.description} closed — work done`}
                  onClick={() => {
                    if (e.dvirId != null) {
                      // DVIR-linked: the close needs the repair
                      // certification first — open the cert form.
                      setCertFor(certFor === e.id ? null : e.id);
                      return;
                    }
                    void api.setMaintenanceLogEntryStatus({ id: e.id, status: "closed" }).then((r) => { if (!r.ok) { setBanner(r.error ?? "Couldn't close that entry — try again."); return; } setBanner("Entry closed."); invalidate(); void queryClient.invalidateQueries({ queryKey: ["dvir-open-defects"] }); }).catch(() => setBanner("Couldn't close that entry — try again."));
                  }}
                >
                  ✅ Mark closed
                </button>
              ) : (
                <button
                  type="button"
                  className={smallBtn}
                  aria-label={`Reopen log entry ${e.description}`}
                  onClick={() => void api.setMaintenanceLogEntryStatus({ id: e.id, status: "logged" }).then((r) => { if (!r.ok) { setBanner(r.error ?? "Couldn't reopen that entry — try again."); return; } setBanner("Entry reopened."); invalidate(); void queryClient.invalidateQueries({ queryKey: ["dvir-open-defects"] }); }).catch(() => setBanner("Couldn't reopen that entry — try again."))}
                >
                  ↩️ Reopen
                </button>
              )}
              <button
                type="button"
                className={smallBtn}
                aria-label={`Delete log entry ${e.description}`}
                onClick={() => void api.deleteMaintenanceLogEntry({ id: e.id }).then(() => { setBanner("Log entry deleted."); if (editId === e.id) { setEditId(null); setForm(EMPTY_LOG_FORM); } invalidate(); }).catch(() => setBanner("Couldn't delete that entry — try again."))}
              >
                Delete
              </button>
            </div>
            {certFor === e.id && e.status !== "closed" && (
              <div className="mt-2 border-t border-[var(--border)] pt-2">
                <p className="text-sm leading-relaxed">
                  This entry clears a <strong>DVIR defect</strong>. Closing it certifies the repair
                  (49 CFR 396.11(a)(2)) — the certification seals onto the DVIR record and shows on the
                  next pre-trip review and the DOT packet.
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[160px] flex-1">
                    <label className={labelCls} htmlFor={`ml-cert-name-${e.id}`}>Certified by (name)</label>
                    <input id={`ml-cert-name-${e.id}`} className={inputCls} value={certName} aria-label="Name of the person certifying the repair" placeholder="e.g. the mechanic or carrier rep" onChange={(ev) => setCertName(ev.target.value)} />
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <label className={labelCls} htmlFor={`ml-cert-det-${e.id}`}>Determination</label>
                    <select id={`ml-cert-det-${e.id}`} className={inputCls} value={certDetermination} aria-label="Repair determination — repaired, or repair not necessary" onChange={(ev) => setCertDetermination(ev.target.value === "repair_not_necessary" ? "repair_not_necessary" : "repaired")}>
                      <option value="repaired">Repaired</option>
                      <option value="repair_not_necessary">Repair not necessary</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className={smallBtn}
                    aria-label={`Close ${e.description} with the repair certification`}
                    onClick={() => {
                      if (!certName.trim()) {
                        setBanner("Type who certifies the repair first — the certification needs a name.");
                        return;
                      }
                      void api
                        .setMaintenanceLogEntryStatus({ id: e.id, status: "closed", certifiedBy: certName.trim(), repairDetermination: certDetermination })
                        .then((r) => {
                          if (!r.ok) {
                            setBanner(r.error ?? "Couldn't close that entry — try again.");
                            return;
                          }
                          setBanner("Closed — the DVIR defect is cleared and the repair certification is sealed on the DVIR.");
                          setCertFor(null);
                          setCertName("");
                          invalidate();
                          void queryClient.invalidateQueries({ queryKey: ["dvir-open-defects"] });
                          void queryClient.invalidateQueries({ queryKey: ["dvirs"] });
                        })
                        .catch(() => setBanner("Couldn't close that entry — try again."));
                    }}
                  >
                    ✍️ Close with certification
                  </button>
                </div>
              </div>
            )}
            {attachFor === e.id && (
              <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-2">
                <div className="min-w-[140px] flex-1">
                  <label className={labelCls} htmlFor={`ml-att-label-${e.id}`}>Paperwork label</label>
                  <input id={`ml-att-label-${e.id}`} className={inputCls} value={attachLabel} aria-label="Attachment label" placeholder="Receipt, invoice, DOT form…" onChange={(ev) => setAttachLabel(ev.target.value)} />
                </div>
                <label className="btn-press cursor-pointer rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 text-sm font-bold">
                  📎 Choose file
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    className="hidden"
                    aria-label="Attach the receipt or paperwork file"
                    onChange={(ev) => {
                      const f = ev.target.files?.[0];
                      ev.target.value = "";
                      if (!f) return;
                      if (f.type === "image/jpeg" || f.type === "image/png" || f.type === "application/pdf") {
                        void fileToBase64(f)
                          .then((enc) => setAttachFile({ base64: enc.dataBase64, mime: f.type }))
                          .catch(() => setBanner("That file couldn't be read — try a different file."));
                      } else setBanner("Attach a JPEG, PNG, or PDF.");
                    }}
                  />
                </label>
                {attachFile && <span className="pb-2.5 text-xs font-semibold text-emerald-300">File attached ✓</span>}
                <button
                  type="button"
                  disabled={busy || !attachLabel.trim()}
                  className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
                  aria-label="Save this attachment to the log entry"
                  onClick={() => {
                    setBusy(true);
                    void api.addMaintenanceLogAttachment({ entryId: e.id, label: attachLabel.trim(), dataBase64: attachFile?.base64 ?? null, mime: attachFile?.mime ?? null })
                      .then((r) => {
                        if (r.error) { setBanner(r.error); return; }
                        setBanner("Paperwork filed on the entry — it downloads from here any time.");
                        setAttachFor(null);
                        setAttachFile(null);
                        invalidate();
                      })
                      .catch(() => setBanner("Couldn't attach that file — try again."))
                      .finally(() => setBusy(false));
                  }}
                >
                  {busy ? "Saving…" : "Save attachment"}
                </button>
                {!attachLabel.trim() && (
                  <p className="w-full text-xs text-[var(--dim)]">Give the attachment a label to save it.</p>
                )}
              </div>
            )}
          </div>
        ))}
        {entries.length === 0 && !q.isLoading && <p className="text-xs text-[var(--dim)]">Nothing logged yet — add the first service or repair below and this becomes the truck's record.</p>}
      </div>
      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <p className="text-sm font-bold">{editId != null ? "Edit log entry" : "Add a log entry"}</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls} htmlFor="ml-date">Date</label>
            <input id="ml-date" type="date" className={inputCls} value={form.performedAt} aria-label="Date of service or repair" onChange={(e) => set({ performedAt: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-odo">Odometer (mi)</label>
            <input id="ml-odo" type="number" inputMode="decimal" className={inputCls} value={form.odometer} aria-label="Odometer at this service" placeholder="e.g. 512400" onChange={(e) => set({ odometer: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-cat">Category</label>
            <select id="ml-cat" className={inputCls} value={form.category} aria-label="Maintenance category" onChange={(e) => set({ category: e.target.value as MaintenanceLogCategory })}>
              {MAINTENANCE_LOG_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-kind">Kind of work</label>
            <select id="ml-kind" className={inputCls} value={form.kind} aria-label="Kind of work — a scheduled service, or a repair that came up" onChange={(e) => set({ kind: e.target.value === "repair" ? "repair" : "service" })}>
              <option value="service">🗓️ Scheduled service / PM</option>
              <option value="repair">🔧 Repair — a fix that came up</option>
            </select>
          </div>
          {form.category === "oil" && (
            <>
              <div>
                <label className={labelCls} htmlFor="ml-oil-brand">Oil brand</label>
                <input id="ml-oil-brand" className={inputCls} value={form.oilBrand} aria-label="Oil brand" placeholder="e.g. Shell Rotella T5" onChange={(e) => set({ oilBrand: e.target.value })} />
              </div>
              <div>
                <label className={labelCls} htmlFor="ml-oil-weight">Oil weight</label>
                <input id="ml-oil-weight" className={inputCls} value={form.oilWeight} aria-label="Oil weight" placeholder="e.g. 10W-30" onChange={(e) => set({ oilWeight: e.target.value })} />
              </div>
            </>
          )}
          <div>
            <label className={labelCls} htmlFor="ml-cost">Cost ($)</label>
            <input id="ml-cost" type="number" inputMode="decimal" step="0.01" className={inputCls} value={form.cost} aria-label="Cost in dollars" placeholder="0.00" onChange={(e) => set({ cost: e.target.value })} />
          </div>
          <div className="col-span-2">
            <label className={labelCls} htmlFor="ml-desc">What was done</label>
            <input id="ml-desc" className={inputCls} value={form.description} aria-label="Description of the work" placeholder="e.g. Oil + both filters, Rotella 15W-40" onChange={(e) => set({ description: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-shop">Shop / vendor</label>
            <input id="ml-shop" className={inputCls} value={form.shop} aria-label="Shop or vendor" placeholder="e.g. Speedco, Mobile AL" onChange={(e) => set({ shop: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-notes">Notes</label>
            <input id="ml-notes" className={inputCls} value={form.notes} aria-label="Notes on this entry" placeholder="Optional" onChange={(e) => set({ notes: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-due-mi">Next due (mi)</label>
            <input id="ml-due-mi" type="number" inputMode="decimal" className={inputCls} value={form.nextDueMiles} aria-label="Odometer when this is next due" placeholder="Optional" onChange={(e) => set({ nextDueMiles: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ml-due-date">Next due (date)</label>
            <input id="ml-due-date" type="date" className={inputCls} value={form.nextDueAt} aria-label="Date when this is next due" onChange={(e) => set({ nextDueAt: e.target.value })} />
          </div>
        </div>
        <div className="mt-2">
          <span className={labelCls}>Parts used</span>
          {form.parts.map((p, i) => (
            <div key={i} className="mt-1.5 flex flex-wrap items-center gap-2">
              <input className={`${inputCls} min-w-[150px] flex-1`} value={p.name} aria-label={`Part ${i + 1} name`} placeholder="Part — e.g. Oil filter" onChange={(e) => set({ parts: form.parts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <input className={`${inputCls} min-w-[120px] flex-1`} value={p.partNumber} aria-label={`Part ${i + 1} part number`} placeholder="Part # — e.g. LF16233" onChange={(e) => set({ parts: form.parts.map((x, j) => (j === i ? { ...x, partNumber: e.target.value } : x)) })} />
              <button type="button" className={smallBtn} aria-label={`Remove part ${i + 1}`} onClick={() => set({ parts: form.parts.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className={`${smallBtn} mt-1.5`} aria-label="Add a part used in this work" onClick={() => set({ parts: [...form.parts, { name: "", partNumber: "" }] })}>
            + Add a part
          </button>
          <p className="mt-1 text-xs text-[var(--dim)]">The parts print on the maintenance sheet by name and number — the record a carrier or a warranty desk asks for.</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !form.description.trim()}
            className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
            aria-label={editId != null ? "Save the edited log entry" : "Add this entry to the maintenance log"}
            onClick={() => {
              setBusy(true);
              void api.saveMaintenanceLogEntry({
                id: editId,
                performedAt: form.performedAt ? new Date(form.performedAt + "T12:00:00").toISOString() : new Date().toISOString(),
                odometer: form.odometer.trim() === "" ? null : parseFloat(form.odometer),
                category: form.category,
                kind: form.kind,
                description: form.description.trim(),
                shop: form.shop.trim() || null,
                cost: form.cost.trim() === "" ? 0 : parseFloat(form.cost) || 0,
                parts: form.parts.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), partNumber: p.partNumber.trim() || null })),
                oilBrand: form.category === "oil" ? form.oilBrand.trim() || null : null,
                oilWeight: form.category === "oil" ? form.oilWeight.trim() || null : null,
                nextDueMiles: form.nextDueMiles.trim() === "" ? null : parseFloat(form.nextDueMiles),
                nextDueAt: form.nextDueAt ? new Date(form.nextDueAt + "T12:00:00").toISOString() : null,
                notes: form.notes.trim() || null,
              })
                .then(() => {
                  setBanner(editId != null ? "Log entry updated & sealed." : "Logged & sealed — the truck's record grows.");
                  setEditId(null);
                  setForm(EMPTY_LOG_FORM);
                  invalidate();
                  void queryClient.invalidateQueries({ queryKey: ["maintenance"] });
                })
                .catch(() => setBanner("Couldn't save that entry — try again."))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Saving…" : editId != null ? "Save entry" : "Add to log"}
          </button>
          {editId != null && (
            <button type="button" className={smallBtn} aria-label="Cancel editing this log entry" onClick={() => { setEditId(null); setForm(EMPTY_LOG_FORM); }}>Cancel edit</button>
          )}
        </div>
      </div>
      <FleetMaintenanceList />
    </Section>
  );
}

// Fleet maintenance (Maintenance Sheet, 2026-11-24): the owner +
// dispatch seats of a company see the maintenance records their
// drivers published for the fleet's trucks — the share-up copies,
// never the drivers' private logs — filterable per truck. A driver
// seat (or a solo driver) gets isFleetViewer false from the server
// and this renders nothing at all.
function FleetMaintenanceList() {
  const q = useQuery({ queryKey: ["fleet-maintenance"], queryFn: () => api.listFleetMaintenance({}) });
  const [truckKey, setTruckKey] = useState<string>("all");
  if (!q.data?.isFleetViewer) return null;
  const trucks = q.data.trucks;
  const records = truckKey === "all" ? q.data.records : q.data.records.filter((r) => `${r.driverUsername}::${r.truckUnit ?? ""}` === truckKey);
  const fleetTotal = records.reduce((s, r) => s + r.cost, 0);
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-3">
      <p className="text-sm font-bold">🏢 Fleet maintenance{q.data.companyName ? ` — ${q.data.companyName}` : ""}</p>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Every service and repair your drivers log on the fleet's trucks lands here as they save it — the same record each entry's maintenance sheet prints. Pick a truck to see just its record.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select className={inputCls} style={{ maxWidth: 320 }} value={truckKey} aria-label="Filter fleet maintenance by truck" onChange={(e) => setTruckKey(e.target.value)}>
          <option value="all">All trucks ({trucks.length})</option>
          {trucks.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label ?? "Truck"} {t.unit ? `· Unit ${t.unit}` : ""} — @{t.driverUsername}
            </option>
          ))}
        </select>
        <span className="rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
          {records.length} record{records.length === 1 ? "" : "s"} · <strong className="font-condensed text-lg">{money(fleetTotal)}</strong> logged
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {records.map((r) => (
          <div key={r.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{maintenanceLogCategoryLabel(r.category)} — {r.description}</span>
              <span className="shrink-0 font-condensed text-lg font-bold">{money(r.cost)}</span>
            </div>
            <div className="mt-0.5 text-xs text-[var(--dim)]">
              {new Date(r.performedAt).toLocaleDateString()}
              {` · ${r.kind === "repair" ? "🔧 Repair — unscheduled fix" : "🗓️ Scheduled service"}`}
              {r.truckLabel ? ` · ${r.truckLabel}` : ""}{r.truckUnit ? ` · Unit ${r.truckUnit}` : ""} · @{r.driverUsername}
              {r.odometer != null ? ` · ${r.odometer.toLocaleString()} mi` : ""}
              {r.shop ? ` · ${r.shop}` : ""}
              {r.nextDueMiles != null ? ` · next due ${r.nextDueMiles.toLocaleString()} mi` : ""}
              {r.nextDueAt ? ` · next due ${new Date(r.nextDueAt).toLocaleDateString()}` : ""}
            </div>
            {(r.oilBrand || r.oilWeight) && (
              <p className="mt-1 text-xs">🛢️ Oil: {[r.oilBrand, r.oilWeight].filter(Boolean).join(" ")}</p>
            )}
            {r.parts.length > 0 && (
              <p className="mt-1 text-xs">Parts: {r.parts.map((p) => `${p.name}${p.partNumber ? ` (#${p.partNumber})` : ""}`).join(" · ")}</p>
            )}
          </div>
        ))}
        {records.length === 0 && <p className="text-xs text-[var(--dim)]">No maintenance published for this truck yet — a record appears here the moment its driver saves a log entry.</p>}
      </div>
    </div>
  );
}

// ---------- 6) Breakdown downtime + cost log ----------------------------------------

export function BreakdownLogPanel({ setBanner, onOpenBreakdownHelp, onOpenParking, lang = "en" }: { setBanner: Banner; onOpenBreakdownHelp?: () => void; onOpenParking?: () => void; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["breakdown-logs"], queryFn: () => api.listBreakdownLogs({ limit: 50 }) });
  const logs = q.data?.logs ?? [];
  const open = logs.find((l) => l.endedAt == null) ?? null;
  const [loc, setLoc] = useState("");
  const [what, setWhat] = useState("");
  const [costLabel, setCostLabel] = useState("");
  const [costAmt, setCostAmt] = useState("");
  const [busy, setBusy] = useState(false);
  const openTotals = open ? breakdownTotals({ startedAtMs: Date.parse(open.startedAt), endedAtMs: null, costs: open.costs, nowMs: Date.now() }) : null;

  return (
    <Section title={tt(lang, "money.breakdownTitle")} ariaLabel="Breakdown downtime and cost log">
      <p className="text-sm text-[var(--dim)]">
        When the truck goes down, two things matter later: <strong className="text-[var(--text)]">how long</strong> and <strong className="text-[var(--text)]">what it cost</strong> — warranty and claim paperwork runs on exactly that. For help right now, the Drive screen's Breakdown button finds the nearest repair shops, tow services, and safe parking from the same map data the app already uses, with your coordinates big enough to read to a dispatcher. This log <strong className="text-[var(--text)]">logs and locates — it does not dispatch or pay anyone</strong>.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {onOpenBreakdownHelp && (
          <button type="button" className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold" aria-label="Open breakdown help — nearest repair, towing, and my coordinates" onClick={onOpenBreakdownHelp}>
            🔧 Breakdown help — repair, tow, my coordinates
          </button>
        )}
        {onOpenParking && (
          <button type="button" className={smallBtn} aria-label="Open the parking planner for safe parking" onClick={onOpenParking}>
            🅿️ Safe parking
          </button>
        )}
      </div>
      {!open && (
        <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls} htmlFor="bd-loc">Where are you?</label>
              <input id="bd-loc" className={inputCls} value={loc} aria-label="Breakdown location" placeholder="I-10 mile 85, rest area, city…" onChange={(e) => setLoc(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls} htmlFor="bd-what">What happened?</label>
              <input id="bd-what" className={inputCls} value={what} aria-label="What happened in this breakdown" placeholder="Blown steer tire, air leak, won't start…" onChange={(e) => setWhat(e.target.value)} />
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            className="btn-press mt-2 rounded-xl bg-red-900/60 px-4 py-2.5 font-bold text-red-100 disabled:opacity-50"
            aria-label="Start a breakdown log — the truck is down now"
            onClick={() => {
              setBusy(true);
              void api
                .startBreakdownLog({ locationNote: loc.trim() || null, note: what.trim() || null, startedAt: new Date().toISOString() })
                .then((r) => {
                  setBanner(r.alreadyOpenId != null ? "A breakdown log is already open — the clock is running on that one." : "Breakdown log opened & sealed — the downtime clock is running. Add costs as they land.");
                  setLoc("");
                  setWhat("");
                  void queryClient.invalidateQueries({ queryKey: ["breakdown-logs"] });
                })
                .catch(() => setBanner("Couldn't open the breakdown log — try again."))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Opening…" : "🚨 Truck is down — start the log"}
          </button>
        </div>
      )}
      {open && openTotals && (
        <div className="mt-3 rounded-xl border border-red-300/30 bg-red-900/20 px-3 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <strong>⏱️ Truck down since {new Date(open.startedAt).toLocaleString()}</strong>
            <span className="font-condensed text-xl font-bold">{openTotals.downtimeHours.toFixed(1)}h · {money(openTotals.totalCost)}</span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--dim)]">{open.locationNote ?? ""}{open.locationNote && open.note ? " · " : ""}{open.note ?? ""}</p>
          {open.costs.length > 0 && (
            <div className="mt-1.5 space-y-0.5 text-sm">
              {open.costs.map((c, i) => (
                <div key={i} className="flex justify-between gap-2"><span>{c.label}</span><span>{money(c.amount)}</span></div>
              ))}
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls} htmlFor="bd-cost-label">Cost — what for</label>
              <input id="bd-cost-label" className={inputCls} value={costLabel} aria-label="Breakdown cost description" placeholder="Tow, tire, repair, hotel…" onChange={(e) => setCostLabel(e.target.value)} />
            </div>
            <div>
              <label className={labelCls} htmlFor="bd-cost-amt">Cost — amount ($)</label>
              <input id="bd-cost-amt" type="number" inputMode="decimal" className={inputCls} value={costAmt} aria-label="Breakdown cost amount in dollars" onChange={(e) => setCostAmt(e.target.value)} />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !costLabel.trim() || !(parseFloat(costAmt) > 0)}
              className={`${smallBtn} disabled:opacity-50`}
              aria-label="Add this cost to the open breakdown log"
              onClick={() => {
                setBusy(true);
                void api
                  .addBreakdownCost({ id: open.id, label: costLabel.trim(), amount: parseFloat(costAmt) })
                  .then(() => {
                    setCostLabel("");
                    setCostAmt("");
                    void queryClient.invalidateQueries({ queryKey: ["breakdown-logs"] });
                  })
                  .catch(() => setBanner("Couldn't add that cost — try again."))
                  .finally(() => setBusy(false));
              }}
            >
              ➕ Add cost
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn-neon btn-press rounded-xl px-4 py-2.5 font-bold disabled:opacity-50"
              aria-label="Close the breakdown log — I'm rolling again"
              onClick={() => {
                setBusy(true);
                void api
                  .finishBreakdownLog({ id: open.id, endedAt: new Date().toISOString() })
                  .then((r) => {
                    setBanner(`Breakdown log closed & sealed — ${r.downtimeHours.toFixed(1)} hours down. The record exports below for warranty / claim paperwork.`);
                    void queryClient.invalidateQueries({ queryKey: ["breakdown-logs"] });
                  })
                  .catch(() => setBanner("Couldn't close the log — try again."))
                  .finally(() => setBusy(false));
              }}
            >
              ✓ I'm rolling again — close the log
            </button>
          </div>
        </div>
      )}
      <div className="mt-3 space-y-2">
        {logs.filter((l) => l.endedAt != null).slice(0, 6).map((l) => {
          const t = breakdownTotals({ startedAtMs: Date.parse(l.startedAt), endedAtMs: l.endedAt ? Date.parse(l.endedAt) : null, costs: l.costs, nowMs: Date.now() });
          return (
            <div key={l.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <strong>{new Date(l.startedAt).toLocaleDateString()} · {l.note ?? "Breakdown"}</strong>
                <span className="shrink-0 font-condensed text-lg font-bold">{t.downtimeHours.toFixed(1)}h · {money(t.totalCost)}</span>
              </div>
              <p className="text-xs text-[var(--dim)]">{l.locationNote ?? ""} · {l.costs.length} cost {l.costs.length === 1 ? "entry" : "entries"} · sealed ✓</p>
              <XBar label={`Breakdown #${l.id} record`} filename={`stonemiles-breakdown-${l.id}.txt`} setBanner={setBanner} resolve={async () => (await api.exportBreakdownLog({ id: l.id })).text} />
            </div>
          );
        })}
        {logs.length === 0 && !q.isLoading && <p className="text-xs text-[var(--dim)]">No breakdowns logged — good. When one happens, the log you keep here is the paperwork.</p>}
      </div>
    </Section>
  );
}

// ---------- Hub -------------------------------------------------------------------

/** Detention timer (migration 0122): the sealed dock clock. ARRIVE
 *  opens a record against a load (or standalone at a stop), DONE
 *  seals it. Everything renders as TIME — the proof a driver sends a
 *  broker shows appointment/arrival/departure and the wait, never a
 *  rate: the driver's own agreement prices the time. */
export function DetentionPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["detention"], queryFn: () => api.listDetention({ limit: 30 }) });
  const loadsQ = useQuery({ queryKey: ["loads"], queryFn: () => api.listLoads({ limit: 50 }) });
  // Detention collection (Wave 2 item 5): claim packs + lifecycle,
  // and per-facility stats from the driver's own sealed records.
  const facQ = useQuery({ queryKey: ["facility-detention-stats"], queryFn: () => api.getFacilityDetentionStats({}) });
  const [claimBusyId, setClaimBusyId] = useState<number | null>(null);
  const [termsDraft, setTermsDraft] = useState<Record<number, string>>({});
  const [sendDraft, setSendDraft] = useState<Record<number, string>>({});
  const invalidateClaim = () => {
    void queryClient.invalidateQueries({ queryKey: ["detention"] });
    void queryClient.invalidateQueries({ queryKey: ["facility-detention-stats"] });
  };
  const buildClaimPack = (id: number) => {
    setClaimBusyId(id);
    void api.getDetentionClaimPack({ id })
      .then((r) => {
        if (r.ok && r.text && r.filename) {
          downloadTextFile(r.filename, r.text);
          setBanner(r.amountCents != null
            ? "Claim pack built and downloaded — priced from the detention terms you recorded on the load."
            : "Claim pack built and downloaded — time facts only; no detention terms are recorded on this load, so the amount line is blank for you to complete.");
          invalidateClaim();
        } else {
          setBanner(r.error ?? "The claim pack couldn't be built.");
        }
      })
      .catch(() => setBanner("The claim pack couldn't be built — try again."))
      .finally(() => setClaimBusyId(null));
  };
  const downloadClaimPdf = (id: number) => {
    setClaimBusyId(id);
    void api.getLibraryDocument({ ref: `detention-claim:${id}` })
      .then((r) => {
        if (r.ok && r.dataBase64 && r.filename) savePdfBase64(r.filename, r.dataBase64);
        else setBanner(r.error ?? "The claim pack PDF couldn't be built.");
      })
      .catch(() => setBanner("The claim pack PDF couldn't be built — try again."))
      .finally(() => setClaimBusyId(null));
  };
  const sendClaimPack = (id: number) => {
    setClaimBusyId(id);
    const toEmail = (sendDraft[id] ?? "").trim();
    void api.sendDetentionClaimPack({ id, ...(toEmail ? { toEmail } : {}) })
      .then((r) => {
        if (r.ok && r.sendStatus === "sent") setBanner(`Claim pack emailed to ${r.recipient ?? "the address on file"} — the claim now reads Sent.`);
        else if (r.ok) setBanner("Email isn't set up on this account yet — the send is queued in your Library outbox, and the claim stays at Pack built until the mail actually goes out.");
        else setBanner(r.error ?? "The claim pack couldn't be sent.");
        invalidateClaim();
      })
      .catch(() => setBanner("The claim pack couldn't be sent — try again."))
      .finally(() => setClaimBusyId(null));
  };
  const moveClaim = (id: number, status: "acknowledged" | "paid" | "disputed") => {
    setClaimBusyId(id);
    void api.setDetentionClaimStatus({ id, status })
      .then((r) => {
        setBanner(r.ok ? `Claim marked ${status}.` : (r.error ?? "That claim move isn't allowed from here."));
        invalidateClaim();
      })
      .catch(() => setBanner("The claim couldn't be updated — try again."))
      .finally(() => setClaimBusyId(null));
  };
  const saveTerms = (loadId: number) => {
    const raw = (termsDraft[loadId] ?? "").trim();
    const rate = raw === "" ? null : Number(raw);
    if (rate != null && (!Number.isFinite(rate) || rate < 0)) {
      setBanner("Detention terms are a per-hour figure — numbers only, like 65.");
      return;
    }
    setClaimBusyId(-loadId);
    void api.setLoadDetentionTerms({ loadId, ratePerHour: rate })
      .then((r) => {
        setBanner(r.ok ? (rate != null ? `Detention terms saved on the load — $${rate.toFixed(2)}/hr, your recorded terms.` : "Detention terms cleared from the load.") : (r.error ?? "The terms couldn't be saved."));
        invalidateClaim();
      })
      .catch(() => setBanner("The terms couldn't be saved — try again."))
      .finally(() => setClaimBusyId(null));
  };
  const CLAIM_LABEL: Record<string, string> = {
    none: "No claim yet",
    generated: "Pack built",
    sent: "Sent",
    acknowledged: "Acknowledged",
    paid: "Paid",
    disputed: "Disputed",
  };
  const records = q.data?.records ?? [];
  const open = records.filter((r) => r.departedAt == null);
  const [site, setSite] = useState<"pickup" | "delivery" | "stop">("delivery");
  const [loadSel, setLoadSel] = useState("");
  const [place, setPlace] = useState("");
  const [grace, setGrace] = useState("120");
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (open.length === 0) return;
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, [open.length]);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["detention"] });
  const fmtDur = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  };
  const gps = (): Promise<{ lat: number | null; lon: number | null }> =>
    new Promise((resolve) => {
      if (!("geolocation" in navigator)) { resolve({ lat: null, lon: null }); return; }
      const timer = setTimeout(() => resolve({ lat: null, lon: null }), 2000);
      navigator.geolocation.getCurrentPosition(
        (pos) => { clearTimeout(timer); resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }); },
        () => { clearTimeout(timer); resolve({ lat: null, lon: null }); },
        { timeout: 2000, maximumAge: 60000 },
      );
    });
  const start = () => {
    setBusy(true);
    void gps().then(({ lat, lon }) =>
      api.startDetention({
        loadId: loadSel ? parseInt(loadSel, 10) : null,
        site,
        placeLabel: place.trim() || null,
        graceMinutes: Math.min(720, Math.max(0, parseInt(grace, 10) || 120)),
        apptAt: null,
        lat,
        lon,
      }),
    ).then((r) => {
      setBanner(r.alreadyOpen
        ? "That clock is already running — the first ARRIVE tap stands."
        : `Detention clock running — arrived ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Free time: ${fmtDur(r.graceMinutes)}${r.apptAt ? ` · appointment ${new Date(r.apptAt).toLocaleString()}` : ""}. Tap DONE when the dock releases you.`);
      setPlace("");
      invalidate();
    }).catch(() => setBanner("Couldn't start the detention clock — try again."))
      .finally(() => setBusy(false));
  };
  const end = (id: number) => {
    setBusy(true);
    void gps().then(({ lat, lon }) => api.endDetention({ id, lat, lon }))
      .then((r) => {
        setBanner(`Clock sealed — total wait ${fmtDur(r.waitMinutes)}, ${fmtDur(r.billableMinutes)} past the free time. The proof is in the record below; it shows time and place only.`);
        invalidate();
      })
      .catch(() => setBanner("Couldn't stop the clock — try again."))
      .finally(() => setBusy(false));
  };
  const proof = (id: number) => {
    void api.getDetentionProof({ id })
      .then((r) => downloadTextFile(r.filename, r.text))
      .catch(() => setBanner("That proof isn't ready — the clock seals when you tap DONE."));
  };
  return (
    <Section title={tt(lang, "money.detentionTitle")} ariaLabel="Detention timer — sealed dock clock">
      <p className="text-sm text-[var(--dim)]">
        Tap <strong className="text-[var(--text)]">ARRIVE</strong> at the gate and <strong className="text-[var(--text)]">DONE</strong> when the dock releases you — both stamps seal into the record with the appointment and your free time. The shareable proof shows times and place only, never a rate: your agreement prices the time, this proves it.
      </p>
      {open.map((r) => (
        <div key={r.id} className="mt-3 rounded-xl bg-amber-900/40 px-3 py-3" role="status">
          <p className="text-sm font-bold text-amber-200">⏱️ Clock running — {r.site === "pickup" ? "Pickup" : r.site === "delivery" ? "Delivery" : "Stop"}{r.placeLabel ? ` · ${r.placeLabel}` : ""}</p>
          <p className="text-xs text-amber-100/80">
            Arrived {new Date(r.arrivedAt).toLocaleString()} · {fmtDur((Date.now() - new Date(r.arrivedAt).getTime()) / 60000)} so far · free time {fmtDur(r.graceMinutes)}{r.apptAt ? ` · appointment ${new Date(r.apptAt).toLocaleString()}` : ""}{r.loadLabel ? ` · ${r.loadLabel}` : ""}
          </p>
          <button type="button" disabled={busy} className="btn-neon btn-press mt-2 w-full rounded-xl py-3 font-bold disabled:opacity-50" aria-label="Done — stop and seal this detention clock" onClick={() => end(r.id)}>
            {busy ? "Sealing…" : "✅ DONE — dock released me, seal the clock"}
          </button>
        </div>
      ))}
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3">
        <div>
          <label className={labelCls} htmlFor="det-site">Site</label>
          <select id="det-site" className={inputCls} value={site} aria-label="Detention site" onChange={(e) => setSite(e.target.value as typeof site)}>
            <option value="delivery">Delivery</option>
            <option value="pickup">Pickup</option>
            <option value="stop">Stop (no load)</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="det-grace">Free time (minutes)</label>
          <input id="det-grace" type="number" inputMode="numeric" min={0} max={720} className={inputCls} value={grace} aria-label="Free or grace time in minutes" onChange={(e) => setGrace(e.target.value)} />
        </div>
        <div>
          <label className={labelCls} htmlFor="det-load">Load (optional)</label>
          <select id="det-load" className={inputCls} value={loadSel} aria-label="Load this clock belongs to" onChange={(e) => setLoadSel(e.target.value)}>
            <option value="">No load — standalone stop</option>
            {(loadsQ.data?.loads ?? []).map((l) => (
              <option key={l.id} value={l.id}>Load #{l.id} · {[l.pickupCity, l.pickupState].filter(Boolean).join(", ") || "?"} → {[l.deliveryCity, l.deliveryState].filter(Boolean).join(", ") || "?"}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="det-place">Place (optional)</label>
          <input id="det-place" className={inputCls} value={place} aria-label="Facility or place label" placeholder="e.g. Dallas, TX — gate 4" onChange={(e) => setPlace(e.target.value)} />
        </div>
      </div>
      <button type="button" disabled={busy} className="btn-neon btn-press mt-2 w-full rounded-xl py-3 font-bold disabled:opacity-50" aria-label="Arrive — start the detention clock" onClick={start}>
        {busy ? "Starting…" : "🅿️ ARRIVE — start the detention clock"}
      </button>
      <div className="mt-3 space-y-1.5">
        {records.filter((r) => r.departedAt != null).slice(0, 8).map((r) => (
          <div key={r.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0">
                <strong>{r.site === "pickup" ? "Pickup" : r.site === "delivery" ? "Delivery" : "Stop"}</strong>{r.placeLabel ? ` · ${r.placeLabel}` : ""}
                <span className="block text-xs text-[var(--dim)]">
                  {new Date(r.arrivedAt).toLocaleString()} → {r.departedAt ? new Date(r.departedAt).toLocaleString() : ""} · wait {r.waitMinutes != null ? fmtDur(r.waitMinutes) : "—"} · past free time {r.billableMinutes != null ? fmtDur(r.billableMinutes) : "—"}{r.loadLabel ? ` · ${r.loadLabel}` : ""}
                </span>
              </span>
              <button type="button" className={`${smallBtn} shrink-0`} aria-label={`Download the detention proof for record ${r.id}`} onClick={() => proof(r.id)}>⬇ Proof</button>
            </div>
            <div className="mt-2 border-t border-[var(--border)] pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Detention claim</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.claimStatus === "paid" ? "bg-emerald-900/60 text-emerald-200" : r.claimStatus === "disputed" ? "bg-red-950/60 text-red-200" : r.claimStatus === "none" ? "bg-[var(--surface)] text-[var(--dim)]" : "bg-amber-900/60 text-amber-200"}`}>
                  {CLAIM_LABEL[r.claimStatus] ?? r.claimStatus}
                </span>
              </div>
              {r.claimStatus === "sent" && r.claimRecipient && (
                <p className="mt-1 text-xs text-[var(--dim)]">Sent to {r.claimRecipient}</p>
              )}
              {r.loadId != null && (
                <div className="mt-1.5">
                  {r.detentionRatePerHour != null ? (
                    <p className="text-xs text-[var(--dim)]">
                      Terms on this load: <strong className="text-[var(--text)]">${r.detentionRatePerHour.toFixed(2)}/hr</strong> — your recorded terms; the claim pack prices from these.
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--dim)]">No detention terms recorded on this load — the claim pack prints time facts only, with the amount blank for you.</p>
                  )}
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      className={`${inputCls} !w-28`}
                      placeholder="$/hr"
                      aria-label={`Detention terms in dollars per hour for load ${r.loadId}`}
                      value={termsDraft[r.loadId] ?? ""}
                      onChange={(e) => setTermsDraft((d) => ({ ...d, [r.loadId!]: e.target.value }))}
                    />
                    <button type="button" className={smallBtn} disabled={claimBusyId === -r.loadId} aria-label={`Save detention terms for load ${r.loadId}`} onClick={() => saveTerms(r.loadId!)}>
                      {r.detentionRatePerHour != null ? "Update terms" : "Save terms"}
                    </button>
                  </div>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {r.claimStatus === "none" && (
                  <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Build the detention claim pack for record ${r.id}`} onClick={() => buildClaimPack(r.id)}>
                    {claimBusyId === r.id ? "Building…" : "🧾 Build claim pack"}
                  </button>
                )}
                {r.claimStatus !== "none" && (
                  <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Download the detention claim pack PDF for record ${r.id}`} onClick={() => downloadClaimPdf(r.id)}>
                    ⬇ Claim pack (PDF)
                  </button>
                )}
                {(r.claimStatus === "sent" || r.claimStatus === "acknowledged") && (
                  <>
                    {r.claimStatus === "sent" && (
                      <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Mark the claim for record ${r.id} acknowledged`} onClick={() => moveClaim(r.id, "acknowledged")}>Mark acknowledged</button>
                    )}
                    <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Mark the claim for record ${r.id} paid`} onClick={() => moveClaim(r.id, "paid")}>Mark paid</button>
                    <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Mark the claim for record ${r.id} disputed`} onClick={() => moveClaim(r.id, "disputed")}>Mark disputed</button>
                  </>
                )}
                {r.claimStatus === "disputed" && (
                  <button type="button" className={smallBtn} disabled={claimBusyId === r.id} aria-label={`Mark the disputed claim for record ${r.id} paid`} onClick={() => moveClaim(r.id, "paid")}>Mark paid</button>
                )}
              </div>
              {r.claimStatus === "generated" && (
                <div className="mt-2">
                  <div className="flex gap-1.5">
                    <input
                      type="email"
                      className={inputCls}
                      placeholder="Broker / factor email (blank = address on file)"
                      aria-label={`Email address to send the claim pack for record ${r.id} to`}
                      value={sendDraft[r.id] ?? ""}
                      onChange={(e) => setSendDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                    />
                    <button type="button" className={`${smallBtn} shrink-0`} disabled={claimBusyId === r.id} aria-label={`Email the claim pack for record ${r.id}`} onClick={() => sendClaimPack(r.id)}>
                      {claimBusyId === r.id ? "Sending…" : "✉️ Email the pack"}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--dim)]">Sends the pack PDF to the broker/factor address on file for the load, or the address you type.</p>
                </div>
              )}
            </div>
          </div>
        ))}
        {records.length === 0 && !q.isLoading && <p className="text-xs text-[var(--dim)]">No detention clocked yet — your first ARRIVE tap starts the record.</p>}
      </div>
      {q.data && q.data.totalBillableMinutes > 0 && (
        <p className="mt-2 text-xs font-semibold text-[var(--dim)]">Total time past free time on sealed visits: {fmtDur(q.data.totalBillableMinutes)} — time only; what it pays is set by your agreement.</p>
      )}
      {(facQ.data?.facilities.length ?? 0) > 0 && (
        <div className="mt-3 border-t border-[var(--border)] pt-3" aria-label="Facility detention record from your sealed visits">
          <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Facilities in your sealed records</p>
          <div className="mt-1.5 space-y-1.5">
            {facQ.data!.facilities.slice(0, 6).map((f) => (
              <div key={f.placeKey} className="rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
                <strong>{f.placeLabel}</strong>
                <span className="block text-xs text-[var(--dim)]">
                  {f.visits} sealed visit{f.visits === 1 ? "" : "s"} · held past free time on {f.detainedCount} · average {fmtDur(f.avgBillableMinutes)} beyond free time
                  {f.scoreEligible
                    ? ` · held past free time on ${f.detainedCount} of ${f.visits} visits`
                    : ` · only ${f.visits} visit${f.visits === 1 ? "" : "s"} on record — facts only, no pattern claimed yet`}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-[var(--dim)]">From your own sealed detention clocks only — no outside database, no other drivers' visits.</p>
        </div>
      )}
    </Section>
  );
}

export type MoneyHubSection = "billing" | "records" | "loads" | "truck";

/** Which Money-tab section each hub anchor belongs to — App's jump
 *  machinery (and the reveal registry) keys off this one map. */
export const MONEY_HUB_ANCHOR_SECTION: Record<string, MoneyHubSection> = {
  "owed-board": "billing",
  invoices: "billing",
  receivables: "billing",
  "accounting-sync": "billing",
  "profit-loss": "billing",
  "doc-expiry": "records",
  "my-dqf": "records",
  "my-home-time": "records",
  "my-safety": "records",
  "my-settlement": "loads",
  "true-rate": "loads",
  "claims-log": "loads",
  "detention-timer": "loads",
  maintenance: "truck",
  "maintenance-log": "truck",
  "breakdown-log": "truck",
};

export function MoneyFlowHub({ setBanner, mpg, onOpenBreakdownHelp, onOpenParking, lang = "en", section }: { setBanner: Banner; mpg: number; onOpenBreakdownHelp?: () => void; onOpenParking?: () => void; lang?: Lang; section?: MoneyHubSection }) {
  // UI CLEANUP PASS (2026-11-15): the hub used to stack all sixteen
  // panels into one endless scroll on the Money tab. The Money tab
  // now shows ONE section at a time (Billing · Records · Loads ·
  // Truck), chosen from its sticky section bar; every panel keeps
  // its home and its anchor — only the section the driver picked is
  // on screen. No `section` prop = the whole hub, as before.
  const show = (s: MoneyHubSection) => section === undefined || section === s;
  return (
    <>
      {show("records") && (
        <>
          <div id="doc-expiry" className="scroll-mt-4">
            <ExpiryWalletPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="my-dqf" className="scroll-mt-4">
            <MyDqfCard />
          </div>
          <div id="my-home-time" className="scroll-mt-4">
            <MyHomeTimeCard />
          </div>
          <div id="my-safety" className="scroll-mt-4">
            <MySafetyCard />
          </div>
        </>
      )}
      {show("billing") && (
        <>
          <div id="owed-board" className="scroll-mt-4">
            <OwedBoardPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="invoices" className="scroll-mt-4">
            <InvoicesPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="receivables" className="scroll-mt-4">
            <ReceivablesPanel />
          </div>
          <div id="accounting-sync" className="scroll-mt-4">
            <AccountingPanel />
          </div>
          <div id="profit-loss" className="scroll-mt-4">
            <ProfitLossPanel setBanner={setBanner} lang={lang} />
          </div>
        </>
      )}
      {show("loads") && (
        <>
          <div id="my-settlement" className="scroll-mt-4">
            <SettlementPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="true-rate" className="scroll-mt-4">
            <TrueRatePanel setBanner={setBanner} mpg={mpg} lang={lang} />
          </div>
          <div id="claims-log" className="scroll-mt-4">
            <ClaimsPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="detention-timer" className="scroll-mt-4">
            <DetentionPanel setBanner={setBanner} lang={lang} />
          </div>
        </>
      )}
      {show("truck") && (
        <>
          <div id="maintenance" className="scroll-mt-4">
            {/* TRUCK WORKSPACE label (2026-11-15): the Truck door on
                Today lands on this anchor — the Money tab's Truck
                section is the truck's working home. */}
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-[var(--dim)]">🚛 Truck workspace — your rig, kept ready</p>
            <MaintenancePanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="maintenance-log" className="scroll-mt-4">
            <MaintenanceLogPanel setBanner={setBanner} lang={lang} />
          </div>
          <div id="breakdown-log" className="scroll-mt-4">
            <BreakdownLogPanel setBanner={setBanner} onOpenBreakdownHelp={onOpenBreakdownHelp} onOpenParking={onOpenParking} lang={lang} />
          </div>
        </>
      )}
    </>
  );
}

// ---- Invoicing + P&L (TMS queue item 3) --------------------------------------
// A branded invoice cut from a sealed load, and the owner's profit
// & loss rollup. The math lives server-side in invoicing.ts; these
// panels render the driver's own records only. The rate appears on
// the invoice itself — it is never rendered into a share or public
// surface anywhere in the app.

const INVOICE_STATUS_STYLE: Record<string, string> = {
  draft: "bg-[var(--surface)] text-[var(--dim)]",
  issued: "bg-sky-500/15 text-sky-300",
  overdue: "bg-red-500/15 text-red-300",
  paid: "bg-emerald-500/15 text-emerald-300",
};

const INVOICE_INPUT_CLS = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm";

function savePdfBase64(filename: string, dataBase64: string) {
  const bin = atob(dataBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function InvoicesPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["invoices"], queryFn: () => api.listInvoices({}) });
  const owed = useQuery({ queryKey: ["owed-board"], queryFn: () => api.getOwedBoard({}) });
  const [openId, setOpenId] = useState<number | null>(null);
  const [emailTo, setEmailTo] = useState("");
  const [busy, setBusy] = useState("");
  const detail = useQuery({
    queryKey: ["invoice", openId],
    queryFn: () => api.getInvoice({ id: openId as number }),
    enabled: openId != null,
  });
  const invoices = list.data?.invoices ?? [];
  const invoicedLoadIds = useMemo(() => new Set(invoices.map((i) => i.loadId)), [invoices]);
  const invoiceable = (owed.data?.rows ?? [])
    .filter((r) => !invoicedLoadIds.has(r.loadId) && r.freight != null)
    .map((r) => ({
      loadId: r.loadId,
      payer: r.brokerCompany ?? r.brokerName ?? r.shipper ?? "Payer not named on the load",
      lane: laneOf(r),
      totalOwed: (r.freight ?? 0) + r.claimsTotal,
    }));
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["invoices"] });
    void queryClient.invalidateQueries({ queryKey: ["invoice"] });
    void queryClient.invalidateQueries({ queryKey: ["owed-board"] });
    void queryClient.invalidateQueries({ queryKey: ["library"] });
  };
  async function act(label: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(label);
    try {
      await fn();
      refresh();
      setBanner(okMsg);
    } catch (e) {
      setBanner(e instanceof Error ? e.message : "That didn't go through — try again.");
    } finally {
      setBusy("");
    }
  }
  const d = detail.data;
  return (
    <Section title={tt(lang, "money.invoicesTitle")} ariaLabel="Invoices — bill the load, track the pay">
      <p className="text-xs text-[var(--dim)]">
        A real bill for a delivered load — your business name and logo (Settings → Business profile), the lane, and the amount owed. Cut it from a sealed load, issue it, send the PDF, and mark it paid when the money lands: marking paid records the payment and clears the load off the board above. The rate prints on the invoice only — never on a share link.
      </p>

      {invoiceable.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Ready to invoice</p>
          {invoiceable.map((r) => (
            <div key={r.loadId} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">Load #{r.loadId} — {r.payer}</p>
                <p className="truncate text-xs text-[var(--dim)]">{r.lane} · {money(r.totalOwed ?? 0)} owed</p>
              </div>
              <button
                type="button"
                className="btn-gold shrink-0 !px-3 !py-1.5 text-xs"
                disabled={busy !== ""}
                onClick={() => void act("create", () => api.createInvoice({ loadId: r.loadId, dueDays: 30, notes: null }), "Invoice cut — it's the draft below.")}
              >
                Cut invoice
              </button>
            </div>
          ))}
        </div>
      )}

      {list.isLoading ? (
        <p className="mt-3 text-sm text-[var(--dim)]">Loading…</p>
      ) : invoices.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">No invoices yet. When a load is delivered and sealed, it shows up above ready to invoice.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {invoices.map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => setOpenId(openId === inv.id ? null : inv.id)}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-left"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{inv.number} — {inv.billToName}</p>
                <p className="truncate text-xs text-[var(--dim)]">Load #{inv.loadId} · {inv.lane}{inv.dueAt ? ` · due ${inv.dueAt.slice(0, 10)}` : ""}{inv.factorStatus !== "none" ? ` · ⚡ factoring: ${inv.factorStatus}` : ""}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-condensed text-base font-bold">{money(inv.amount)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${INVOICE_STATUS_STYLE[inv.displayStatus] ?? ""}`}>{inv.displayStatus}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {openId != null && d && (
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-condensed text-lg font-bold">INVOICE {d.number}</p>
              <p className="text-xs text-[var(--dim)]">From: {d.business.name ?? "Your business"}{d.business.hasLogo ? " · logo on file" : ""}</p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${INVOICE_STATUS_STYLE[d.displayStatus] ?? ""}`}>{d.displayStatus}</span>
          </div>
          <div className="mt-2 space-y-1 text-sm">
            <p><span className="text-[var(--dim)]">Bill to:</span> {d.billToName}{d.shipper ? ` · shipper ${d.shipper}` : ""}</p>
            <p><span className="text-[var(--dim)]">Load:</span> #{d.loadId} — {d.lane}{d.referenceNumber ? ` · ref #${d.referenceNumber}` : ""}{d.commodity ? ` · ${d.commodity}` : ""}</p>
            <p><span className="text-[var(--dim)]">Delivered:</span> {d.deliveredAt.slice(0, 10)}</p>
          </div>
          <div className="mt-2 border-t border-[var(--border)] pt-2">
            {d.lines.map((l, i) => (
              <div key={i} className="flex items-center justify-between text-sm">
                <span>{l.label}</span>
                <span className="font-bold">{money(l.amount)}</span>
              </div>
            ))}
            <div className="mt-1 flex items-center justify-between border-t border-[var(--border)] pt-1.5">
              <span className="font-condensed font-bold">TOTAL DUE</span>
              <span className="font-condensed text-lg font-bold">{money(d.amount)}</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            {d.issuedAt ? `Issued ${d.issuedAt.slice(0, 10)}` : "Not issued yet"} · Terms Net {d.dueDays}{d.dueAt ? ` · due ${d.dueAt.slice(0, 10)}` : ""}{d.paidAt ? ` · PAID ${d.paidAt.slice(0, 10)}` : ""}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {d.business.paymentInstructions ? `Pay: ${d.business.paymentInstructions}` : "No payment instructions yet — add them in Settings → Business profile and they print on the invoice."}
          </p>
          {d.notes && <p className="text-xs text-[var(--dim)]">Note: {d.notes}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {d.status === "draft" && (
              <button type="button" className="btn-gold !px-3 !py-1.5 text-xs" disabled={busy !== ""} onClick={() => void act("issue", () => api.issueInvoice({ id: d.id }), `Invoice ${d.number} issued — due date set.`)}>Issue invoice</button>
            )}
            {d.status !== "paid" && (
              <button type="button" className="btn-gold !px-3 !py-1.5 text-xs" disabled={busy !== ""} onClick={() => void act("paid", () => api.markInvoicePaid({ id: d.id, paidAt: null, note: null }), `Invoice ${d.number} marked paid — the load is off the board.`)}>Mark paid</button>
            )}
            <button
              type="button"
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
              disabled={busy !== ""}
              onClick={() => void act("pdf", async () => { const doc = await api.getLibraryDocument({ ref: `invoice:${d.id}` }); if (!doc.dataBase64 || !doc.filename) throw new Error(doc.error ?? "That document couldn't be built."); savePdfBase64(doc.filename, doc.dataBase64); }, "Invoice PDF downloaded.")}
            >
              Download PDF
            </button>
            {d.status === "draft" && (
              <button type="button" className="rounded-full border border-red-500/40 px-3 py-1.5 text-xs font-bold text-red-300" disabled={busy !== ""} onClick={() => void act("del", async () => { await api.deleteInvoice({ id: d.id }); setOpenId(null); }, `Draft ${d.number} deleted.`)}>Delete draft</button>
            )}
          </div>
          <div className="mt-2 flex gap-2">
            <input type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="Email the invoice to…" className={INVOICE_INPUT_CLS} />
            <button
              type="button"
              className="btn-gold shrink-0 !px-3 !py-1.5 text-xs"
              disabled={busy !== "" || !emailTo.includes("@")}
              onClick={() => void act("email", () => api.emailLibraryDocument({ ref: `invoice:${d.id}`, toEmail: emailTo.trim() }), `Invoice ${d.number} emailed.`)}
            >
              Email invoice
            </button>
          </div>
          {!emailTo.includes("@") && (
            <p className="mt-1 text-xs text-[var(--dim)]">Enter an email with @ to send.</p>
          )}
          <InvoiceFactoringPanel invoiceId={d.id} setBanner={setBanner} />
        </div>
      )}
    </Section>
  );
}

const PL_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function plStepPeriod(kind: "month" | "quarter" | "year", year: number, index: number, dir: 1 | -1): { year: number; index: number } {
  if (kind === "year") return { year: year + dir, index: 1 };
  const span = kind === "month" ? 12 : 4;
  let y = year;
  let i = index + dir;
  if (i > span) { i = 1; y += 1; }
  if (i < 1) { i = span; y -= 1; }
  return { year: y, index: i };
}

export function ProfitLossPanel({ setBanner, lang = "en" }: { setBanner: Banner; lang?: Lang }) {
  const now = new Date();
  const [kind, setKind] = useState<"month" | "quarter" | "year">("month");
  const [year, setYear] = useState(now.getFullYear());
  const [index, setIndex] = useState(now.getMonth() + 1);
  const [emailTo, setEmailTo] = useState("");
  const [busy, setBusy] = useState("");
  const q = useQuery({ queryKey: ["profit-loss", kind, year, index], queryFn: () => api.getProfitLoss({ kind, year, index }) });
  const ref = `pl:${kind}:${year}:${index}`;
  const d = q.data;
  function pickKind(k: "month" | "quarter" | "year") {
    const n = new Date();
    setKind(k);
    setYear(n.getFullYear());
    setIndex(k === "month" ? n.getMonth() + 1 : k === "quarter" ? Math.floor(n.getMonth() / 3) + 1 : 1);
  }
  function step(dir: 1 | -1) {
    const next = plStepPeriod(kind, year, index, dir);
    setYear(next.year);
    setIndex(next.index);
  }
  async function act(label: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(label);
    try {
      await fn();
      setBanner(okMsg);
    } catch (e) {
      setBanner(e instanceof Error ? e.message : "That didn't go through — try again.");
    } finally {
      setBusy("");
    }
  }
  return (
    <Section title={tt(lang, "money.plTitle")} ariaLabel="Profit and loss — what the operation made">
      <p className="text-xs text-[var(--dim)]">
        What your operation actually made: income from sealed loads and claim events, against fuel, expenses, and maintenance — the same lanes as the Tax Worksheet, rolled up by month, quarter, or year. Your numbers only; nothing here is shared.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(["month", "quarter", "year"] as const).map((k) => (
          <button key={k} type="button" onClick={() => pickKind(k)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${kind === k ? "btn-gold" : "border border-[var(--border)]"}`}>
            {k === "month" ? "Month" : k === "quarter" ? "Quarter" : "Year"}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" aria-label="Previous period" onClick={() => step(-1)} className="rounded-full border border-[var(--border)] px-2.5 py-1 text-sm font-bold">‹</button>
          <span className="min-w-32 text-center font-condensed text-base font-bold">{d?.period.label ?? "…"}</span>
          <button type="button" aria-label="Next period" onClick={() => step(1)} className="rounded-full border border-[var(--border)] px-2.5 py-1 text-sm font-bold">›</button>
        </div>
      </div>
      {q.isLoading || !d ? (
        <p className="mt-3 text-sm text-[var(--dim)]">Loading…</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Income</p>
              <p className="font-condensed text-lg font-bold text-emerald-300">{money(d.incomeTotal)}</p>
            </div>
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Costs</p>
              <p className="font-condensed text-lg font-bold text-red-300">{money(d.costsTotal)}</p>
            </div>
            <div className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Net</p>
              <p className={`font-condensed text-lg font-bold ${d.net >= 0 ? "text-emerald-300" : "text-red-300"}`}>{money(d.net)}</p>
            </div>
          </div>
          <div className="mt-3 space-y-1 text-sm">
            <div className="flex items-center justify-between"><span>Freight (sealed loads delivered)</span><span className="font-bold">{money(d.incomeFreight)}</span></div>
            <div className="flex items-center justify-between"><span>Claim events (TONU / layover / assist)</span><span className="font-bold">{money(d.incomeClaims)}</span></div>
            {d.costLines.map((l) => (
              <div key={l.key} className="flex items-center justify-between text-[var(--dim)]"><span>− {l.label}</span><span className="font-bold">{money(l.amount)}</span></div>
            ))}
          </div>
          {d.unfiguredLoads > 0 && (
            <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
              {d.unfiguredLoads} delivered load{d.unfiguredLoads === 1 ? " has" : "s have"} no rate on file — its freight is not in these totals. Nothing is invented; add the rate on the load to count it.
            </p>
          )}
          {d.perLoad.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Per load</p>
              {d.perLoad.map((l) => (
                <div key={l.loadId} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-bold">Load #{l.loadId} — {l.lane}</p>
                    <p className="truncate text-xs text-[var(--dim)]">{l.deliveredAt.slice(0, 10)}{l.shipper ? ` · ${l.shipper}` : ""} · costs {money(l.costs)}</p>
                  </div>
                  <span className={`shrink-0 font-condensed font-bold ${l.net != null && l.net < 0 ? "text-red-300" : ""}`}>{l.net != null ? money(l.net) : "no rate"}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="Email the statement to…" className={INVOICE_INPUT_CLS} />
            <button type="button" className="btn-gold shrink-0 !px-3 !py-1.5 text-xs" disabled={busy !== "" || !emailTo.includes("@")} onClick={() => void act("email", () => api.emailLibraryDocument({ ref, toEmail: emailTo.trim() }), "Statement emailed.")}>Email</button>
            <button
              type="button"
              className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold"
              disabled={busy !== ""}
              onClick={() => void act("pdf", async () => { const doc = await api.getLibraryDocument({ ref }); if (!doc.dataBase64 || !doc.filename) throw new Error(doc.error ?? "That document couldn't be built."); savePdfBase64(doc.filename, doc.dataBase64); }, "Statement PDF downloaded.")}
            >
              PDF
            </button>
          </div>
          {!emailTo.includes("@") && (
            <p className="mt-1 text-xs text-[var(--dim)]">Enter an email with @ to send.</p>
          )}
          <p className="mt-2 text-[11px] text-[var(--dim)]">Statement periods: {PL_MONTH_NAMES[index - 1] && kind === "month" ? `${PL_MONTH_NAMES[index - 1]} ${year}` : kind === "quarter" ? `Q${index} ${year}` : `${year}`} · built from your sealed records — a record for your books, not tax advice.</p>
        </>
      )}
    </Section>
  );
}

// ---- Business profile (Settings) ----------------------------------------------
// The business identity that brands invoices + P&L statements: name,
// address, phone, email, payment instructions, and a logo. Its own
// save path (saveBusinessProfile) — separate from the social profile
// and the truck settings, so saving one never round-trips the other.

export function BusinessProfilePanel() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["business-profile"], queryFn: () => api.getBusinessProfile({}) });
  const [form, setForm] = useState({ name: "", address: "", phone: "", email: "", paymentInstructions: "" });
  const [logoFile, setLogoFile] = useState<{ base64: string; mime: string } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) {
      setForm({
        name: q.data.name ?? "",
        address: q.data.address ?? "",
        phone: q.data.phone ?? "",
        email: q.data.email ?? "",
        paymentInstructions: q.data.paymentInstructions ?? "",
      });
    }
  }, [q.data]);
  async function onLogoFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const enc = await fileToBase64(f);
    setLogoFile({ base64: enc.dataBase64, mime: enc.mimeType || f.type || "image/png" });
    setRemoveLogo(false);
  }
  async function save() {
    setBusy(true);
    setMsg("");
    try {
      await api.saveBusinessProfile({
        name: form.name.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        paymentInstructions: form.paymentInstructions.trim() || null,
        logoDataBase64: logoFile?.base64 ?? null,
        logoMime: logoFile?.mime ?? null,
        removeLogo,
      });
      setLogoFile(null);
      setRemoveLogo(false);
      void queryClient.invalidateQueries({ queryKey: ["business-profile"] });
      setMsg("Business profile saved — it brands your invoices and P&L statements.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't save — try again.");
    } finally {
      setBusy(false);
    }
  }
  const showLogo = !removeLogo && (logoFile != null || q.data?.logoUrl);
  return (
    <div>
      <h3 className="font-condensed text-xl font-bold">🏢 Business profile — your invoice letterhead</h3>
      <p className="mt-1 text-xs text-[var(--dim)]">
        The business you bill as. This name, address, and logo print on every invoice you cut, and the name heads your profit &amp; loss statements. Your payment instructions tell the payer exactly how to pay you. It never shows on your public profile or a share link.
      </p>
      <div className="mt-3 space-y-2">
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Business name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. RUGGS LOGISTICS" className={INVOICE_INPUT_CLS} />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Business address</span>
          <textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} rows={2} placeholder="Street, city, state, ZIP" className={INVOICE_INPUT_CLS} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Phone</span>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={INVOICE_INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Email</span>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={INVOICE_INPUT_CLS} />
          </label>
        </div>
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Payment instructions</span>
          <textarea value={form.paymentInstructions} onChange={(e) => setForm({ ...form, paymentInstructions: e.target.value })} rows={2} placeholder="e.g. ACH to the account on file · checks payable to your business name" className={INVOICE_INPUT_CLS} />
        </label>
        <div className="flex items-center gap-3">
          {showLogo ? (
            <img src={logoFile ? `data:${logoFile.mime};base64,${logoFile.base64}` : (q.data?.logoUrl ?? "")} alt="Business logo" className="h-12 w-auto rounded-lg border border-[var(--border)] bg-white/90 object-contain p-1" />
          ) : (
            <span className="text-xs text-[var(--dim)]">No logo yet.</span>
          )}
          <label className="cursor-pointer rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold">
            {q.data?.hasLogo || logoFile ? "Replace logo" : "Upload logo"}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => void onLogoFile(e)} />
          </label>
          {(q.data?.hasLogo || logoFile) && !removeLogo && (
            <button type="button" className="text-xs font-bold text-red-300" onClick={() => { setRemoveLogo(true); setLogoFile(null); }}>Remove</button>
          )}
        </div>
        <p className="text-[11px] text-[var(--dim)]">A JPEG logo also prints on the invoice PDF; other formats show in the app.</p>
        <button type="button" className="btn-gold w-full !py-2.5 text-sm" disabled={busy || q.isLoading} onClick={() => void save()}>
          {busy ? "Saving…" : "SAVE BUSINESS PROFILE"}
        </button>
        {msg && <p className="text-xs text-[var(--dim)]">{msg}</p>}
      </div>
    </div>
  );
}

// ---------- Money Overview (owner's build, 2026-11-15) -----------------------
// The DrayageIQ-style earnings dashboard at the top of the Money
// tab's Overview section: year-to-date up top, what you kept vs what
// was taken out, deductions by category, real $/mile over sealed
// loads, and the weekly earnings trend. Every number comes from the
// driver's own Pay Book + sealed loads via getMoneyOverview — the
// math lives server-side in moneyOverview.ts; this panel only draws.

// Native STONEMILES colors (2026-12-21 reskin): grounded green,
// warm gold, purple, warm red — never the reference's teal branding.
const OVERVIEW_CAT_COLORS: Record<string, string> = {
  Operations: "#3ddc84",
  Fuel: "#ff6b5b",
  Insurance: "#f5b93f",
  Escrow: "#a78bfa",
  "Taxes withheld": "#f472b6",
  Other: "#94a3b8",
};

export type MoneyDashAction = "dash" | "docs" | "leaks" | "growth" | "paidin" | "rates" | "menu" | "upgrade";

/** The Pay door's headline figure (2026-11-17): revenue per mile
 *  over the driver's own loads sealed in the last 30 days — load
 *  revenue (rate + additional charges) ÷ loaded miles, deadhead not
 *  counted, stated on the card. Server math in payRpm.ts /
 *  getPayRpm; this is the recent-loads figure, distinct from the
 *  Money Overview's year-to-date Pay-Book rate below. */
export function PayRpmCard() {
  const q = useQuery({ queryKey: ["pay-rpm"], queryFn: () => api.getPayRpm({}) });
  const d = q.data;
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5" aria-label="Revenue per mile — last 30 days">
      <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Revenue per mile — last 30 days</div>
      {q.isLoading && <p className="mt-1 text-sm text-[var(--dim)]">Reading your sealed loads…</p>}
      {q.isError && <p className="mt-1 text-sm text-[var(--dim)]">Couldn't read it just now — try again in a moment.</p>}
      {d && d.hasData && d.rpm != null && (
        <>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-condensed text-3xl font-bold tnum">{money(d.rpm)}/mi</span>
            <span className="text-sm text-[var(--dim)]">
              {money(d.revenue)} over {Math.round(d.miles).toLocaleString("en-US")} loaded mi · {d.loadCount} {d.loadCount === 1 ? "load" : "loads"} sealed in the last {d.windowDays} days
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Load revenue (rate + additional charges) ÷ loaded miles. Deadhead isn't counted
            {d.loadsSkippedNoMiles > 0 ? `, and ${d.loadsSkippedNoMiles} sealed ${d.loadsSkippedNoMiles === 1 ? "load" : "loads"} with no miles recorded ${d.loadsSkippedNoMiles === 1 ? "isn't" : "aren't"} in it` : ""}.
          </p>
        </>
      )}
      {d && !d.hasData && (
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          No sealed loads with miles recorded in the last 30 days yet — once deliveries seal, this is your headline number: what your recent loads pay per loaded mile.
        </p>
      )}
    </div>
  );
}

/** Rate Watch (2026-11-17): the market next to your own truth. Top:
 *  the week's published spot benchmarks (Truckstop.com / FTR
 *  broker-posted averages, source + week on the card's face, market
 *  direction — never a quote). Below: the Stonervision Rate Index —
 *  load revenue over loaded miles across sealed loads from the last
 *  90 days, by equipment; a rate shows only once at least 5 sealed
 *  loads stand behind it, otherwise the honest building state with
 *  the sealed-load count. Server math in rateWatch.ts / getRateWatch. */
export function RateWatchCard() {
  const q = useQuery({ queryKey: ["rate-watch"], queryFn: () => api.getRateWatch({}) });
  const d = q.data;
  const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}%`;
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5" aria-label="Rate Watch — market benchmarks and the Stonervision Rate Index">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-condensed text-2xl font-bold">📈 Rate Watch</div>
        {d && (
          <span className="shrink-0 rounded-full border border-[rgba(245,185,63,.65)] bg-[var(--surface2)] px-3 py-1.5 text-sm font-extrabold text-[var(--accent)]">
            {d.benchmarks.weekLabel} · {d.benchmarks.weekEndingLabel}
          </span>
        )}
      </div>
      {q.isLoading && <p className="mt-1 text-sm text-[var(--dim)]">Reading the market and your sealed loads…</p>}
      {q.isError && <p className="mt-1 text-sm text-[var(--dim)]">Couldn't read Rate Watch just now — try again in a moment.</p>}
      {d && (
        <>
          {(d.benchmarks.totalSpotPerMile != null || d.benchmarks.totalChangeCents != null) && (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {d.benchmarks.totalSpotPerMile != null && (
                <>
                  <span className="font-condensed text-3xl font-bold tnum">{money(d.benchmarks.totalSpotPerMile)}/mi</span>
                  <span className="text-sm text-[var(--dim)]">total spot average, fuel included</span>
                </>
              )}
              {d.benchmarks.totalChangeCents != null && (
                <span className="text-base font-extrabold" style={{ color: d.benchmarks.totalChangeCents < 0 ? "var(--danger)" : "var(--ok)" }}>
                  {d.benchmarks.totalChangeCents < 0 ? "▼" : "▲"} {d.benchmarks.totalChangeCents > 0 ? "+" : ""}{d.benchmarks.totalChangeCents}¢ total market this week
                </span>
              )}
            </div>
          )}
          <ol className="mt-3 space-y-2">
            {d.benchmarks.rows.map((r, i) => (
              <li key={r.equipment} className="rounded-2xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center self-center rounded-full bg-[var(--accent)] font-condensed text-lg font-extrabold text-black" aria-hidden>{i + 1}</span>
                  <span className="font-condensed text-2xl font-bold leading-tight">{r.label}</span>
                  {r.ratePerMile != null && <span className="font-condensed text-xl font-bold leading-tight tnum">{money(r.ratePerMile)}/mi</span>}
                  <span className="text-base font-extrabold" style={{ color: r.direction === "down" ? "var(--danger)" : "var(--ok)" }}>
                    {r.direction === "down" ? "▼" : "▲"} {r.weeklyChange} this week
                  </span>
                  {r.vsLastYearPct != null && <span className="text-sm font-bold" style={{ color: "var(--ok)" }}>{pct(r.vsLastYearPct)} vs last year</span>}
                  {r.loadsChangePct != null && <span className="text-sm font-semibold text-[var(--dim)]">Loads {pct(r.loadsChangePct)}</span>}
                </div>
                {r.note && <p className="mt-1.5 text-[15px] leading-relaxed">{r.note}</p>}
              </li>
            ))}
          </ol>
          {d.benchmarks.whatThisMeans.length > 0 && (
            <div className="mt-3 rounded-2xl border border-[rgba(167,139,250,.5)] px-3.5 py-3">
              <h3 className="font-condensed text-xl font-bold">What this means</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-[15px] leading-relaxed">
                {d.benchmarks.whatThisMeans.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          )}
          {d.benchmarks.howToUse.length > 0 && (
            <div className="mt-2 rounded-2xl border border-[rgba(61,220,132,.45)] px-3.5 py-3">
              <h3 className="font-condensed text-xl font-bold">How to use this</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-[15px] leading-relaxed">
                {d.benchmarks.howToUse.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          )}
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">Source: {d.benchmarks.source} · {d.benchmarks.weekLabel} · {d.benchmarks.weekEndingLabel} — market direction, not a quote for your load.</p>

          <div className="mt-3 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
            Stonervision Rate Index — last {d.index.windowDays} days
          </div>
          {d.index.hasIndex && d.index.overall ? (
            <>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-condensed text-3xl font-bold tnum">{money(d.index.overall.rpm)}/mi</span>
                <span className="text-sm text-[var(--dim)]">
                  real loads, really paid — {d.index.overall.loadCount} sealed {d.index.overall.loadCount === 1 ? "load" : "loads"}, loaded miles only
                </span>
              </div>
              {d.index.byEquipment.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {d.index.byEquipment.map((b) => (
                    <li key={b.equipment} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 rounded-xl bg-[var(--surface2)] px-3 py-2">
                      <span className="min-w-[4.5rem] font-condensed text-base font-bold leading-tight">{b.label}</span>
                      <span className="font-condensed text-base font-bold leading-tight tnum">{money(b.rpm)}/mi</span>
                      <span className="text-sm text-[var(--dim)]">{b.loadCount} sealed {b.loadCount === 1 ? "load" : "loads"}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
                Load revenue (rate + additional charges) ÷ loaded miles over sealed loads. Deadhead isn't counted, and no single load's rate, customer, or lane is ever shown.
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              The Rate Index is building — sealed loads on STONEMILES will power lane rates here.{" "}
              {d.index.sealedLoadCount === 0
                ? `No sealed loads in the last ${d.index.windowDays} days yet; a rate shows once ${d.index.minLoads} stand behind it.`
                : `${d.index.sealedLoadCount} sealed ${d.index.sealedLoadCount === 1 ? "load" : "loads"} so far — a rate shows once ${d.index.minLoads} stand behind it.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function MoneyOverviewPanel({
  driverName,
  companyName,
  truckUnit,
  onDashAction,
  onAsk,
}: {
  driverName?: string | null;
  companyName?: string | null;
  truckUnit?: string | null;
  onDashAction?: (a: MoneyDashAction) => void;
  onAsk?: (q: string) => void;
} = {}) {
  const q = useQuery({ queryKey: ["money-overview"], queryFn: () => api.getMoneyOverview({}) });
  const d = q.data;
  const [askText, setAskText] = useState("");
  const [vendorOpen, setVendorOpen] = useState<string | null>(null);
  const [piePeriod, setPiePeriod] = useState<"week" | "month" | "year">("week");
  const maxWeekNet = d ? Math.max(1, ...d.weeks.map((w) => w.net)) : 1;
  const avgPct = d?.avgWeeklyNet != null ? Math.min(100, Math.max(0, (d.avgWeeklyNet / maxWeekNet) * 100)) : null;
  const keptPct = d ? dashSharePct(d.keep.kept, d.ytd.gross) : null;
  const takenPct = d ? dashSharePct(d.keep.takenOut, d.ytd.gross) : null;
  const pace = d ? dashMilesPace(d.ytd.miles, d.weeksWithEntries) : { perWeek: null, perMonth: null, perYear: null };
  const pie = d ? d.periods[piePeriod] : null;
  const pieParts = pie ? pieSlices([pie.net, pie.deductions]) : [];
  const name = (driverName ?? "").trim() || "Driver";
  const company = (companyName ?? "").trim() || d?.vendors[0]?.name || "Your company";
  const weeksLabel = d ? dashWeeksLabel(d.weeksWithEntries) : "— weeks";
  const pills: { key: MoneyDashAction; icon: string; label: string; cls: string }[] = [
    { key: "dash", icon: "📊", label: "DASH", cls: "on" },
    { key: "docs", icon: "🗂️", label: "DOCS", cls: "" },
    { key: "leaks", icon: "💧", label: "LEAKS", cls: "" },
    { key: "growth", icon: "🚀", label: "GROWTH", cls: "" },
    { key: "paidin", icon: "🎯", label: "PAID IN", cls: "purple" },
    { key: "rates", icon: "📈", label: "RATES", cls: "" },
    { key: "menu", icon: "☰", label: "Menu", cls: "" },
    { key: "upgrade", icon: "⭐", label: "Upgrade", cls: "gold" },
  ];
  const chips = [
    { icon: "📈", label: "Analyze my RPM trend", q: "Analyze my RPM trend — what is my rate per mile doing?" },
    { icon: "⛽", label: "Cost of next load", q: "What will my next load cost me to run?" },
    { icon: "🌦️", label: "Weather", q: "What is the weather on my route?" },
  ];
  const ask = (question: string) => {
    const text = question.trim();
    if (!text) return;
    setAskText("");
    onAsk?.(text);
  };

  return (
    <section className="dash-shell" aria-label="Money dash — year to date earnings">
      {/* Header (x, 2026-12-21): driver profile + company + weeks on
          the left, YTD Gross big on the right. */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="dash-avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0">
            <div className="truncate font-condensed text-3xl font-bold leading-none">{name}</div>
            <div className="mt-1 truncate text-sm text-[var(--dim)]">
              {company} · {weeksLabel}{truckUnit ? ` · Unit ${truckUnit}` : ""}
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="dash-label">YTD Gross{d ? ` ${d.year}` : ""}</div>
          <div className="dash-big text-4xl" style={{ color: "var(--ok)" }}>
            {d?.hasData ? money(d.ytd.gross) : "—"}
          </div>
        </div>
      </div>

      {/* Pill row — every pill lands on a real surface. */}
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="navigation" aria-label="Money dash sections">
        {pills.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`dash-pill btn-press min-w-[76px] flex-1 ${p.cls}`}
            aria-label={`Open ${p.label}`}
            aria-current={p.key === "dash" ? "page" : undefined}
            onClick={() => onDashAction?.(p.key)}
          >
            <span className="ic" aria-hidden>{p.icon}</span>
            <span className="lb">{p.label}</span>
          </button>
        ))}
      </div>

      {/* Ask anything — wired to Ask Meca, which answers from the
          driver's own numbers and offers the jump. */}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => { e.preventDefault(); ask(askText); }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">Ask anything about your money</span>
          <input
            value={askText}
            onChange={(e) => setAskText(e.target.value)}
            placeholder="🔎 Ask anything — I know your numbers"
            className="min-h-[56px] w-full rounded-2xl border border-[rgba(167,139,250,.45)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
          />
        </label>
        <button type="submit" className="btn-press min-h-[56px] shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] px-5 font-condensed text-lg font-bold" aria-label="Ask Meca">
          Search
        </button>
      </form>
      <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1" aria-label="Quick questions">
        {chips.map((c) => (
          <button key={c.label} type="button" className="dash-chip btn-press" aria-label={`Ask: ${c.label}`} onClick={() => ask(c.q)}>
            <span aria-hidden>{c.icon}</span> {c.label}
          </button>
        ))}
      </div>

      {q.isLoading && <p className="mt-4 text-sm text-[var(--dim)]">Reading your Pay Book…</p>}
      {q.isError && <p className="mt-4 text-sm text-[var(--dim)]">Couldn't read your money dash just now — try again in a moment.</p>}

      {d && !d.hasData && (
        <div className="dash-card dash-edge-gold mt-4">
          <div className="dash-label">Your money dash</div>
          <p className="mt-2 leading-relaxed text-[var(--dim)]">
            No pay recorded yet this year — add settlements in your Pay Book and this fills in: YTD gross and net,
            what you kept vs what was taken out, deductions by kind, and your real rate per mile. Nothing here is
            estimated or sampled; your own records only.
          </p>
        </div>
      )}

      {d && d.hasData && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-[var(--dim)]">
            {weeksLabel} · {d.vendors.length} {d.vendors.length === 1 ? "carrier" : "carriers"} · tap a carrier to see its weeks
          </p>

          {/* By vendor / carrier */}
          <div>
            <div className="dash-label mb-2">🗂️ By vendor / carrier</div>
            <div className="space-y-2">
              {d.vendors.map((v) => {
                const open = vendorOpen === v.name;
                return (
                  <div key={v.name} className="dash-card dash-edge-green !p-0 overflow-hidden">
                    <button
                      type="button"
                      className="btn-press flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left"
                      aria-expanded={open}
                      aria-label={`${open ? "Close" : "Open"} weeks for ${v.name}`}
                      onClick={() => setVendorOpen(open ? null : v.name)}
                    >
                      <span className="text-3xl" aria-hidden>🚛</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-condensed text-2xl font-bold leading-tight" style={{ color: "var(--ok)" }}>{v.name}</span>
                        <span className="block text-sm text-[var(--dim)]">
                          {dashWeeksLabel(v.weeks)}{truckUnit ? ` · Unit ${truckUnit}` : ""} · kept {money(v.net)} of {money(v.gross)}
                        </span>
                      </span>
                      <span aria-hidden className="text-[var(--dim)]">{open ? "▾" : "›"}</span>
                    </button>
                    {open && (
                      <div className="space-y-1.5 border-t border-[var(--border)] px-4 py-3">
                        {[...d.weeks].reverse().filter((w) => w.hasData).map((w) => (
                          <div key={w.weekStartIso} className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm">
                            <span className="font-bold">Week of {w.label}</span>
                            <span className="tnum">Gross {money(w.gross)} · <strong style={{ color: "var(--ok)" }}>Kept {money(w.net)}</strong>{w.miles > 0 ? ` · ${Math.round(w.miles).toLocaleString("en-US")} mi` : ""}</span>
                          </div>
                        ))}
                        <p className="text-xs text-[var(--dim)]">Weeks across all carriers on file; carrier totals above are this carrier's own checks.</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* YTD NET + AVG RPM, side by side like the picture */}
          <div className="grid grid-cols-2 gap-3">
            <div className="dash-card dash-edge-green min-w-0">
              <div className="dash-label">YTD Net</div>
              <div className="dash-big mt-1 text-4xl" style={{ color: "var(--ok)" }}>{money(d.ytd.net)}</div>
              <p className="mt-1.5 text-sm leading-snug text-[var(--dim)]">
                {d.ytd.marginPct != null ? `${d.ytd.marginPct}% margin` : "Margin —"}
                {d.avgWeeklyNet != null ? <> · avg {money(d.avgWeeklyNet)}/wk</> : null}
              </p>
              <div className="dash-bar mt-3" role="img" aria-label={`Of ${money(d.ytd.gross)} gross, you kept ${money(d.keep.kept)} and ${money(d.keep.takenOut)} was taken out`}>
                <div style={{ width: `${keptPct ?? 0}%`, background: "var(--ok)" }} />
                <div className="flex-1" style={{ background: "#ff6b5b" }} />
              </div>
              <ul className="mt-3 space-y-1.5 text-sm">
                <li className="flex flex-wrap justify-between gap-1"><span className="text-[var(--dim)]">Paid by carrier</span><span className="tnum font-bold">{money(d.ytd.gross)} <span style={{ color: "var(--ok)" }}>100%</span></span></li>
                <li className="flex flex-wrap justify-between gap-1"><span><span aria-hidden style={{ color: "var(--ok)" }}>■</span> You keep</span><span className="tnum font-bold">{money(d.keep.kept)} <span style={{ color: "var(--ok)" }}>{keptPct ?? "—"}%</span></span></li>
                <li className="flex flex-wrap justify-between gap-1"><span><span aria-hidden style={{ color: "#ff6b5b" }}>■</span> Taken out</span><span className="tnum font-bold">{money(d.keep.takenOut)} <span style={{ color: "#ff6b5b" }}>{takenPct ?? "—"}%</span></span></li>
              </ul>
              {d.ytd.perDiem > 0 && <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">Plus {money(d.ytd.perDiem)} per diem — non-taxable, paid separately.</p>}
            </div>

            <div className="dash-card dash-edge-purple min-w-0">
              <div className="dash-label">Avg RPM</div>
              {d.ytd.grossPerMile != null ? (
                <>
                  <div className="dash-big mt-1 text-4xl" style={{ color: "#a78bfa" }}>{money(d.ytd.grossPerMile)}</div>
                  <p className="mt-1.5 text-sm leading-snug text-[var(--dim)]">
                    {Math.round(d.ytd.miles).toLocaleString("en-US")} sealed mi
                    {pace.perWeek != null ? <> · ~{pace.perWeek.toLocaleString("en-US")} mi/wk</> : null}
                    {d.ytd.netPerMile != null ? <> · net {money(d.ytd.netPerMile)}/mi</> : null}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    <li className="flex flex-wrap justify-between gap-1"><span className="text-[var(--dim)]">Per week</span><span className="tnum font-bold">{pace.perWeek != null ? `${pace.perWeek.toLocaleString("en-US")} mi` : "—"}</span></li>
                    <li className="flex flex-wrap justify-between gap-1"><span className="text-[var(--dim)]">Per month (avg)</span><span className="tnum font-bold">{pace.perMonth != null ? `${pace.perMonth.toLocaleString("en-US")} mi` : "—"}</span></li>
                    <li className="flex flex-wrap justify-between gap-1"><span className="text-[var(--dim)]">Full year (projected)</span><span className="tnum font-bold">{pace.perYear != null ? `${pace.perYear.toLocaleString("en-US")} mi` : "—"}</span></li>
                  </ul>
                  <p className="mt-2 text-xs text-[var(--dim)]">{d.milesThisWeek.toLocaleString("en-US")} mi this week · {d.milesThisMonth.toLocaleString("en-US")} this month. Sealed loads only.</p>
                </>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">No sealed-load miles on file this year yet — your real rate per mile shows here once loads seal with miles recorded.</p>
              )}
            </div>
          </div>

          {/* DEDUCTIONS */}
          <div className="dash-card dash-edge-red">
            <div className="dash-label">Deductions</div>
            <div className="dash-big mt-1 text-5xl" style={{ color: "#ff6b5b" }}>{money(d.ytd.deductions)}</div>
            <p className="mt-1 text-sm text-[var(--dim)]">All expenses taken out</p>
            {d.categories.length > 0 ? (
              <>
                <div className="dash-bar mt-3" role="img" aria-label={`Deductions split: ${d.categories.map((c) => `${c.category} ${c.sharePct}%`).join(", ")}`}>
                  {d.categories.map((c) => (
                    <div key={c.category} style={{ width: `${c.sharePct}%`, background: OVERVIEW_CAT_COLORS[c.category] ?? "#94a3b8" }} />
                  ))}
                </div>
                <ul className="mt-3 space-y-2">
                  {d.categories.map((c) => (
                    <li key={c.category} className="flex flex-wrap items-baseline justify-between gap-2 text-base">
                      <span className="font-semibold"><span aria-hidden style={{ color: OVERVIEW_CAT_COLORS[c.category] ?? "#94a3b8" }}>■</span> {c.category}</span>
                      <span className="tnum font-bold">{money(c.amount)} <span style={{ color: OVERVIEW_CAT_COLORS[c.category] ?? "#94a3b8" }}>{c.sharePct}%</span></span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 text-sm text-[var(--dim)]">Nothing taken out on the checks recorded so far.</p>
            )}
          </div>

          {/* GROWTH — trend, pie, projection (kept from the overview) */}
          <div id="money-growth" className="dash-card dash-edge-gold scroll-mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="dash-label">🚀 Growth — weekly net</div>
              <div className="flex overflow-hidden rounded-full border border-[var(--border)]" role="group" aria-label="Earnings pie period">
                {([{ key: "week" as const, label: "Week" }, { key: "month" as const, label: "Month" }, { key: "year" as const, label: "Year" }]).map((k) => (
                  <button key={k.key} type="button" aria-pressed={piePeriod === k.key} aria-label={`Earnings pie for this ${k.key}`}
                    onClick={() => setPiePeriod(k.key)}
                    className={`min-h-[48px] px-4 py-2 text-sm font-bold ${piePeriod === k.key ? "bg-[var(--accent)] text-black" : "bg-[var(--surface2)]"}`}>
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            {d.weeks.length > 0 && (
              <>
                <div className="relative mt-3" style={{ height: 96 }}>
                  <div className="flex h-full items-end gap-[3px]">
                    {d.weeks.map((w) => (
                      <div key={w.weekStartIso} className="flex-1 rounded-t"
                        title={`Week of ${w.label}: net ${money(w.net)}${w.hasData ? "" : " — nothing recorded"}`}
                        style={{ height: `${w.hasData ? Math.max(4, (Math.max(0, w.net) / maxWeekNet) * 100) : 2}%`, background: w.hasData ? "linear-gradient(180deg,var(--neon-a),var(--neon-b))" : "var(--border)", opacity: w.hasData ? 1 : 0.6 }} />
                    ))}
                  </div>
                  {avgPct != null && <div className="pointer-events-none absolute left-0 right-0 border-t-2 border-dashed" style={{ bottom: `${avgPct}%`, borderColor: "var(--ok)" }} />}
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-[var(--dim)]">
                  <span>{d.weeks[0]?.label}</span>
                  {d.avgWeeklyNet != null && <span>Avg {money(d.avgWeeklyNet)}/wk (green line)</span>}
                  <span>{d.weeks[d.weeks.length - 1]?.label}</span>
                </div>
              </>
            )}
            {pie && pie.gross > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0" role="img"
                  aria-label={`Earnings pie for this ${piePeriod}: gross ${money(pie.gross)}, deductions ${money(pie.deductions)}, net ${money(pie.net)}`}>
                  <circle cx="50" cy="50" r="42" fill="none" stroke="var(--surface2)" strokeWidth="14" />
                  {pieParts.map((s, i) => s.fraction > 0 ? (
                    <circle key={i} cx="50" cy="50" r="42" fill="none" pathLength={100}
                      stroke={i === 0 ? "var(--ok)" : "#ff6b5b"} strokeWidth="14"
                      strokeDasharray={`${s.dash} ${100 - s.dash}`} strokeDashoffset={s.offset} transform="rotate(-90 50 50)" />
                  ) : null)}
                  <text x="50" y="45" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--dim)">GROSS</text>
                  <text x="50" y="60" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--text)">{money(pie.gross)}</text>
                </svg>
                <ul className="min-w-[180px] flex-1 space-y-1.5 text-sm">
                  <li className="flex justify-between gap-3"><span className="font-semibold">Gross earnings</span><span className="tnum font-bold">{money(pie.gross)}</span></li>
                  <li className="flex justify-between gap-3"><span className="font-semibold"><span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "#ff6b5b" }} />Deductions</span><span className="tnum font-bold">{money(pie.deductions)}</span></li>
                  <li className="flex justify-between gap-3"><span className="font-semibold"><span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--ok)" }} />Net — you kept</span><span className="tnum font-bold">{money(pie.net)}</span></li>
                </ul>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[var(--dim)]">No pay recorded {piePeriod === "week" ? "this week" : piePeriod === "month" ? "this month" : "this year"} yet.</p>
            )}
            {d.projection && (
              <p className="mt-3 text-sm leading-relaxed">
                <span className="dash-label">Full-year pace · </span>
                <strong className="tnum">~{money(d.projection.annualGross)} gross · ~{money(d.projection.annualNet)} net</strong>
                <span className="block text-xs text-[var(--dim)]">From pay in {d.projection.weeksWithEntries} of {d.projection.weeksElapsed} weeks, carried to 52. A pace, not a promise.</span>
              </p>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--dim)]">{d.note}</p>
        </div>
      )}
    </section>
  );
}


// ---------- Receipt Book ------------------------------------------------------
// The driver's own receipt ledger for tax time (2026-12-08): snap a
// photo of a receipt (or type it in — the photo is optional), pick
// what it was for, and the app keeps the deductible figure — meals
// at 80% of the food and its tax (the DOT driver rate), fuel /
// supplies / other at 100%, personal stored but never counted. The
// year's deductible total rolls into the Quarterly Tax card, and the
// whole year downloads as one CSV. Owner-operators and 1099 drivers
// only — the server gates it (receiptBook.ts) and a W-2 driver sees
// the plain reason instead of a book that would mislead them.
// Design law: big tap targets, plain words, one action per surface.

const RECEIPT_CATS = [
  { id: "meals", label: "Meals" },
  { id: "fuel", label: "Fuel" },
  { id: "supplies", label: "Supplies" },
  { id: "other", label: "Other" },
  { id: "personal", label: "Personal" },
] as const;
type ReceiptCat = (typeof RECEIPT_CATS)[number]["id"];

// ---- Paid In meters (x's build, 2026-12-21) -------------------------------
// "A meter or something to show how much you paid in individual
// account like escrow and registration and truck payment trailer
// payments" — widened same day to ALL payments with a payoff day,
// for owner-operators AND company lease drivers (no role gate).
// Big bars, plain words, one tap opens the dated lines. Lines are
// entered by hand from statements; the server recomputes every
// meter on save (paidIn.ts).

type PaidInAccountView = Awaited<ReturnType<typeof api.getPaidIn>>["accounts"][number];

function paidInDateLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

export function PaidInPanel({ setBanner }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["paid-in"], queryFn: () => api.getPaidIn({}) });
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newPreset, setNewPreset] = useState("custom");
  const [lineDate, setLineDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lineAmount, setLineAmount] = useState("");
  const [lineNote, setLineNote] = useState("");

  const accounts = q.data?.accounts ?? [];
  const presets = q.data?.presets ?? [];
  const driverKind = q.data?.driverKind ?? null;
  const metersOn = q.data?.metersOn ?? false;

  async function setKind(kind: "company" | "company_lease" | "owner_operator" | null, optIn: boolean | null, msg: string) {
    setBusy(true);
    try {
      await api.setPaidInKind({ kind, optIn });
      await queryClient.invalidateQueries({ queryKey: ["paid-in"] });
      setBanner(msg);
    } catch {
      setBanner("Couldn't save that just now — try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function save(next: PaidInAccountView[], doneMsg: string) {
    setBusy(true);
    try {
      const r = await api.savePaidIn({
        accounts: next.map((a) => ({
          id: a.id, preset: a.preset, name: a.name, goal: a.goal, rate: a.rate,
          frequency: a.frequency, startDate: a.startDate, lines: a.lines,
        })),
      });
      queryClient.setQueryData(["paid-in"], (old: typeof q.data) =>
        old ? { ...old, accounts: r.accounts } : old,
      );
      setBanner(doneMsg);
    } catch {
      setBanner("Couldn't save Paid In just now — try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const patchAccount = (id: string, patch: Partial<PaidInAccountView>, msg: string) =>
    save(accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)), msg);

  return (
    <Section title="🎯 Paid In — payoff meters" ariaLabel="Paid In payoff meters" defaultOpen>
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        Every payment with a payoff day, one meter each — escrow, registration, truck, trailer, loans.
        Tap a meter to see the dated lines and add the next payment. For owner-operators and company lease drivers alike.
      </p>
      {q.isLoading && <p className="mt-2 text-sm text-[var(--dim)]">Reading your Paid In meters…</p>}
      {q.isError && <p className="mt-2 text-sm text-[var(--dim)]">Couldn't read Paid In just now — try again in a moment.</p>}
      {q.data && !driverKind && (
        <div className="mt-3 space-y-2">
          <p className="font-condensed text-lg font-bold">First — which one are you?</p>
          {(q.data.kinds ?? []).map((k) => (
            <button key={k.key} type="button" disabled={busy}
              className="btn-press block min-h-[64px] w-full rounded-2xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-3 text-left disabled:opacity-50"
              aria-label={`I am a ${k.label}`}
              onClick={() => setKind(k.key as "company" | "company_lease" | "owner_operator", null,
                k.key === "company_lease" ? "Company lease purchase — your Paid In meters are on." : `${k.label} saved — turn Paid In on any time below.`)}>
              <span className="block font-condensed text-xl font-bold">{k.label}</span>
              <span className="block text-sm text-[var(--dim)]">{k.detail}</span>
            </button>
          ))}
          <p className="text-xs text-[var(--dim)]">One tap, asked once. You can change it later right here. Nothing else in the app waits on this.</p>
        </div>
      )}
      {q.data && driverKind && !metersOn && (
        <div className="mt-3">
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Paid In is off for now. Turn it on if you have equipment or paperwork payments to track —
            monthly registration, insurance, equipment, permits, a loan.
          </p>
          <button type="button" disabled={busy}
            className="btn-neon btn-press mt-2 min-h-[56px] w-full rounded-2xl px-4 py-3 font-condensed text-lg font-bold disabled:opacity-50"
            onClick={() => setKind(null, true, "Paid In is on — your meters are below.")}>
            🎯 I have payments to track — turn on Paid In
          </button>
        </div>
      )}
      {driverKind && metersOn && (<>
      <div className="mt-3 space-y-3">
        {accounts.map((a) => {
          const open = openId === a.id;
          const icon = presets.find((p) => p.key === a.preset)?.icon ?? "🎯";
          return (
            <div key={a.id} className="dash-meter p-3.5">
              <button
                type="button"
                className="btn-press block min-h-[64px] w-full text-left"
                aria-expanded={open}
                aria-label={`${open ? "Close" : "Open"} ${a.name} meter`}
                onClick={() => setOpenId(open ? null : a.id)}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-condensed text-xl font-bold">{icon} {a.name}</span>
                  <span className="font-condensed text-xl font-bold tnum">
                    {money(a.paid)}{a.goal != null ? <span className="text-sm text-[var(--dim)]"> of {money(a.goal)}</span> : null}
                  </span>
                </span>
                {a.goal != null ? (
                  <>
                    <span className="mt-2 block h-4 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]" role="img" aria-label={`${a.name}: ${a.percent ?? 0}% paid, ${money(a.left ?? 0)} left`}>
                      <span className="block h-full rounded-full" style={{ width: `${Math.min(100, a.percent ?? 0)}%`, background: "linear-gradient(92deg,var(--neon-a),var(--neon-b))" }} />
                    </span>
                    <span className="mt-1.5 flex flex-wrap justify-between gap-2 text-sm font-semibold">
                      <span>{a.percent ?? 0}% paid</span>
                      <span>{a.paidOff ? "✅ Paid off" : `${money(a.left ?? 0)} left`}</span>
                    </span>
                  </>
                ) : (
                  <span className="mt-1 block text-sm font-semibold text-[var(--dim)]">Paid so far — no payoff total, no finish line</span>
                )}
                <span className="mt-1 block text-sm text-[var(--dim)]">
                  {a.rate != null ? `${money(a.rate)} / ${a.frequency === "monthly" ? "month" : "week"}` : "Payment varies"}
                  {a.payoffDate ? ` · payoff about ${paidInDateLabel(a.payoffDate)} (${a.paymentsLeft} payments left)` : ""}
                  {a.goal != null && !a.paidOff && a.rate == null ? " · set a payment amount to see a payoff date" : ""}
                  {" · "}{open ? "tap to close" : "tap for lines"}
                </span>
              </button>

              {open && (
                <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
                  {a.lines.length === 0 && <p className="text-sm text-[var(--dim)]">No payments logged yet — add the first one below.</p>}
                  {a.lines.map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{paidInDateLabel(l.date)}</span>
                      <span className="tnum font-bold">{money(l.amount)}</span>
                      {l.note && <span className="text-[var(--dim)]">{l.note}</span>}
                      <button
                        type="button"
                        className={smallBtn + " ml-auto min-h-[44px]"}
                        disabled={busy}
                        aria-label={`Remove ${money(l.amount)} line from ${a.name}`}
                        onClick={() => patchAccount(a.id, { lines: a.lines.filter((x) => x.id !== l.id) }, "Line removed — meter updated.")}
                      >
                        Remove
                      </button>
                    </div>
                  ))}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className={labelCls}>Payment date</span>
                      <input type="date" className={inputCls + " min-h-[48px]"} value={lineDate} onChange={(e) => setLineDate(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Amount $</span>
                      <input inputMode="decimal" className={inputCls + " min-h-[48px]"} value={lineAmount} onChange={(e) => setLineAmount(e.target.value)} placeholder="400" />
                    </label>
                  </div>
                  <label className="block">
                    <span className={labelCls}>Note (optional)</span>
                    <input className={inputCls + " min-h-[48px]"} value={lineNote} onChange={(e) => setLineNote(e.target.value)} placeholder="Week 4 statement" />
                  </label>
                  <button
                    type="button"
                    className="btn-neon btn-press min-h-[52px] w-full rounded-2xl px-4 py-3 font-condensed text-lg font-bold disabled:opacity-50"
                    disabled={busy || !(Number(lineAmount) > 0) || !lineDate}
                    onClick={() => {
                      const amount = Number(lineAmount);
                      setLineAmount(""); setLineNote("");
                      patchAccount(a.id, {
                        lines: [...a.lines, { id: `line-${Date.now().toString(36)}`, date: lineDate, amount, note: lineNote.trim() }],
                      }, `Added ${money(amount)} to ${a.name}.`);
                    }}
                  >
                    ➕ Add payment to {a.name}
                  </button>

                  <details>
                    <summary className="min-h-[44px] cursor-pointer py-2 font-bold">Account settings — name, payoff total, payment</summary>
                    <div className="mt-2 space-y-2">
                      <label className="block">
                        <span className={labelCls}>Name</span>
                        <input className={inputCls + " min-h-[48px]"} defaultValue={a.name} key={`name-${a.id}-${a.name}`}
                          onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== a.name) patchAccount(a.id, { name: e.target.value.trim() }, "Account renamed."); }} />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className={labelCls}>Payoff total $ (blank = none)</span>
                          <input inputMode="decimal" className={inputCls + " min-h-[48px]"} defaultValue={a.goal ?? ""} key={`goal-${a.id}-${a.goal ?? ""}`}
                            onBlur={(e) => { const v = Number(e.target.value); patchAccount(a.id, { goal: v > 0 ? v : null }, "Payoff total saved."); }} />
                        </label>
                        <label className="block">
                          <span className={labelCls}>Payment $ (blank = varies)</span>
                          <input inputMode="decimal" className={inputCls + " min-h-[48px]"} defaultValue={a.rate ?? ""} key={`rate-${a.id}-${a.rate ?? ""}`}
                            onBlur={(e) => { const v = Number(e.target.value); patchAccount(a.id, { rate: v > 0 ? v : null }, "Payment amount saved."); }} />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className={labelCls}>How often</span>
                          <select className={inputCls + " min-h-[48px]"} value={a.frequency}
                            onChange={(e) => patchAccount(a.id, { frequency: e.target.value as "weekly" | "monthly" }, "Payment schedule saved.")}>
                            <option value="weekly">Weekly</option>
                            <option value="monthly">Monthly</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className={labelCls}>Start date</span>
                          <input type="date" className={inputCls + " min-h-[48px]"} defaultValue={a.startDate ?? ""} key={`start-${a.id}-${a.startDate ?? ""}`}
                            onBlur={(e) => patchAccount(a.id, { startDate: e.target.value || null }, "Start date saved.")} />
                        </label>
                      </div>
                      <button
                        type="button"
                        className={smallBtn + " min-h-[48px] w-full"}
                        disabled={busy}
                        onClick={() => { setOpenId(null); save(accounts.filter((x) => x.id !== a.id), `${a.name} removed from Paid In.`); }}
                      >
                        Remove this account
                      </button>
                    </div>
                  </details>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="min-w-[200px] flex-1">
          <span className={labelCls}>Add another payoff account</span>
          <select className={inputCls + " min-h-[52px]"} value={newPreset} onChange={(e) => setNewPreset(e.target.value)} aria-label="New Paid In account type">
            {presets.map((p) => <option key={p.key} value={p.key}>{p.icon} {p.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="btn-neon btn-press min-h-[52px] rounded-2xl px-5 py-3 font-condensed text-lg font-bold disabled:opacity-50"
          disabled={busy}
          onClick={() => {
            const preset = presets.find((p) => p.key === newPreset);
            const id = `acct-${Date.now().toString(36)}`;
            setOpenId(id);
            save([...accounts, {
              id, preset: newPreset, name: preset?.label.replace(" (no payoff)", "") ?? "Custom account",
              goal: null, rate: null, frequency: (preset?.frequency === "monthly" ? "monthly" : "weekly") as "weekly" | "monthly", startDate: null, lines: [],
              paid: 0, left: null, percent: null, payoffDate: null, paymentsLeft: null, paidOff: false,
            }], "Account added — set its payoff total and add payments.");
          }}
        >
          ➕ Add account
        </button>
      </div>
      <details className="mt-4">
        <summary className="min-h-[44px] cursor-pointer py-2 font-bold">Paid In settings — driver kind & on/off</summary>
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className={labelCls}>I am a…</span>
            <select className={inputCls + " min-h-[52px]"} value={driverKind ?? ""} aria-label="Driver kind"
              onChange={(e) => setKind(e.target.value as "company" | "company_lease" | "owner_operator", null, "Driver kind saved.")}>
              {(q.data?.kinds ?? []).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
          </label>
          <button type="button" disabled={busy} className={smallBtn + " min-h-[52px] w-full"}
            onClick={() => setKind(null, false, "Paid In turned off — your meters and lines stay saved.")}>
            Turn Paid In off (meters stay saved)
          </button>
        </div>
      </details>
      </>)}
      {q.data && <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">{q.data.note}</p>}
    </Section>
  );
}

export function ReceiptBookPanel({ setBanner }: { setBanner: Banner; lang?: Lang }) {
  const queryClient = useQueryClient();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const q = useQuery({ queryKey: ["receipt-book", year], queryFn: () => api.getReceiptBook({ year }) });
  const d = q.data;

  const todayIso = () => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  };
  const [formOpen, setFormOpen] = useState(false);
  const [date, setDate] = useState(todayIso);
  const [vendor, setVendor] = useState("");
  const [category, setCategory] = useState<ReceiptCat>("meals");
  const [total, setTotal] = useState("");
  const [food, setFood] = useState("");
  const [notFood, setNotFood] = useState("");
  const [foodTax, setFoodTax] = useState("");
  const [photo, setPhoto] = useState<{ base64: string; mime: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["receipt-book"] });
    void queryClient.invalidateQueries({ queryKey: ["quarterly-tax"] });
  };

  async function onPhotoFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const enc = await fileToBase64(f);
    setPhoto({ base64: enc.dataBase64, mime: enc.mimeType || f.type || "image/jpeg" });
  }

  const numOrNull = (s: string) => {
    const n = parseFloat(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  async function save() {
    const totalNum = parseFloat(total);
    if (!date) {
      setBanner("Pick the date on the receipt first.");
      return;
    }
    if (!Number.isFinite(totalNum) || totalNum <= 0) {
      setBanner("Type the receipt total — the full amount on the receipt.");
      return;
    }
    setBusy(true);
    try {
      const r = await api.addReceipt({
        spentAt: `${date}T12:00:00.000Z`,
        category,
        vendor: vendor.trim() || null,
        total: totalNum,
        foodAmount: category === "meals" ? numOrNull(food) : null,
        nonFoodAmount: category === "meals" ? numOrNull(notFood) : null,
        foodTaxAmount: category === "meals" ? numOrNull(foodTax) : null,
        notes: null,
        photoDataBase64: photo?.base64 ?? null,
        photoMime: photo?.mime ?? null,
      });
      setBanner(
        r.deductible > 0
          ? `Receipt saved — ${money(r.deductible)} of it counts toward your taxes.`
          : "Receipt saved — personal receipts are kept for your records and don't count toward taxes.",
      );
      setVendor("");
      setTotal("");
      setFood("");
      setNotFood("");
      setFoodTax("");
      setPhoto(null);
      setFormOpen(false);
      refresh();
    } catch {
      setBanner("Couldn't save that receipt — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadYear() {
    try {
      const r = await api.exportReceiptBook({ year });
      downloadTextFile(r.filename, r.csv, "text/csv");
      setBanner(`${year} Receipt Book downloaded — ${r.count} receipt${r.count === 1 ? "" : "s"}, ${money(r.deductibleTotal)} deductible.`);
    } catch {
      setBanner("Couldn't build the download — try again in a moment.");
    }
  }

  const fmtDate = (iso: string) => {
    const dt = new Date(iso);
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };

  return (
    <Section title="🧾 Receipt Book" ariaLabel="Receipt Book — your receipts and what they deduct at tax time">
      {q.isLoading && <p className="mt-1 text-sm text-[var(--dim)]">Opening your Receipt Book…</p>}
      {!q.isLoading && !d && <p className="mt-1 text-sm text-[var(--dim)]">The Receipt Book couldn&apos;t load — try again in a moment.</p>}

      {d && !d.allowed && (
        <div className="mt-1">
          <p className="text-sm leading-relaxed text-[var(--dim)]">{d.reason}</p>
          {d.seatRole === "driver" && (
            <button
              type="button"
              className="btn-press btn-neon mt-3 w-full rounded-xl px-4 py-3.5 text-base font-bold"
              aria-label="I am paid on a 1099 — open my Receipt Book"
              onClick={() => {
                void api
                  .setReceiptBookTaxLane({ lane: "1099" })
                  .then((r) => {
                    setBanner(r.allowed ? "Receipt Book open — you're set as paid on a 1099." : r.reason);
                    refresh();
                  })
                  .catch(() => setBanner("Couldn't set that — try again."));
              }}
            >
              I&apos;m paid on a 1099 — open my Receipt Book
            </button>
          )}
        </div>
      )}

      {d && d.allowed && (
        <div className="mt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              Every receipt you keep here, with what it deducts. Meals count at 80% of the food and its tax — the DOT driver rate. These totals roll into your Quarterly Tax card.
            </p>
            <label className="flex items-center gap-2 text-sm font-semibold">
              Year
              <select
                className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-2 text-sm font-bold text-[var(--text)]"
                value={year}
                aria-label="Year for the Receipt Book"
                onChange={(e) => setYear(parseInt(e.target.value, 10) || new Date().getFullYear())}
              >
                {[...new Set([new Date().getFullYear(), year, ...d.availableYears])].sort((a, b) => b - a).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-condensed text-base font-bold">{year} deductible so far</span>
              <span className="font-condensed text-2xl font-bold tnum">{money(d.yearTotals.deductible)}</span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {d.yearTotals.count} receipt{d.yearTotals.count === 1 ? "" : "s"} · {money(d.yearTotals.spent)} spent
            </p>
            <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
              {d.quarters.map((qq, i) => (
                <div key={i} className="rounded-lg bg-[var(--surface)] px-1 py-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Q{i + 1}</div>
                  <div className="text-sm font-bold tnum">{money(qq.deductible)}</div>
                </div>
              ))}
            </div>
          </div>

          {!formOpen && (
            <button
              type="button"
              className="btn-press btn-neon mt-3 w-full rounded-xl px-4 py-3.5 text-base font-bold"
              aria-label="Add a receipt"
              onClick={() => setFormOpen(true)}
            >
              + Add a receipt
            </button>
          )}

          {formOpen && (
            <div className="mt-3 rounded-xl border border-[var(--border)] p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="rb-date">Date</label>
                  <input id="rb-date" type="date" className={inputCls} value={date} aria-label="Receipt date" onChange={(e) => setDate(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rb-vendor">Store / vendor</label>
                  <input id="rb-vendor" className={inputCls} value={vendor} aria-label="Store or vendor" placeholder="Walmart, Love's…" onChange={(e) => setVendor(e.target.value)} />
                </div>
              </div>

              <span className={`${labelCls} mt-3`}>What was it for?</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Receipt category">
                {RECEIPT_CATS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={category === c.id}
                    aria-label={`Category: ${c.label}`}
                    onClick={() => setCategory(c.id)}
                    className={`btn-press rounded-xl px-4 py-3 text-sm font-bold ${category === c.id ? "btn-neon" : "bg-[var(--surface2)] border border-[var(--border)]"}`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="mt-3">
                <label className={labelCls} htmlFor="rb-total">Receipt total ($)</label>
                <input id="rb-total" type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={total} aria-label="Receipt total in dollars" placeholder="125.21" onChange={(e) => setTotal(e.target.value)} />
              </div>

              {category === "meals" && (
                <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-3">
                  <p className="text-sm font-semibold">Split the meal receipt — only the food counts.</p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls} htmlFor="rb-food">Food ($)</label>
                      <input id="rb-food" type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={food} aria-label="Food amount in dollars" placeholder="114.89" onChange={(e) => setFood(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="rb-notfood">Not food ($)</label>
                      <input id="rb-notfood" type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={notFood} aria-label="Not food amount in dollars" placeholder="3.18" onChange={(e) => setNotFood(e.target.value)} />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="rb-foodtax">Tax on the food ($)</label>
                      <input id="rb-foodtax" type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={foodTax} aria-label="Tax on the food in dollars" placeholder="6.89" onChange={(e) => setFoodTax(e.target.value)} />
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                    Add up the food lines, then the tax on just the food. 80% of food + its tax is your deduction. No split handy? Leave these blank — 80% of the total counts.
                  </p>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className={`${smallBtn} cursor-pointer px-4 py-3`} aria-label="Add a photo of the receipt (optional)">
                  {photo ? "📷 Photo added — tap to change" : "📷 Add a photo (optional)"}
                  <input type="file" accept="image/jpeg,image/png" className="hidden" aria-label="Receipt photo" onChange={(e) => void onPhotoFile(e)} />
                </label>
                {photo && (
                  <button type="button" className="text-xs font-bold underline" aria-label="Remove the photo" onClick={() => setPhoto(null)}>
                    Remove photo
                  </button>
                )}
              </div>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="btn-press btn-neon flex-1 rounded-xl px-4 py-3.5 text-base font-bold"
                  aria-label="Save this receipt"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {busy ? "Saving…" : "Save receipt"}
                </button>
                <button
                  type="button"
                  className={`${smallBtn} px-4 py-3.5`}
                  aria-label="Cancel adding a receipt"
                  onClick={() => setFormOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 space-y-2">
            {d.receipts.map((r) => (
              <div key={r.id} className="flex items-start justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">
                    {r.vendor || r.categoryLabel} <span className="font-normal text-[var(--dim)]">· {r.categoryLabel} · {fmtDate(r.spentAt)}</span>
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {r.category === "personal"
                      ? `${money(r.total)} — personal, doesn't count`
                      : `${money(r.total)} → ${money(r.deductible)} counts`}
                    {r.hasPhoto && r.photoUrl ? (
                      <>
                        {" · "}
                        <a href={r.photoUrl} target="_blank" rel="noreferrer" className="font-bold underline" aria-label={`See the photo for the ${r.categoryLabel} receipt at ${r.vendor ?? "this vendor"}`}>
                          Photo
                        </a>
                      </>
                    ) : r.hasPhoto ? " · Photo on file" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="shrink-0 text-xs font-bold underline"
                  aria-label={`Delete the ${r.categoryLabel} receipt${r.vendor ? ` at ${r.vendor}` : ""} for ${money(r.total)}`}
                  onClick={() => {
                    void api
                      .deleteReceipt({ id: r.id })
                      .then(() => {
                        setBanner("Receipt deleted.");
                        refresh();
                      })
                      .catch(() => setBanner("Couldn't delete that receipt — try again."));
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
            {d.receipts.length === 0 && !q.isLoading && (
              <p className="text-sm text-[var(--dim)]">No receipts for {year} yet — tap “Add a receipt” and your first one takes ten seconds.</p>
            )}
          </div>

          {d.receipts.length > 0 && (
            <button
              type="button"
              className={`${smallBtn} mt-3 w-full px-4 py-3`}
              aria-label={`Download the ${year} Receipt Book as a spreadsheet file`}
              onClick={() => void downloadYear()}
            >
              ⬇ Download {year} — one file for tax time (CSV)
            </button>
          )}

          <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
            A record for tax time, not tax advice and not a filing. Keep each dollar in one place: a receipt saved here should not also be logged as an expense or a fuel purchase, or it counts twice on the Quarterly Tax card.
          </p>
        </div>
      )}
    </Section>
  );
}
