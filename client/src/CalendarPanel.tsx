// CalendarPanel.tsx — the Driver Calendar (Wave 2 item 10.5).
//
// Its OWN top-level tab — not a card on another page. One calendar
// per driver: bound loads (whatever door they came through),
// off-duty blocks, home-time deadlines, credential expiries with
// their 60/30/7 renewal warnings, and paydays from the fleet's
// stated cycle. Week = working view, month = planning view; the
// top answers "What's my next move?"
//
// Desk roles (owner / dispatch) get a Fleet toggle: the fleet
// grid (drivers as rows over the week), the approval queues
// (time-off, release requests), reassignments with the owner's
// refusal override, and — owner only — the calendar settings
// (dispatch mode, safety window, pay cycle).
//
// Every button here is a real action call. All the rules — the
// safety window, consent, override authority, the item-9 gate —
// live server-side; this panel renders records and sends answers.
// No rate or money figure ever appears: the server doesn't send
// any on these payloads.

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
  DEFAULT_PAYDAY_WEEKDAY,
  PAYDAY_WEEKDAY_NAMES,
  mostRecentWeekdayIso,
  paydayChoiceDefaults,
  paydayWords,
  type PayCycleChoice,
} from "./myPayday";
import {
  ADD_MY_OWN_CATEGORIES,
  HOME_TIME_REASONS,
  addMyOwnFlow,
  addMyOwnNote,
  homeTimeStatusWords,
  type AddMyOwnCategory,
  type HomeTimeReason,
} from "./myEvents";

type CalData = ApiResponse<typeof api, "getCalendar">;
type CalEvent = CalData["events"][number];
type FleetData = ApiResponse<typeof api, "getFleetCalendar">;
type FleetDriver = FleetData["drivers"][number];

const BTN = "btn-press rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-bold disabled:opacity-50";
const BTN_PRIMARY = "btn-neon btn-press rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-50";
const BTN_DANGER = "btn-press rounded-xl bg-[var(--danger)] px-3.5 py-2.5 text-sm font-bold text-white disabled:opacity-50";
const INPUT = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm";
const SECTION = "glass-panel p-4";

const DAY_MS = 86_400_000;

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function startOfWeek(d: Date): Date {
  const x = startOfDay(d);
  x.setDate(x.getDate() - x.getDay());
  return x;
}
function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function chipCls(e: { kind: string; state: string | null; eventType?: string | null }): string {
  switch (e.kind) {
    case "user_event":
      // The driver's own events (migration 0145): home time reads
      // like time off, maintenance warns amber, the rest sit calm.
      if (e.eventType === "home_time") return "bg-emerald-500/20 text-emerald-200";
      if (e.eventType === "payday") return "bg-emerald-500/20 text-emerald-200";
      if (e.eventType === "maintenance") return "bg-amber-500/20 text-amber-200";
      if (e.eventType === "appointment") return "bg-violet-500/20 text-violet-200";
      return "bg-[var(--surface2)] text-[var(--text)]";
    case "load":
      if (e.state === "offered") return "border border-dashed border-amber-400/70 bg-amber-500/15 text-amber-200";
      if (e.state === "locked") return "bg-red-500/20 text-red-200";
      return "bg-[var(--accent)]/20 text-[var(--text)]";
    case "off_duty":
      return "bg-emerald-500/20 text-emerald-200";
    case "off_duty_pending":
      return "border border-dashed border-emerald-400/60 bg-emerald-500/10 text-emerald-200";
    case "commitment":
      return "bg-violet-500/20 text-violet-200";
    case "credential_expiry":
      return "bg-red-500/25 text-red-100 font-bold";
    case "credential_warning":
      return "bg-amber-500/20 text-amber-200";
    case "payday":
      return e.state === "paid" ? "bg-emerald-500/20 text-emerald-200" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]";
    case "statement":
      return "bg-sky-500/20 text-sky-200";
    default:
      return "bg-[var(--surface)] text-[var(--text)]";
  }
}

function chipLabel(e: CalEvent): string {
  switch (e.kind) {
    case "load":
      return `🚛 ${e.title}`;
    case "off_duty":
      return `🏠 ${e.title}`;
    case "off_duty_pending":
      return `🏠 ${e.title} (pending)`;
    case "commitment":
      return `⏰ ${e.title}`;
    case "credential_expiry":
      return `🪪 ${e.title}`;
    case "credential_warning":
      return `⚠️ ${e.title}`;
    case "payday":
      return e.state === "paid" ? "💵 Payday — paid" : "💵 Payday — expected";
    case "statement":
      return "🧾 Statement day";
    case "user_event": {
      const meta = USER_EVENT_TYPES.find((t) => t.value === e.eventType);
      return `${meta?.icon ?? "🗓️"} ${e.title}`;
    }
    default:
      return e.title;
  }
}

/** Bucket events onto local days; multi-day events (off-duty
 * blocks, loads with pickup→delivery spans) chip every day they
 * touch inside the visible window. */
function bucketEvents(events: CalEvent[], days: Date[]): Map<string, CalEvent[]> {
  const map = new Map<string, CalEvent[]>();
  const first = days[0]!.getTime();
  const last = days[days.length - 1]!.getTime() + DAY_MS - 1;
  for (const e of events) {
    const start = Math.max(new Date(e.at).getTime(), first);
    const end = Math.min(e.endAt ? new Date(e.endAt).getTime() : new Date(e.at).getTime(), last);
    if (end < first || start > last) continue;
    let t = startOfDay(new Date(start)).getTime();
    const endDay = startOfDay(new Date(end)).getTime();
    while (t <= endDay) {
      const k = dayKey(new Date(t));
      const arr = map.get(k) ?? [];
      arr.push(e);
      map.set(k, arr);
      t += DAY_MS;
    }
  }
  return map;
}

type HtPrompt = {
  summary: string;
  retry: (reason: string) => void;
};

/** The driver's own event types (migration 0145) — the small set
 *  the Add-an-event form offers. Home time first: it's the one the
 *  driver asked for. */
const USER_EVENT_TYPES = [
  { value: "home_time", label: "Home time", icon: "🏠" },
  { value: "appointment", label: "Appointment", icon: "📌" },
  { value: "personal", label: "Personal", icon: "🗓️" },
  { value: "maintenance", label: "Maintenance", icon: "🔧" },
  { value: "payday", label: "Payday", icon: "💵" },
  { value: "other", label: "Other", icon: "📍" },
] as const;

type UserEventType = (typeof USER_EVENT_TYPES)[number]["value"];

export function CalendarPanel({ onOpenCredential, onOpenLoad }: { onOpenCredential: () => void; onOpenLoad: (loadId: number) => void }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState<Date>(() => startOfWeek(new Date()));
  const [fleetMode, setFleetMode] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string>(() => dayKey(new Date()));
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [htPrompt, setHtPrompt] = useState<HtPrompt | null>(null);
  const [htReason, setHtReason] = useState("");
  // The driver's own event being edited (from a tap on its day
  // detail row) — the editor renders in the day detail, where he
  // tapped. Null = no edit open.
  const [editingEvent, setEditingEvent] = useState<CalEvent | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const windowStart = view === "week" ? startOfWeek(anchor) : startOfMonth(anchor);
  const windowEnd = view === "week" ? addDays(windowStart, 7) : new Date(windowStart.getFullYear(), windowStart.getMonth() + 1, 1);
  // Month grid alignment (x, 2026-12-28: Dec 24 showed under TUE):
  // the header row starts Sunday, so the grid must start on the
  // Sunday ON OR BEFORE the 1st — rendering day 1 in the first
  // cell put every date under the wrong weekday whenever the 1st
  // wasn't a Sunday. Pad to whole weeks on both ends; the padded
  // days render dimmed (inMonth=false below).
  const gridStart = view === "week" ? windowStart : startOfWeek(windowStart);
  const gridEnd = view === "week" ? windowEnd : addDays(startOfWeek(addDays(windowEnd, -1)), 7);
  const fromIso = gridStart.toISOString();
  const toIso = gridEnd.toISOString();
  const days = useMemo(() => {
    const out: Date[] = [];
    // Calendar arithmetic, not +DAY_MS: a DST shift must not move
    // a cell onto the wrong date.
    for (let d = gridStart; d < gridEnd; d = addDays(d, 1)) out.push(d);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromIso, toIso]);

  const calQuery = useQuery({
    queryKey: ["calendar", fromIso, toIso],
    // The device offset rides along so hand-typed load appointment
    // text ("Nov 24, 2026 9:00 PM") lands at that LOCAL time, not
    // five hours early as UTC (2026-11-24 fix).
    queryFn: () => api.getCalendar({ fromIso, toIso, utcOffsetMinutes: new Date().getTimezoneOffset() }),
  });
  const cal = calQuery.data;
  const isDesk = cal?.myRole === "owner" || cal?.myRole === "dispatch";

  const fleetWeekStart = startOfWeek(new Date());
  const fleetQuery = useQuery({
    queryKey: ["fleet-calendar", fleetWeekStart.toISOString()],
    queryFn: () => api.getFleetCalendar({ fromIso: fleetWeekStart.toISOString(), toIso: addDays(fleetWeekStart, 7).toISOString() }),
    enabled: fleetMode && isDesk,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["calendar"] });
    void queryClient.invalidateQueries({ queryKey: ["fleet-calendar"] });
    void queryClient.invalidateQueries({ queryKey: ["load-board"] });
    void queryClient.invalidateQueries({ queryKey: ["loads"] });
  };

  const act = async (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => {
    setBusy(key);
    try {
      const res = await fn();
      if (!res.ok) {
        setBanner(res.error ?? "That didn't go through.");
        return false;
      }
      setBanner(success);
      refresh();
      return true;
    } catch {
      setBanner("That didn't go through — check your connection and try again.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  // Same home-time override flow as the load board: the first
  // call goes without an override; if the server stops it over a
  // home-time commitment, the driver/desk confirms with a reason
  // and the call retries sealed with that reason.
  const actHt = async (
    key: string,
    call: (override: { reason: string } | null) => Promise<{ ok: boolean; error: string | null; homeTimeWarning?: { summary: string } | null }>,
    success: string,
    override: { reason: string } | null = null,
  ) => {
    setBusy(key);
    try {
      const res = await call(override);
      if (!res.ok) {
        if (res.homeTimeWarning) {
          setHtPrompt({
            summary: res.homeTimeWarning.summary,
            retry: (reason: string) => void actHt(key, call, success, { reason }),
          });
          setBanner(res.error ?? res.homeTimeWarning.summary);
        } else {
          setBanner(res.error ?? "That didn't go through.");
        }
        return;
      }
      setHtPrompt(null);
      setBanner(success);
      refresh();
    } catch {
      setBanner("That didn't go through — check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const stepWindow = (dir: 1 | -1) => {
    setAnchor((a) => (view === "week" ? addDays(a, 7 * dir) : new Date(a.getFullYear(), a.getMonth() + dir, 1)));
  };

  const buckets = useMemo(() => bucketEvents(cal?.events ?? [], days), [cal, days]);
  const selectedEvents = (cal?.events ?? []).filter((e) => {
    const start = dayKey(new Date(e.at));
    const end = e.endAt ? dayKey(new Date(e.endAt)) : start;
    return selectedDay >= start && selectedDay <= end;
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-condensed text-2xl font-bold">📅 Calendar</h2>
          {/* SCHEDULE WORKSPACE (Five Workspaces naming pass,
              2026-11-15): the Calendar tab is the Schedule
              workspace's home — calendar + home time. */}
          <p className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Schedule workspace — calendar + home time</p>
        </div>
        {isDesk && (
          <div className="flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5" role="tablist" aria-label="Calendar view owner">
            <button type="button" className={`rounded-full px-3 py-1.5 text-xs font-bold ${!fleetMode ? "bg-[var(--accent)] text-white" : "text-[var(--dim)]"}`} onClick={() => setFleetMode(false)}>
              Mine
            </button>
            <button type="button" className={`rounded-full px-3 py-1.5 text-xs font-bold ${fleetMode ? "bg-[var(--accent)] text-white" : "text-[var(--dim)]"}`} onClick={() => setFleetMode(true)}>
              Fleet
            </button>
          </div>
        )}
      </div>

      {banner && (
        <p className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface2)] px-3 py-2.5 text-sm leading-relaxed" role="status">
          {banner}
        </p>
      )}

      {htPrompt && (
        <section className={`${SECTION} border-amber-400/50`} aria-label="Home-time override">
          <div className="text-xs font-bold uppercase tracking-widest text-amber-300">Home-time conflict</div>
          <p className="mt-1 text-sm leading-relaxed">{htPrompt.summary}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Binding it anyway takes a reason — it's sealed on the record and the other side is notified.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input className="min-w-[200px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm" value={htReason} onChange={(e) => setHtReason(e.target.value)} placeholder="Reason for the override" aria-label="Override reason" maxLength={300} />
            <button
              type="button"
              disabled={!htReason.trim() || busy != null}
              className={BTN_PRIMARY}
              onClick={() => {
                const r = htReason.trim();
                setHtReason("");
                htPrompt.retry(r);
              }}
            >
              Bind it anyway
            </button>
            <button type="button" className={BTN} onClick={() => setHtPrompt(null)}>
              Leave it
            </button>
          </div>
        </section>
      )}

      {!fleetMode && (
        <>
          {/* Next move */}
          <section className={SECTION} aria-label="Your next move">
            <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">What's my next move?</div>
            {calQuery.isLoading ? (
              <p className="mt-2 text-sm text-[var(--dim)]">Reading your calendar…</p>
            ) : cal?.nextMove ? (
              <>
                <p className="mt-1 text-base leading-relaxed">
                  🚛 <strong>{cal.nextMove.lane}</strong> — {fmtWhen(cal.nextMove.at)}
                  <span className="text-[var(--dim)]"> · committed work</span>
                </p>
                {cal.nextMove.loadId != null && (
                  <button type="button" className={`${BTN} mt-2`} onClick={() => onOpenLoad(cal.nextMove!.loadId!)}>
                    Open load
                  </button>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">Nothing bound right now. Offers, time-off and deadlines will show here as they land.</p>
            )}
            {cal?.companyName && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                {cal.companyName}
                {cal.settings ? ` · dispatch mode: ${cal.settings.dispatchMode === "assigned" ? "Assigned (loads land committed)" : "Offered (you answer each load)"} · decline cutoff ${cal.settings.safetyWindowHours}h before pickup` : ""}
              </p>
            )}
          </section>

          {/* Waiting on the driver */}
          <DriverQueues
            cal={cal}
            busy={busy}
            act={act}
            actHt={actHt}
          />

          {/* The grid */}
          <section className={SECTION} aria-label="Calendar grid">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5" role="tablist" aria-label="Week or month">
                <button
                  type="button"
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${view === "week" ? "bg-[var(--accent)] text-white" : "text-[var(--dim)]"}`}
                  onClick={() => {
                    setView("week");
                    setAnchor(startOfWeek(new Date()));
                  }}
                >
                  Week
                </button>
                <button
                  type="button"
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${view === "month" ? "bg-[var(--accent)] text-white" : "text-[var(--dim)]"}`}
                  onClick={() => {
                    setView("month");
                    setAnchor(startOfMonth(new Date()));
                  }}
                >
                  Month
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className={BTN} aria-label="Previous" onClick={() => stepWindow(-1)}>
                  ‹
                </button>
                <span className="min-w-[130px] text-center font-condensed text-base font-bold">
                  {view === "week" ? `Week of ${windowStart.toLocaleDateString([], { month: "short", day: "numeric" })}` : windowStart.toLocaleDateString([], { month: "long", year: "numeric" })}
                </span>
                <button type="button" className={BTN} aria-label="Next" onClick={() => stepWindow(1)}>
                  ›
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wide text-[var(--dim)]">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {days.map((d) => {
                const k = dayKey(d);
                const evts = buckets.get(k) ?? [];
                const isToday = k === dayKey(new Date());
                const isSelected = k === selectedDay;
                const inMonth = view === "week" || d.getMonth() === windowStart.getMonth();
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSelectedDay(k)}
                    aria-label={`${d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })} — ${evts.length} item${evts.length === 1 ? "" : "s"}`}
                    className={`min-h-[64px] rounded-lg border p-1 text-left align-top ${isSelected ? "border-[var(--accent)]" : "border-[var(--glass-border)]"} ${inMonth ? "bg-[var(--surface)]" : "bg-transparent opacity-45"}`}
                  >
                    <div className={`text-[11px] font-bold ${isToday ? "neon-text" : "text-[var(--dim)]"}`}>{d.getDate()}</div>
                    <div className="mt-0.5 space-y-0.5">
                      {evts.slice(0, view === "week" ? 4 : 3).map((e, i) => (
                        <div key={`${e.kind}-${e.eventId ?? e.boardLoadId ?? e.requestId ?? e.title}-${i}`} className={`truncate rounded px-1 py-px text-[9px] leading-tight ${chipCls(e)}`}>
                          {chipLabel(e)}
                        </div>
                      ))}
                      {evts.length > (view === "week" ? 4 : 3) && <div className="px-1 text-[9px] font-bold text-[var(--dim)]">+{evts.length - (view === "week" ? 4 : 3)} more</div>}
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">
              🚛 load · 🏠 time off (dashed = waiting on the desk) · ⏰ home-time deadline · 🪪 document expiry (red) with ⚠️ renewal warnings at 60/30/7 days · 🧾 statement day (Friday) · 💵 payday (Monday) — expected until the payment is recorded · 🏠📌🔧 your own events — add them under My events; tap a day to edit or delete one.
            </p>

            {/* Selected day detail */}
            <div className="mt-3 rounded-xl bg-[var(--surface)] px-3 py-3">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">{fmtDay(new Date(`${selectedDay}T12:00:00`).toISOString())}</div>
              {selectedEvents.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--dim)]">Nothing on this day.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {selectedEvents.map((e, i) => (
                    <li key={`${e.kind}-${e.eventId ?? e.boardLoadId ?? e.requestId ?? e.title}-${i}`} className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] ${chipCls(e)}`}>{chipLabel(e)}</span>
                        <span className="ml-2 text-xs text-[var(--dim)]">
                          {fmtWhen(e.at)}
                          {e.endAt ? ` → ${fmtWhen(e.endAt)}` : ""}
                        </span>
                        {e.detail && <div className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">{e.detail}</div>}
                      </div>
                      {(e.kind === "credential_expiry" || e.kind === "credential_warning") && (
                        <button type="button" className={BTN} onClick={onOpenCredential}>
                          Open credential record
                        </button>
                      )}
                      {/* A load appointment opens its load — the load
                          owns it, so there's no edit/delete here. */}
                      {e.kind === "load" && e.loadId != null && (
                        <button type="button" className={BTN} onClick={() => onOpenLoad(e.loadId!)}>
                          Open load
                        </button>
                      )}
                      {/* The driver's own events are his to edit and
                          delete, right where he tapped them. */}
                      {e.kind === "user_event" && e.eventId != null && (
                        <span className="flex gap-1.5">
                          <button
                            type="button"
                            className={BTN}
                            onClick={() => {
                              setEditingEvent(e);
                              setConfirmDeleteId(null);
                            }}
                          >
                            Edit
                          </button>
                          {confirmDeleteId === e.eventId ? (
                            <button
                              type="button"
                              disabled={busy != null}
                              className={BTN_DANGER}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                if (editingEvent?.eventId === e.eventId) setEditingEvent(null);
                                void act(`del-event-${e.eventId}`, () => api.deleteCalendarEvent({ id: e.eventId! }), "Deleted — it's off your calendar.");
                              }}
                            >
                              Tap again to delete
                            </button>
                          ) : (
                            <button type="button" className={BTN} onClick={() => setConfirmDeleteId(e.eventId)}>
                              Delete
                            </button>
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {editingEvent && (
                <UserEventForm
                  key={editingEvent.eventId ?? "edit"}
                  busy={busy}
                  initial={editingEvent}
                  onCancel={() => setEditingEvent(null)}
                  onSave={async (fields) => {
                    const ok = await act(
                      `save-event-${editingEvent.eventId}`,
                      () => api.saveCalendarEvent({ id: editingEvent.eventId, ...fields }),
                      "Saved — your calendar shows it at the time you entered.",
                    );
                    if (ok) setEditingEvent(null);
                  }}
                />
              )}
            </div>
          </section>

          {/* My payday — the stated pay cycle, in plain words */}
          <MyPaydaySection key={JSON.stringify(cal?.settings ?? null)} cal={cal} busy={busy} act={act} />

          {/* Add an event — the driver's own layer */}
          <UserEventSection cal={cal} busy={busy} act={act} />

          {/* Time off */}
          <OffDutySection cal={cal} busy={busy} act={act} />
        </>
      )}

      {fleetMode && isDesk && <FleetSection data={fleetQuery.data} loading={fleetQuery.isLoading} busy={busy} act={act} actHt={actHt} weekStart={fleetWeekStart} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Driver queues — offers, reassignment consent, bound-load exits.
// ---------------------------------------------------------------------------

function DriverQueues({
  cal,
  busy,
  act,
  actHt,
}: {
  cal: CalData | undefined;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
  actHt: (
    key: string,
    call: (override: { reason: string } | null) => Promise<{ ok: boolean; error: string | null; homeTimeWarning?: { summary: string } | null }>,
    success: string,
  ) => Promise<void>;
}) {
  const [reasonFor, setReasonFor] = useState<number | null>(null);
  const [reasonText, setReasonText] = useState("");
  if (!cal) return null;
  const hasWork = cal.pendingOffers.length > 0 || cal.pendingReassignments.length > 0 || cal.boundLoads.length > 0;
  if (!hasWork) return null;

  const reasonBox = (id: number, placeholder: string) =>
    reasonFor === id ? (
      <span className="flex w-full flex-wrap items-center gap-2">
        <input className="min-w-[200px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm" value={reasonText} onChange={(e) => setReasonText(e.target.value)} placeholder={placeholder} aria-label="Reason" maxLength={300} />
      </span>
    ) : null;

  return (
    <>
      {cal.pendingOffers.length > 0 && (
        <section className={SECTION} aria-label="Loads offered to you">
          <div className="text-xs font-bold uppercase tracking-widest text-amber-300">Offered to you — waiting on your answer</div>
          <ul className="mt-2 space-y-3">
            {cal.pendingOffers.map((o) => (
              <li key={o.boardLoadId} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="font-semibold">🚛 {o.lane}</div>
                <div className="mt-0.5 text-xs text-[var(--dim)]">
                  {o.pickupAt ? `Pickup ${fmtWhen(o.pickupAt)}` : "Pickup time not set"}
                  {o.deliveryAt ? ` · Deliver ${fmtWhen(o.deliveryAt)}` : ""}
                </div>
                {o.locked ? (
                  <>
                    <p className="mt-1 text-xs leading-relaxed text-red-300">🔒 Inside the safety window — this offer is locked. If you can't run it, ask the desk for a release.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {reasonBox(o.boardLoadId, "Why do you need a release? The desk decides.")}
                      {reasonFor === o.boardLoadId ? (
                        <>
                          <button
                            type="button"
                            disabled={busy != null || !reasonText.trim()}
                            className={BTN_DANGER}
                            onClick={() => {
                              void act(`release-${o.boardLoadId}`, () => api.requestLoadRelease({ id: o.boardLoadId, reason: reasonText.trim() }), "Release requested — the desk decides, and you're notified either way.");
                              setReasonFor(null);
                              setReasonText("");
                            }}
                          >
                            Send release request
                          </button>
                          <button type="button" className={BTN} onClick={() => setReasonFor(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button type="button" className={BTN} onClick={() => { setReasonFor(o.boardLoadId); setReasonText(""); }}>
                          Ask for a release
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy != null}
                      className={BTN_PRIMARY}
                      onClick={() => void actHt(`accept-${o.boardLoadId}`, (ov) => api.acceptAssignedLoad({ id: o.boardLoadId, homeTimeOverride: ov }), `Accepted — ${o.lane} is committed on your calendar.`)}
                    >
                      ✅ Accept
                    </button>
                    {reasonBox(o.boardLoadId, "Why not? The desk sees this reason.")}
                    {reasonFor === o.boardLoadId ? (
                      <>
                        <button
                          type="button"
                          disabled={busy != null || !reasonText.trim()}
                          className={BTN_DANGER}
                          onClick={() => {
                            void act(`decline-${o.boardLoadId}`, () => api.declineAssignedLoad({ id: o.boardLoadId, reason: reasonText.trim() }), "Declined — the load went back to the board with your reason.");
                            setReasonFor(null);
                            setReasonText("");
                          }}
                        >
                          Send decline
                        </button>
                        <button type="button" className={BTN} onClick={() => setReasonFor(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" className={BTN} onClick={() => { setReasonFor(o.boardLoadId); setReasonText(""); }}>
                        Decline
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {cal.pendingReassignments.length > 0 && (
        <section className={SECTION} aria-label="Reassignment requests waiting on your consent">
          <div className="text-xs font-bold uppercase tracking-widest text-violet-300">Dispatch wants to move a load off your calendar</div>
          <ul className="mt-2 space-y-3">
            {cal.pendingReassignments.map((p) => (
              <li key={p.id} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="font-semibold">🚛 {p.lane} → @{p.toDriver}</div>
                <div className="mt-0.5 text-xs text-[var(--dim)]">Proposed by @{p.proposedBy}</div>
                {p.reason && <p className="mt-1 text-sm leading-relaxed">“{p.reason}”</p>}
                <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">The move only happens if you agree. Saying no leaves the load on your calendar and tells the desk.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={busy != null} className={BTN_PRIMARY} onClick={() => void act(`consent-${p.id}`, () => api.respondReassignment({ id: p.id, consent: true }), `Agreed — ${p.lane} moved to @${p.toDriver}.`)}>
                    Agree to the move
                  </button>
                  <button type="button" disabled={busy != null} className={BTN} onClick={() => void act(`refuse-${p.id}`, () => api.respondReassignment({ id: p.id, consent: false }), "You kept the load — the desk was notified.")}>
                    Say no — keep it
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cal.boundLoads.length > 0 && (
        <section className={SECTION} aria-label="Your committed loads">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Committed loads</div>
          <ul className="mt-2 space-y-3">
            {cal.boundLoads.map((b) => (
              <li key={b.boardLoadId} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="font-semibold">🚛 {b.lane}</div>
                <div className="mt-0.5 text-xs text-[var(--dim)]">
                  {b.pickupAt ? `Pickup ${fmtWhen(b.pickupAt)}` : "Pickup time not set"}
                  {b.deliveryAt ? ` · Deliver ${fmtWhen(b.deliveryAt)}` : ""}
                </div>
                {b.locked ? (
                  <p className="mt-1 text-xs leading-relaxed text-red-300">🔒 Inside the safety window — locked in. Emergencies go through the desk with a release request.</p>
                ) : b.cutoffAt ? (
                  <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">Free to decline until {fmtWhen(b.cutoffAt)} — after that it locks.</p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {reasonBox(b.boardLoadId, b.locked ? "Why do you need a release? The desk decides." : "Why are you handing this back? The desk sees it.")}
                  {b.releasePending ? (
                    <span className="rounded-lg bg-[var(--surface2)] px-3 py-2.5 text-xs font-bold text-amber-200">Release requested — waiting on the desk</span>
                  ) : reasonFor === b.boardLoadId ? (
                    <>
                      <button
                        type="button"
                        disabled={busy != null || !reasonText.trim()}
                        className={BTN_DANGER}
                        onClick={() => {
                          if (b.locked) {
                            void act(`release-${b.boardLoadId}`, () => api.requestLoadRelease({ id: b.boardLoadId, reason: reasonText.trim() }), "Release requested — the desk decides, and you're notified either way.");
                          } else {
                            void act(`unbind-${b.boardLoadId}`, () => api.declineBoundLoad({ id: b.boardLoadId, reason: reasonText.trim() }), "Handed back — the load is on the board again with your reason recorded.");
                          }
                          setReasonFor(null);
                          setReasonText("");
                        }}
                      >
                        {b.locked ? "Send release request" : "Send hand-back"}
                      </button>
                      <button type="button" className={BTN} onClick={() => setReasonFor(null)}>
                        Cancel
                      </button>
                    </>
                  ) : b.locked ? (
                    <button type="button" className={BTN} onClick={() => { setReasonFor(b.boardLoadId); setReasonText(""); }}>
                      Ask for a release
                    </button>
                  ) : b.canDecline ? (
                    <button type="button" className={BTN} onClick={() => { setReasonFor(b.boardLoadId); setReasonText(""); }}>
                      Hand this load back
                    </button>
                  ) : (
                    <span className="text-xs text-[var(--dim)]">This load is underway — it can't be handed back from here.</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {cal.myReleaseRequests.length > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              Your release requests:{" "}
              {cal.myReleaseRequests.slice(0, 5).map((r) => `#${r.id} ${r.status}`).join(" · ")}
            </p>
          )}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// The driver's own events (migration 0145) — add / edit form + the
// add section. The edit instance renders in the day detail where
// the event was tapped; the add instance lives in its own section.
// Times are datetime-local inputs: what he types is his wall clock,
// and the ISO conversion keeps exactly that wall time.
// ---------------------------------------------------------------------------

type UserEventFields = {
  title: string;
  type: UserEventType;
  startsAtIso: string;
  endsAtIso: string;
  note: string | null;
};

function UserEventForm({
  busy,
  initial,
  onSave,
  onCancel,
}: {
  busy: string | null;
  initial?: CalEvent | null;
  onSave: (fields: UserEventFields) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const editing = initial != null;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [type, setType] = useState<UserEventType>((initial?.eventType as UserEventType | null) ?? "home_time");
  const [start, setStart] = useState(() => (initial ? toLocalInput(new Date(initial.at)) : toLocalInput(addDays(new Date(), 1))));
  const [end, setEnd] = useState(() => (initial?.endAt ? toLocalInput(new Date(initial.endAt)) : toLocalInput(addDays(new Date(), 2))));
  const [note, setNote] = useState(initial?.detail ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const idPrefix = editing ? "cal-ev-edit" : "cal-ev-add";

  const submit = async () => {
    if (!title.trim()) {
      setFormError("Give the event a title — what is it?");
      return;
    }
    if (!start || !end) {
      setFormError("Pick a start and an end.");
      return;
    }
    const startsAtIso = new Date(start).toISOString();
    const endsAtIso = new Date(end).toISOString();
    if (!(Date.parse(endsAtIso) > Date.parse(startsAtIso))) {
      setFormError("The end has to be after the start — check the two times.");
      return;
    }
    setFormError(null);
    const ok = await onSave({
      title: title.trim(),
      type,
      startsAtIso,
      endsAtIso,
      note: note.trim() ? note.trim() : null,
    });
    if (ok && !editing) {
      setTitle("");
      setNote("");
    }
  };

  return (
    <div className="mt-3 grid gap-2">
      <div>
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor={`${idPrefix}-title`}>
          {editing ? "Edit event" : "What's the event?"}
        </label>
        <input id={`${idPrefix}-title`} className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Home time — back Thursday" maxLength={200} />
      </div>
      <div>
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor={`${idPrefix}-type`}>
          Kind
        </label>
        <select id={`${idPrefix}-type`} className={INPUT} value={type} onChange={(e) => setType(e.target.value as UserEventType)}>
          {USER_EVENT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.icon} {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs font-bold text-[var(--dim)]" htmlFor={`${idPrefix}-start`}>
            Starts
          </label>
          <input id={`${idPrefix}-start`} type="datetime-local" className={INPUT} value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div>
          <label className="text-xs font-bold text-[var(--dim)]" htmlFor={`${idPrefix}-end`}>
            Ends
          </label>
          <input id={`${idPrefix}-end`} type="datetime-local" className={INPUT} value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
      <input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Event note" maxLength={500} />
      {formError && (
        <p className="rounded-lg bg-red-900/40 px-3 py-2 text-sm font-semibold leading-relaxed text-red-200" role="alert">
          ⚠ {formError}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={busy != null} className={BTN_PRIMARY} onClick={() => void submit()}>
          {editing ? "Save changes" : "Add to my calendar"}
        </button>
        {editing && onCancel && (
          <button type="button" className={BTN} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// My payday — the stated pay cycle, set in plain words (cab fix,
// 2026-12-02). The stated cycle is what the server's payday
// projection reads; until one is set, paydays derive from recorded
// pay instead. The save rides the existing owner-only fleet
// settings action, carrying the fleet's dispatch mode + safety
// window through untouched.
// ---------------------------------------------------------------------------

function MyPaydaySection({
  cal,
  busy,
  act,
}: {
  cal: CalData | undefined;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
}) {
  const settings = cal?.settings ?? null;
  const defaults = paydayChoiceDefaults(settings);
  const [kind, setKind] = useState<PayCycleChoice>(defaults.kind);
  const [weekday, setWeekday] = useState<number>(defaults.weekday);
  const [anchorOn, setAnchorOn] = useState<string>(settings?.payAnchorOn ?? mostRecentWeekdayIso(defaults.weekday, Date.now()));
  if (!cal) return null;

  // A driver in someone else's fleet doesn't set the fleet's
  // cycle — the desk does. He still gets the answer in plain
  // words when one is set.
  if (cal.myRole !== "owner") {
    if (!settings || settings.payCycleKind === "none") return null;
    return (
      <section className={SECTION} aria-label="My payday">
        <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">My payday</div>
        <p className="mt-1 text-sm leading-relaxed">
          💵 Payday lands{" "}
          <strong>{paydayWords(settings.payCycleKind === "biweekly" ? "biweekly" : "weekly", settings.payWeekday ?? DEFAULT_PAYDAY_WEEKDAY)}</strong>{" "}
          — set by your fleet. Paydays show on the calendar as expected until the pay is recorded; no amounts ride the calendar.
        </p>
      </section>
    );
  }

  const cycleBtn = (value: PayCycleChoice, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={kind === value}
      disabled={busy != null}
      onClick={() => setKind(value)}
      className={`btn-press min-h-[56px] flex-1 rounded-xl border px-3 py-3 text-base font-bold ${kind === value ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] bg-[var(--surface)]"}`}
    >
      {label}
    </button>
  );

  return (
    <section className={SECTION} aria-label="My payday">
      <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">My payday</div>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Tell the calendar when payday lands and it marks every payday for you — expected until the pay is recorded, and no amounts ever ride the
        calendar. Friday + every week comes picked (the usual carrier settlement day) — change it if yours differs.
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="How often payday lands">
        {cycleBtn("weekly", "Every week")}
        {cycleBtn("biweekly", "Every 2 weeks")}
        {cycleBtn("none", "No set payday")}
      </div>
      {kind !== "none" && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Payday weekday">
          {PAYDAY_WEEKDAY_NAMES.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={weekday === i}
              disabled={busy != null}
              onClick={() => setWeekday(i)}
              className={`btn-press min-h-[56px] rounded-xl border px-3.5 py-3 text-base font-bold ${weekday === i ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] bg-[var(--surface)]"}`}
            >
              {name.slice(0, 3)}
            </button>
          ))}
        </div>
      )}
      {kind === "biweekly" && (
        <div className="mt-2">
          <label className="text-sm font-bold text-[var(--dim)]" htmlFor="cal-my-payday-anchor">
            One payday you already had — the every-2-weeks count starts there
          </label>
          <input id="cal-my-payday-anchor" type="date" className={`${INPUT} mt-1 min-h-[52px] text-base`} value={anchorOn} onChange={(e) => setAnchorOn(e.target.value)} />
        </div>
      )}
      <button
        type="button"
        disabled={busy != null}
        className={`${BTN_PRIMARY} mt-3 min-h-[52px] w-full text-base`}
        onClick={() =>
          void act(
            "my-payday",
            () =>
              api.setFleetCalendarSettings({
                dispatchMode: (settings?.dispatchMode ?? "offered") as "assigned" | "offered",
                safetyWindowHours: settings?.safetyWindowHours ?? 24,
                payCycleKind: kind,
                payWeekday: kind === "none" ? null : weekday,
                payAnchorOn: kind === "biweekly" ? anchorOn || mostRecentWeekdayIso(weekday, Date.now()) : null,
              }),
            kind === "none"
              ? "Saved — no set payday. Paydays on the calendar now come from your recorded pay."
              : `Saved — payday lands ${paydayWords(kind, weekday)} on your calendar now.`,
          )
        }
      >
        Save my payday
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Add my own (cab fix, 2026-12-02, model corrected by x): one big
// button, three plain choices — Home time / Payday / Other. A
// doctor visit is a REASON inside Home time, never its own
// category. Home time rides the time-off REQUEST machinery (the
// desk approves or declines on an Assigned fleet; an
// owner-operator's is auto-approved); Payday and Other are
// personal entries that go straight on. Under the form, the
// driver reads his home-time status in plain words. Editing an
// existing personal entry still happens from its day (the
// UserEventForm above); the full time-off tool (34-hour resets
// included) is the Time off section below.
// ---------------------------------------------------------------------------

function UserEventSection({
  cal,
  busy,
  act,
}: {
  cal: CalData | undefined;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<AddMyOwnCategory>("home_time");
  const [reason, setReason] = useState<HomeTimeReason>("medical");
  const [text, setText] = useState("");
  const [start, setStart] = useState(() => toLocalInput(addDays(new Date(), 1)));
  const [end, setEnd] = useState(() => toLocalInput(addDays(new Date(), 2)));
  const [formError, setFormError] = useState<string | null>(null);
  // The same approval test the Time off section states: an
  // Assigned fleet's driver waits on the desk; everyone else —
  // owner-operators above all — takes effect at once.
  const needsApproval = cal?.settings?.dispatchMode === "assigned" && cal?.myRole === "driver";
  const myRequests = cal?.myRequests ?? [];
  const flow = addMyOwnFlow(category);

  const submit = async () => {
    if (!start || !end) {
      setFormError("Pick a start and an end.");
      return;
    }
    const startsAtIso = new Date(start).toISOString();
    const endsAtIso = new Date(end).toISOString();
    if (!(Date.parse(endsAtIso) > Date.parse(startsAtIso))) {
      setFormError("The end has to be after the start — check the two times.");
      return;
    }
    if (flow === "straight_on" && !text.trim()) {
      setFormError(category === "payday" ? "Give the payday marker a title — what is it?" : "Give it a title — what is it?");
      return;
    }
    setFormError(null);
    const ok =
      flow === "request"
        ? await act(
            "add-hometime",
            () =>
              api.requestOffDuty({
                type: reason,
                startsAtIso,
                endsAtIso,
                note: text.trim() ? text.trim() : null,
              }),
            needsApproval
              ? "Sent — it's on your calendar dashed, waiting for approval."
              : "On your calendar — approved and solid. You're your own boss.",
          )
        : await act(
            "add-event",
            () =>
              api.saveCalendarEvent({
                id: null,
                title: text.trim(),
                type: category,
                startsAtIso,
                endsAtIso,
                note: null,
              }),
            "Added — it's on your calendar at the time you entered.",
          );
    if (ok) {
      setText("");
      setOpen(false);
    }
  };

  const pickBtn = (selected: boolean) =>
    `btn-press rounded-xl border px-3 py-3 font-bold ${selected ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] bg-[var(--surface)]"}`;

  return (
    <section className={SECTION} aria-label="My events">
      <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">My events</div>
      <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
        Add your own — home time (a doctor visit is one of its reasons) asks the desk first on an Assigned fleet and waits dashed until it's
        approved; payday markers and other notes are yours alone. Tap a day, then Edit or Delete, to change one of your own entries. Load
        appointments stay with their loads and open from their day instead.
      </p>
      <button
        type="button"
        aria-expanded={open}
        disabled={busy != null}
        className={`${BTN_PRIMARY} mt-3 min-h-[56px] w-full text-base`}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Close" : "＋ Add my own"}
      </button>

      {open && (
        <div className="mt-3 grid gap-2">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="What are you adding?">
            {ADD_MY_OWN_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                className={`${pickBtn(category === c.id)} min-h-[64px] text-base`}
                onClick={() => setCategory(c.id)}
              >
                <span aria-hidden>{c.icon}</span> {c.label}
              </button>
            ))}
          </div>
          {category === "home_time" && (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Reason for the home time">
              {HOME_TIME_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={reason === r.id}
                  className={`${pickBtn(reason === r.id)} min-h-[56px] text-sm`}
                  onClick={() => setReason(r.id)}
                >
                  <span aria-hidden>{r.icon}</span> {r.label}
                </button>
              ))}
            </div>
          )}
          <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed text-[var(--dim)]">{addMyOwnNote(category, needsApproval)}</p>
          <div>
            <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-add-text">
              {flow === "request" ? "Note (optional) — the desk sees it" : "Title"}
            </label>
            <input
              id="cal-add-text"
              className={`${INPUT} min-h-[52px] text-base`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={flow === "request" ? "e.g. DOT physical at the clinic" : category === "payday" ? "e.g. Payday — settlement day" : "e.g. Call the shop about the truck"}
              maxLength={flow === "request" ? 300 : 200}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-add-start">
                Starts
              </label>
              <input id="cal-add-start" type="datetime-local" className={`${INPUT} min-h-[52px]`} value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-add-end">
                Ends
              </label>
              <input id="cal-add-end" type="datetime-local" className={`${INPUT} min-h-[52px]`} value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          {formError && (
            <p className="rounded-lg bg-red-900/40 px-3 py-2 text-sm font-semibold leading-relaxed text-red-200" role="alert">
              ⚠ {formError}
            </p>
          )}
          <button type="button" disabled={busy != null} className={`${BTN_PRIMARY} min-h-[56px] text-base`} onClick={() => void submit()}>
            {flow === "request" ? (needsApproval ? "Send the request" : "Add my home time") : "Add to my calendar"}
          </button>
        </div>
      )}

      {myRequests.length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Your home time</div>
          <ul className="mt-2 space-y-2">
            {myRequests.slice(0, 12).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2.5">
                <div className="min-w-0 text-sm">
                  <strong>{r.typeLabel}</strong>{" "}
                  <span className="text-xs text-[var(--dim)]">
                    {fmtDay(r.startsAt)} → {fmtDay(r.endsAt)}
                  </span>
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-xs font-bold ${
                      r.status === "approved"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : r.status === "pending"
                          ? "bg-amber-500/15 text-amber-200"
                          : r.status === "denied"
                            ? "bg-red-500/15 text-red-300"
                            : "bg-[var(--surface2)] text-[var(--dim)]"
                    }`}
                  >
                    {homeTimeStatusWords(r.status)}
                  </span>
                  {r.note && <div className="text-xs text-[var(--dim)]">{r.note}</div>}
                  {r.status === "denied" && r.decisionNote && <div className="text-xs text-red-300">Desk: “{r.decisionNote}”</div>}
                </div>
                {(r.status === "pending" || r.status === "approved") && (
                  <button
                    type="button"
                    disabled={busy != null}
                    className={BTN}
                    onClick={() => void act(`cancel-req-${r.id}`, () => api.cancelOffDutyRequest({ id: r.id }), "Cancelled — the block is off your calendar.")}
                  >
                    Cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Off-duty requests — the form + my record.
// ---------------------------------------------------------------------------

const OFF_DUTY_TYPES = [
  { value: "home_time", label: "Home time" },
  { value: "medical", label: "Medical / doctor visit (incl. DOT physical)" },
  { value: "family", label: "Family" },
  { value: "personal", label: "Personal" },
  { value: "reset", label: "34-hour reset" },
] as const;

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function OffDutySection({
  cal,
  busy,
  act,
}: {
  cal: CalData | undefined;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
}) {
  const [type, setType] = useState<string>("home_time");
  const [start, setStart] = useState(() => toLocalInput(addDays(new Date(), 7)));
  const [end, setEnd] = useState(() => toLocalInput(addDays(new Date(), 9)));
  const [note, setNote] = useState("");
  if (!cal) return null;
  const needsApproval = cal.settings?.dispatchMode === "assigned" && cal.myRole === "driver";

  return (
    <section className={SECTION} aria-label="Time off">
      <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Time off</div>
      <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
        {needsApproval
          ? "Your fleet runs Assigned — requests wait for the desk to approve before they count as commitments."
          : "Requests take effect as stated and become commitments the planning checks honor."}{" "}
        A 34-hour reset block must run at least 34 hours.
      </p>
      <div className="mt-3 grid gap-2">
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-off-type">
          What kind of time off?
        </label>
        <select id="cal-off-type" className={INPUT} value={type} onChange={(e) => setType(e.target.value)}>
          {OFF_DUTY_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-off-start">
              Starts
            </label>
            <input id="cal-off-start" type="datetime-local" className={INPUT} value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-off-end">
              Ends
            </label>
            <input id="cal-off-end" type="datetime-local" className={INPUT} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional) — e.g. DOT physical at the clinic" aria-label="Time-off note" maxLength={300} />
        <button
          type="button"
          disabled={busy != null || !start || !end}
          className={BTN_PRIMARY}
          onClick={() =>
            void act(
              "offduty",
              () =>
                api.requestOffDuty({
                  type: type as "home_time" | "medical" | "family" | "personal" | "reset",
                  startsAtIso: new Date(start).toISOString(),
                  endsAtIso: new Date(end).toISOString(),
                  note: note.trim() ? note.trim() : null,
                }),
              needsApproval ? "Requested — it's on your calendar as pending until the desk approves." : "On your calendar — and it counts as a commitment from the start you gave.",
            ).then((ok) => {
              if (ok) setNote("");
            })
          }
        >
          Request this time off
        </button>
      </div>

      {cal.myRequests.length > 0 && (
        <ul className="mt-3 space-y-2">
          {cal.myRequests.slice(0, 12).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2.5">
              <div className="min-w-0 text-sm">
                <strong>{r.typeLabel}</strong>{" "}
                <span className="text-xs text-[var(--dim)]">
                  {fmtDay(r.startsAt)} → {fmtDay(r.endsAt)}
                </span>
                <span
                  className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    r.status === "approved" ? "bg-emerald-500/15 text-emerald-300" : r.status === "pending" ? "bg-amber-500/15 text-amber-200" : r.status === "denied" ? "bg-red-500/15 text-red-300" : "bg-[var(--surface2)] text-[var(--dim)]"
                  }`}
                >
                  {r.status}
                </span>
                {r.note && <div className="text-xs text-[var(--dim)]">{r.note}</div>}
                {r.status === "denied" && r.decisionNote && <div className="text-xs text-red-300">Desk: “{r.decisionNote}”</div>}
              </div>
              {(r.status === "pending" || r.status === "approved") && (
                <button type="button" disabled={busy != null} className={BTN} onClick={() => void act(`cancel-req-${r.id}`, () => api.cancelOffDutyRequest({ id: r.id }), "Cancelled — the block is off your calendar and no longer counts as a commitment.")}>
                  Cancel
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Fleet section — the desk's grid + queues + settings.
// ---------------------------------------------------------------------------

type FleetEvent = FleetDriver["events"][number];

function fleetChipLabel(e: FleetEvent): string {
  switch (e.kind) {
    case "load":
      return `🚛 ${e.title}${e.state === "offered" ? " (offered)" : e.state === "locked" ? " (locked)" : ""}`;
    case "off_duty":
      return `🏠 ${e.title}`;
    case "off_duty_pending":
      return `🏠 ${e.title} (pending)`;
    case "commitment":
      return `⏰ ${e.title}`;
    case "payday":
      return e.state === "paid" ? "💵 Payday — paid" : "💵 Payday — expected";
    default:
      return e.title;
  }
}

function FleetSection({
  data,
  loading,
  busy,
  act,
  actHt,
  weekStart,
}: {
  data: FleetData | undefined;
  loading: boolean;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
  actHt: (
    key: string,
    call: (override: { reason: string } | null) => Promise<{ ok: boolean; error: string | null; homeTimeWarning?: { summary: string } | null }>,
    success: string,
  ) => Promise<void>;
  weekStart: Date;
}) {
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [overrideFor, setOverrideFor] = useState<number | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [proposeLoad, setProposeLoad] = useState<string>("");
  const [proposeTarget, setProposeTarget] = useState<string>("");
  const [proposeReason, setProposeReason] = useState("");
  // The day the desk tapped open in the grid (2026-11-26 leftover
  // build): the whole day's book, every driver, read in full in
  // the detail under the grid. Null = closed. The personal view's
  // detail never closes (it's the driver's own day); the fleet
  // grid is an overview the desk scans, so its detail opens on a
  // tap and closes on a re-tap or the Close button.
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  if (loading || !data) {
    return (
      <section className={SECTION} aria-label="Fleet calendar">
        <p className="text-sm text-[var(--dim)]">Reading the fleet calendar…</p>
      </section>
    );
  }
  if (!data.ok) {
    return (
      <section className={SECTION} aria-label="Fleet calendar">
        <p className="text-sm leading-relaxed text-[var(--dim)]">{data.error ?? "The fleet calendar isn't available on this seat."}</p>
      </section>
    );
  }

  const fleetBuckets = new Map<string, Map<string, FleetEvent[]>>();
  for (const d of data.drivers) {
    fleetBuckets.set(d.username, bucketEvents(d.events as unknown as CalEvent[], weekDays) as unknown as Map<string, FleetEvent[]>);
  }
  // The tapped day's full book: every driver's events bucketed
  // onto that day (a multi-day block lands on every day it
  // touches, same as the grid chips), flattened with the driver
  // attached and sorted by start time.
  const selectedFleetEvents =
    selectedDay == null
      ? []
      : data.drivers
          .flatMap((d) => (fleetBuckets.get(d.username)?.get(selectedDay) ?? []).map((e) => ({ driver: d.username, e })))
          .sort((a, b) => new Date(a.e.at).getTime() - new Date(b.e.at).getTime() || a.driver.localeCompare(b.driver) || a.e.title.localeCompare(b.e.title));
  const takenLoads = data.drivers.flatMap((d) =>
    d.events
      .filter((e) => e.kind === "load" && e.boardLoadId != null && e.state !== "offered")
      .map((e) => ({ boardLoadId: e.boardLoadId!, lane: e.title, from: d.username })),
  );
  const takenById = new Map(takenLoads.map((t) => [t.boardLoadId, t]));

  return (
    <div className="space-y-3">
      <section className={SECTION} aria-label="Fleet week grid">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">
            {data.companyName} — week of {weekStart.toLocaleDateString([], { month: "short", day: "numeric" })}
          </div>
          <span className="text-xs text-[var(--dim)]">{data.isOwner ? "Owner view" : "Dispatch view"}</span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <div className="min-w-[560px]">
            <div className="grid grid-cols-[92px_repeat(7,1fr)] gap-1 text-center text-[10px] font-bold uppercase tracking-wide text-[var(--dim)]">
              <div />
              {weekDays.map((d) => (
                <div key={dayKey(d)} className={`${dayKey(d) === dayKey(new Date()) ? "neon-text" : ""} ${dayKey(d) === selectedDay ? "text-[var(--accent)] underline underline-offset-2" : ""}`}>
                  {d.toLocaleDateString([], { weekday: "short" })} {d.getDate()}
                </div>
              ))}
            </div>
            {data.drivers.map((d) => (
              <div key={d.username} className="mt-1 grid grid-cols-[92px_repeat(7,1fr)] gap-1">
                <div className="truncate rounded-lg bg-[var(--surface)] px-2 py-1.5 text-xs font-bold">
                  @{d.username}
                  <div className="text-[10px] font-semibold text-[var(--dim)]">{d.role}</div>
                </div>
                {weekDays.map((day) => {
                  const evts = fleetBuckets.get(d.username)?.get(dayKey(day)) ?? [];
                  const k = dayKey(day);
                  const isSel = k === selectedDay;
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={isSel}
                      aria-label={`${day.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })} — @${d.username}: ${evts.length} item${evts.length === 1 ? "" : "s"} — tap to read the whole day`}
                      onClick={() => setSelectedDay((cur) => (cur === k ? null : k))}
                      className={`min-h-[44px] w-full rounded-lg border p-1 text-left align-top ${isSel ? "border-[var(--accent)]" : "border-[var(--glass-border)]"} bg-[var(--surface)]`}
                    >
                      <div className="space-y-0.5">
                        {evts.slice(0, 3).map((e, i) => (
                          <div key={`${e.kind}-${e.boardLoadId ?? e.title}-${i}`} className={`truncate rounded px-1 py-px text-[9px] leading-tight ${chipCls(e)}`} title={e.detail ?? e.title}>
                            {fleetChipLabel(e)}
                          </div>
                        ))}
                        {/* Not a nested button (invalid inside the
                            cell button) — tapping it taps the cell,
                            which is the same outcome: the day opens
                            in full below. */}
                        {evts.length > 3 && <div className="px-1 text-[9px] font-bold text-[var(--accent)]">+{evts.length - 3} more — tap to read</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
            {data.drivers.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No drivers on this fleet yet.</p>}
          </div>
        </div>

        {selectedDay == null ? (
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">Tap any day cell to read that day in full — every driver, nothing cut off.</p>
        ) : (
          /* Selected day detail — the whole fleet's book for the
             tapped day, in the personal detail's visual language.
             Rows are read-only: fleet events carry a boardLoadId,
             never the loadId the personal "Open load" door needs,
             and onOpenLoad is not passed into this section. */
          <div className="mt-3 rounded-xl bg-[var(--surface)] px-3 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">
                {fmtDay(new Date(`${selectedDay}T12:00:00`).toISOString())} — the whole fleet
              </div>
              <button type="button" className={BTN} onClick={() => setSelectedDay(null)}>
                Close
              </button>
            </div>
            {selectedFleetEvents.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--dim)]">Nothing on the books for {fmtDay(new Date(`${selectedDay}T12:00:00`).toISOString())}.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {selectedFleetEvents.map(({ driver, e }, i) => (
                  <li key={`${driver}-${e.kind}-${e.boardLoadId ?? e.title}-${i}`} className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] ${chipCls(e)}`}>{fleetChipLabel(e)}</span>
                      <span className="ml-2 text-xs font-bold">@{driver}</span>
                      <span className="ml-2 text-xs text-[var(--dim)]">
                        {fmtWhen(e.at)}
                        {e.endAt ? ` → ${fmtWhen(e.endAt)}` : ""}
                      </span>
                      {e.detail && <div className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">{e.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {data.pendingOffDuty.length > 0 && (
        <section className={SECTION} aria-label="Time-off approvals">
          <div className="text-xs font-bold uppercase tracking-widest text-amber-300">Time-off waiting on the desk</div>
          <ul className="mt-2 space-y-3">
            {data.pendingOffDuty.map((r) => (
              <li key={r.id} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="text-sm">
                  <strong>@{r.driverUsername}</strong> — {r.typeLabel}
                </div>
                <div className="mt-0.5 text-xs text-[var(--dim)]">
                  {fmtWhen(r.startsAt)} → {fmtWhen(r.endsAt)}
                </div>
                {r.note && <p className="mt-1 text-sm leading-relaxed">“{r.note}”</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={busy != null} className={BTN_PRIMARY} onClick={() => void act(`approve-off-${r.id}`, () => api.decideOffDutyRequest({ id: r.id, approve: true, note: null }), `Approved — @${r.driverUsername}'s ${r.typeLabel.toLowerCase()} is a commitment now.`)}>
                    Approve
                  </button>
                  {noteFor === `off-${r.id}` ? (
                    <>
                      <input className="min-w-[180px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Why not? The driver sees this." aria-label="Denial note" maxLength={300} />
                      <button
                        type="button"
                        disabled={busy != null}
                        className={BTN_DANGER}
                        onClick={() => {
                          void act(`deny-off-${r.id}`, () => api.decideOffDutyRequest({ id: r.id, approve: false, note: noteText.trim() ? noteText.trim() : null }), "Denied — the record stays on file and the driver was told.");
                          setNoteFor(null);
                          setNoteText("");
                        }}
                      >
                        Send denial
                      </button>
                      <button type="button" className={BTN} onClick={() => setNoteFor(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className={BTN} onClick={() => { setNoteFor(`off-${r.id}`); setNoteText(""); }}>
                      Deny
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.pendingReleases.length > 0 && (
        <section className={SECTION} aria-label="Release requests">
          <div className="text-xs font-bold uppercase tracking-widest text-red-300">Release requests — locked loads</div>
          <ul className="mt-2 space-y-3">
            {data.pendingReleases.map((r) => (
              <li key={r.id} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="text-sm">
                  <strong>@{r.driverUsername}</strong> — 🚛 {r.lane}
                </div>
                {r.reason && <p className="mt-1 text-sm leading-relaxed">“{r.reason}”</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={busy != null} className={BTN_PRIMARY} onClick={() => void act(`approve-rel-${r.id}`, () => api.decideLoadRelease({ id: r.id, approve: true, note: null }), "Released — the load is back on the board and the driver's copy comes off their calendar.")}>
                    Release the load
                  </button>
                  {noteFor === `rel-${r.id}` ? (
                    <>
                      <input className="min-w-[180px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Why must they keep it? The driver sees this." aria-label="Denial note" maxLength={300} />
                      <button
                        type="button"
                        disabled={busy != null}
                        className={BTN_DANGER}
                        onClick={() => {
                          void act(`deny-rel-${r.id}`, () => api.decideLoadRelease({ id: r.id, approve: false, note: noteText.trim() ? noteText.trim() : null }), "Kept — the driver stays on the load and was told why.");
                          setNoteFor(null);
                          setNoteText("");
                        }}
                      >
                        Send denial
                      </button>
                      <button type="button" className={BTN} onClick={() => setNoteFor(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className={BTN} onClick={() => { setNoteFor(`rel-${r.id}`); setNoteText(""); }}>
                      Keep them on it
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={SECTION} aria-label="Reassignments">
        <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Move a load — with the driver's consent</div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
          A move fires only when the driver carrying the load agrees in the app. A refusal stands unless the fleet owner overrides it with a reason — sealed, and shown to the driver.
        </p>
        {takenLoads.length > 0 && data.drivers.length > 1 && (
          <div className="mt-3 grid gap-2">
            <select className={INPUT} value={proposeLoad} onChange={(e) => setProposeLoad(e.target.value)} aria-label="Load to move">
              <option value="">Pick a committed load…</option>
              {[...takenById.values()].map((t) => (
                <option key={t.boardLoadId} value={String(t.boardLoadId)}>
                  {t.lane} — @{t.from}
                </option>
              ))}
            </select>
            <select className={INPUT} value={proposeTarget} onChange={(e) => setProposeTarget(e.target.value)} aria-label="Driver to move it to">
              <option value="">Move it to…</option>
              {data.drivers
                .filter((d) => d.username !== takenById.get(Number(proposeLoad))?.from)
                .map((d) => (
                  <option key={d.username} value={d.username}>
                    @{d.username}
                  </option>
                ))}
            </select>
            <input className={INPUT} value={proposeReason} onChange={(e) => setProposeReason(e.target.value)} placeholder="Reason — the driver sees this in the consent prompt" aria-label="Reassignment reason" maxLength={300} />
            <button
              type="button"
              disabled={busy != null || !proposeLoad || !proposeTarget || !proposeReason.trim()}
              className={BTN_PRIMARY}
              onClick={() =>
                void actHt(
                  `propose-${proposeLoad}`,
                  (ov) => api.proposeReassignment({ id: Number(proposeLoad), targetUsername: proposeTarget, reason: proposeReason.trim(), homeTimeOverride: ov }),
                  "Proposed — the move waits on the driver's consent.",
                ).then(() => {
                  setProposeLoad("");
                  setProposeTarget("");
                  setProposeReason("");
                })
              }
            >
              Propose the move
            </button>
          </div>
        )}

        {data.reassignments.length > 0 && (
          <ul className="mt-3 space-y-2">
            {data.reassignments.map((p) => (
              <li key={p.id} className="rounded-xl bg-[var(--surface)] px-3 py-3">
                <div className="text-sm">
                  🚛 {p.lane} — @{p.fromDriver} → @{p.toDriver}{" "}
                  <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${p.status === "refused" ? "bg-red-500/15 text-red-300" : "bg-amber-500/15 text-amber-200"}`}>{p.status === "refused" ? "refused" : "waiting on consent"}</span>
                </div>
                {p.reason && <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">Reason given: “{p.reason}”</p>}
                {p.status === "refused" &&
                  (data.isOwner ? (
                    overrideFor === p.id ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input className="min-w-[200px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Owner override reason — sealed, and shown to the driver" aria-label="Override reason" maxLength={300} />
                        <button
                          type="button"
                          disabled={busy != null || !overrideReason.trim()}
                          className={BTN_DANGER}
                          onClick={() => {
                            void act(`override-${p.id}`, () => api.overrideReassignmentRefusal({ id: p.id, reason: overrideReason.trim() }), "Override sealed — the load moved, and both drivers were told with your reason.");
                            setOverrideFor(null);
                            setOverrideReason("");
                          }}
                        >
                          Override the refusal
                        </button>
                        <button type="button" className={BTN} onClick={() => setOverrideFor(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button type="button" className={`${BTN} mt-2`} onClick={() => { setOverrideFor(p.id); setOverrideReason(""); }}>
                        Override this refusal (owner)
                      </button>
                    )
                  ) : (
                    <p className="mt-1 text-xs text-[var(--dim)]">Only the fleet owner can override a refusal.</p>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.isOwner && data.settings && <CalendarSettingsForm key={JSON.stringify(data.settings)} settings={data.settings} busy={busy} act={act} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Owner settings — dispatch mode, safety window, pay cycle.
// ---------------------------------------------------------------------------

function CalendarSettingsForm({
  settings,
  busy,
  act,
}: {
  settings: NonNullable<FleetData["settings"]>;
  busy: string | null;
  act: (key: string, fn: () => Promise<{ ok: boolean; error: string | null }>, success: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState(settings.dispatchMode);
  const [hours, setHours] = useState(String(settings.safetyWindowHours));
  const [cycle, setCycle] = useState(settings.payCycleKind);
  const [weekday, setWeekday] = useState(settings.payWeekday != null ? String(settings.payWeekday) : "5");
  const [anchorOn, setAnchorOn] = useState(settings.payAnchorOn ?? "");

  return (
    <section className={SECTION} aria-label="Calendar settings">
      <div className="text-xs font-bold uppercase tracking-widest text-[var(--dim)]">Calendar settings — owner only</div>
      <div className="mt-3 grid gap-2">
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-set-mode">
          Dispatch mode
        </label>
        <select id="cal-set-mode" className={INPUT} value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="offered">Offered — drivers answer each load (accept / decline)</option>
          <option value="assigned">Assigned — loads land committed, no decline</option>
        </select>
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-set-hours">
          Safety window — declines lock this many hours before pickup
        </label>
        <input id="cal-set-hours" type="number" min={1} max={168} className={INPUT} value={hours} onChange={(e) => setHours(e.target.value)} />
        <label className="text-xs font-bold text-[var(--dim)]" htmlFor="cal-set-cycle">
          Pay cycle — projects the paydays on every calendar
        </label>
        <select id="cal-set-cycle" className={INPUT} value={cycle} onChange={(e) => setCycle(e.target.value)}>
          <option value="none">No set cycle</option>
          <option value="weekly">Weekly</option>
          <option value="biweekly">Every two weeks</option>
        </select>
        {cycle !== "none" && (
          <select className={INPUT} value={weekday} onChange={(e) => setWeekday(e.target.value)} aria-label="Payday weekday">
            {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => (
              <option key={d} value={String(i)}>
                Payday: {d}
              </option>
            ))}
          </select>
        )}
        {cycle === "biweekly" && (
          <input type="date" className={INPUT} value={anchorOn} onChange={(e) => setAnchorOn(e.target.value)} aria-label="A known payday (anchor date)" />
        )}
        <button
          type="button"
          disabled={busy != null}
          className={BTN_PRIMARY}
          onClick={() =>
            void act(
              "settings",
              () =>
                api.setFleetCalendarSettings({
                  dispatchMode: mode as "assigned" | "offered",
                  safetyWindowHours: Math.min(168, Math.max(1, Math.floor(Number(hours) || 24))),
                  payCycleKind: cycle as "none" | "weekly" | "biweekly",
                  // The server requires the weekday for BOTH stated
                  // cycles (2026-12-02 fix — this form used to send
                  // null for every-2-weeks, which the settings
                  // validation refuses, so a biweekly cycle could
                  // never be saved from here at all).
                  payWeekday: cycle === "none" ? null : Number(weekday),
                  payAnchorOn: cycle === "biweekly" && anchorOn ? anchorOn : null,
                }),
              "Settings saved — sealed on the record, and every calendar in the fleet reads them now.",
            )
          }
        >
          Save calendar settings
        </button>
      </div>
    </section>
  );
}
