import test from "node:test";
import assert from "node:assert/strict";
import { EVENTS, STATUSES, nextStatus, parseRecord } from "../src/state.js";

// The whole table, written out from the requirement. A new status or event that is not added here fails the last
// assertion, so nobody can add one without deciding every move.
const EXPECTED = {
  pending: { payment_confirmed: "paid", garmin_confirmed: null, gave_up: null },
  paid: { payment_confirmed: "paid", garmin_confirmed: "unlocked", gave_up: "failed" },
  unlocked: { payment_confirmed: "unlocked", garmin_confirmed: "unlocked", gave_up: null },
  failed: { payment_confirmed: null, garmin_confirmed: null, gave_up: null },
};

test("every status has a decided answer for every event", () => {
  assert.deepEqual(STATUSES, ["pending", "paid", "unlocked", "failed"]);
  const actual = {};
  for (const status of STATUSES) {
    actual[status] = {};
    for (const event of EVENTS) actual[status][event] = nextStatus(status, event);
  }
  assert.deepEqual(actual, EXPECTED);
});

test("nothing unlocks without a payment, and nothing leaves unlocked or failed", () => {
  assert.equal(nextStatus("pending", "garmin_confirmed"), null);
  for (const event of EVENTS) {
    assert.notEqual(nextStatus("unlocked", event), "paid");
    assert.notEqual(nextStatus("unlocked", event), "failed");
    assert.equal(nextStatus("failed", event), null);
  }
});

test("an unknown status or event is an error, not a silent no", () => {
  assert.throws(() => nextStatus("refunded", "payment_confirmed"), /unknown unlock status/);
  assert.throws(() => nextStatus("paid", "refunded"), /unknown unlock event/);
});

test("stored records: old pending and unlocked read as they are, a missing status is pending, an unknown one is refused", () => {
  assert.equal(parseRecord('{"requestId":"a","status":"pending"}').status, "pending");
  assert.equal(parseRecord('{"requestId":"a","status":"unlocked","unlockedAt":1}').status, "unlocked");
  assert.equal(parseRecord('{"requestId":"a"}').status, "pending");
  assert.throws(() => parseRecord('{"requestId":"a","status":"refunded"}'), /unknown unlock status/);
});
