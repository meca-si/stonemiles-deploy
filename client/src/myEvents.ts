// myEvents.ts — the pure half of the calendar's "Add my own"
// form (cab fix, 2026-12-02, model corrected by x the same
// morning).
//
// THE MODEL (x's words, corrected): the form's top-level choices
// are Home time / Payday / Other. A DOCTOR VISIT IS HOME TIME —
// it is a REASON for home time, not its own category: inside
// Home time the driver picks the reason (Doctor visit / Family /
// Personal-rest / Other reason), and ALL home time follows the
// one flow — it lands as a REQUEST ("waiting on the desk",
// dashed on the calendar) until dispatch or the fleet owner
// approves it (solid) or declines it. An owner-operator's home
// time is auto-approved — he's his own boss; it acts as a
// reminder. Payday markers and plain Other notes are personal
// entries: straight on the driver's own calendar, no approval,
// and (profile-scoped by the app's privacy law) nobody else's
// calendar carries them.
//
// The request flow is the app's existing time-off machinery
// (requestOffDuty + the desk's approve/decline queues + the
// driver's request record) — this module only decides which
// door each choice walks through and the plain words around it.

export const ADD_MY_OWN_CATEGORIES = [
  { id: "home_time", label: "Home time", icon: "🏠", flow: "request" },
  { id: "payday", label: "Payday", icon: "💵", flow: "straight_on" },
  { id: "other", label: "Other", icon: "📍", flow: "straight_on" },
] as const;

export type AddMyOwnCategory = (typeof ADD_MY_OWN_CATEGORIES)[number]["id"];
export type AddMyOwnFlow = (typeof ADD_MY_OWN_CATEGORIES)[number]["flow"];

/** Which door a category walks through: "request" rides the
 *  time-off request machinery (approval where the fleet's mode
 *  requires it); "straight_on" is a personal calendar entry. */
export function addMyOwnFlow(category: AddMyOwnCategory): AddMyOwnFlow {
  return ADD_MY_OWN_CATEGORIES.find((c) => c.id === category)?.flow ?? "straight_on";
}

/** The reasons inside Home time — each is the existing time-off
 *  request type of the same name (server OFF_DUTY_REQUEST_TYPES),
 *  so the desk's queues and labels never learn a second system.
 *  Doctor visit rides "medical" (its label there already reads
 *  "Medical / doctor visit"). */
export const HOME_TIME_REASONS = [
  { id: "medical", label: "Doctor visit", icon: "🩺" },
  { id: "family", label: "Family", icon: "👨‍👧" },
  { id: "personal", label: "Personal / rest", icon: "🛋️" },
  { id: "home_time", label: "Other reason", icon: "🏠" },
] as const;

export type HomeTimeReason = (typeof HOME_TIME_REASONS)[number]["id"];

/** The behavior note under the form, in plain words, for the
 *  choice in front of the driver — he reads what will happen
 *  BEFORE he sends, never after. */
export function addMyOwnNote(category: AddMyOwnCategory, needsApproval: boolean): string {
  if (category === "home_time") {
    return needsApproval
      ? "Home time goes to the desk as a request — it shows dashed on your calendar while you wait, and solid once it's approved."
      : "You're your own boss here — your home time goes straight on your calendar as approved.";
  }
  if (category === "payday") {
    return "A payday marker on your own calendar — no approval, and nobody else sees it.";
  }
  return "A note on your own calendar — no approval, and nobody else sees it.";
}

/** The driver's own home-time status, in the plain words x
 *  named: Waiting for approval / Approved / Declined. */
export function homeTimeStatusWords(status: string): string {
  switch (status) {
    case "pending":
      return "Waiting for approval";
    case "approved":
      return "Approved";
    case "denied":
      return "Declined";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}
