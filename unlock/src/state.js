// The life of one unlock request, and the only place that decides which moves are legal.
//
//   pending   no payment confirmed yet; the buyer may pay
//   paid      a provider confirmed the money; Garmin has not confirmed the unlock yet
//   unlocked  Garmin confirmed
//   failed    paid, but we stopped retrying Garmin; a person must unlock by hand or refund

export const STATUSES = ["pending", "paid", "unlocked", "failed"];
export const EVENTS = ["payment_confirmed", "garmin_confirmed", "gave_up"];

// A missing entry is a refused move. A move to the same status means "nothing to do", which is how a redelivered
// webhook or a second cron run stays harmless.
const MOVES = {
  pending: { payment_confirmed: "paid" },
  paid: { payment_confirmed: "paid", garmin_confirmed: "unlocked", gave_up: "failed" },
  unlocked: { payment_confirmed: "unlocked", garmin_confirmed: "unlocked" },
  failed: {},
};

/** The status after `event`, or null when that event is not allowed in `from`. */
export function nextStatus(from, event) {
  if (!STATUSES.includes(from)) throw new Error(`unknown unlock status: ${from}`);
  if (!EVENTS.includes(event)) throw new Error(`unknown unlock event: ${event}`);
  return MOVES[from][event] ?? null;
}

/**
 * Reads a stored record. Records written before `paid` and `failed` existed carry only `pending` or `unlocked`, which
 * mean the same thing now, so they pass through unchanged. An unknown status is refused rather than guessed at: guessing
 * `pending` would show a pay button to someone who may have paid.
 */
export function parseRecord(raw) {
  const record = JSON.parse(raw);
  record.status ??= "pending";
  if (!STATUSES.includes(record.status)) throw new Error(`unknown unlock status: ${record.status}`);
  return record;
}
