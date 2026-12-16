// Invariants the unlock Worker relies on without stating them, each either proved (exhaustively over a small domain,
// or by a seeded randomized search against a reference model) or shown false by a counterexample.
//
// C1-C4 below were counterexamples found here; each is now a regular test that guards its fix.
// The randomized tests print their seed; rerun one with INVARIANT_SEED=<seed> node --test.

import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { EVENTS, STATUSES, nextStatus, parseRecord } from "../src/state.js";
import { hmacSha256Hex, timingSafeEqual, verifyPaymentSignature, verifyWebhook } from "../src/razorpay.js";
import { amountValue } from "../src/paypal.js";
import { percentEncode, signatureBaseString } from "../src/oauth1.js";

// ---- helpers --------------------------------------------------------------------------------------------------------

const SEED = Number(process.env.INVARIANT_SEED ?? 20261216);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The KV fake of index.test.js, plus a hook on every put and synchronous reads for assertions. */
function fakeKV({ onPut = () => {} } = {}) {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      onPut(key, value, map.get(key));
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "", limit = 1000 } = {}) {
      const names = [...map.keys()].filter((key) => key.startsWith(prefix)).sort();
      return { keys: names.slice(0, limit).map((name) => ({ name })), list_complete: names.length <= limit };
    },
  };
}

function newEnv(kv = fakeKV()) {
  return {
    ORDERS: kv,
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "razorpay_secret",
    RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
    GARMIN_OAUTH_KEY: "garmin_key",
    GARMIN_OAUTH_SECRET: "garmin_secret",
    PRICE_INR: "19900",
    PRICE_USD: "199",
    INTERNATIONAL_CHECKOUT: "on",
    PAYPAL_CLIENT_ID: "paypal_client",
    PAYPAL_CLIENT_SECRET: "paypal_secret",
    PAYPAL_ENV: "sandbox",
    PAYPAL_WEBHOOK_ID: "paypal_webhook_id",
  };
}

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function record(id, overrides = {}) {
  return JSON.stringify({
    requestId: id,
    callbackUrl: `https://apps.garmin.com/appUnlock?appUnlockRequestId=${id}`,
    appPageUrl: "https://apps.garmin.com/apps/abc",
    amount: 19900,
    currency: "INR",
    status: "pending",
    ...overrides,
  });
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => handler(String(input), init);
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function razorpayWebhookRequest(body, secret = "webhook_secret") {
  return new Request("https://unlock.test/razorpay/webhook", {
    method: "POST",
    headers: { "x-razorpay-signature": await hmacSha256Hex(secret, body) },
    body,
  });
}

const PAYPAL_HEADERS = {
  "paypal-transmission-id": "t-id",
  "paypal-transmission-time": "t-time",
  "paypal-cert-url": "https://example.test/cert",
  "paypal-auth-algo": "SHA256withRSA",
  "paypal-transmission-sig": "t-sig",
};

function paypalWebhookRequest(id, value = "1.99", currency = "USD") {
  return new Request("https://unlock.test/api/paypal/webhook", {
    method: "POST",
    headers: PAYPAL_HEADERS,
    body: JSON.stringify({
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: {
        id: "CAPTURE_1",
        custom_id: id,
        amount: { currency_code: currency, value },
        supplementary_data: { related_ids: { order_id: "PP_1" } },
      },
    }),
  });
}

const RANK = { pending: 0, paid: 1, unlocked: 2, failed: 2 };
const statusOf = (kv, id) => (kv.map.has(`req:${id}`) ? JSON.parse(kv.map.get(`req:${id}`)).status : null);

// ---- I1: the state machine (state.js) -------------------------------------------------------------------------------

test("I1 proved exhaustively: every event sequence of length <= 8 from every status is monotone, and unlocked/failed are absorbing", () => {
  let sequences = 0;
  const walk = (status, depth, seenPayment, fromPending) => {
    sequences += 1;
    if (depth === 8) return;
    for (const event of EVENTS) {
      const to = nextStatus(status, event);
      if (to === null) continue; // a refused move leaves the stored status as it is
      assert.ok(STATUSES.includes(to));
      assert.ok(RANK[to] >= RANK[status], `${status} -${event}-> ${to} goes backward`);
      if (status === "unlocked") assert.equal(to, "unlocked");
      if (status === "failed") assert.fail("failed has a way out");
      const paidNow = seenPayment || event === "payment_confirmed";
      // From pending, nothing beyond pending is reachable without a payment confirmation on the path.
      if (fromPending && to !== "pending") assert.ok(paidNow, `${to} reached from pending without a payment`);
      // A repeat of the same event right away is refused or changes nothing.
      const again = nextStatus(to, event);
      assert.ok(again === null || again === to, `${event} twice moves ${status} -> ${to} -> ${again}`);
      walk(to, depth + 1, paidNow, fromPending);
    }
  };
  for (const s of STATUSES) walk(s, 0, false, s === "pending");
  assert.ok(sequences > 100);
});

test("I1b proved exhaustively: parseRecord yields a known status or throws, for every status value class", () => {
  const candidates = [...STATUSES, undefined, null, "", "refunded", "PAID", 1, true, {}, []];
  for (const status of candidates) {
    const raw = JSON.stringify(status === undefined ? { requestId: "a" } : { requestId: "a", status });
    let parsed;
    try {
      parsed = parseRecord(raw);
    } catch {
      assert.ok(!STATUSES.includes(status) && status !== undefined && status !== null);
      continue;
    }
    assert.ok(STATUSES.includes(parsed.status), String(status));
  }
});

// ---- I2: signature checks -------------------------------------------------------------------------------------------

test("I2 timingSafeEqual == (===): exhaustive on all strings of length <= 2 over 6 symbols, plus 20000 seeded random pairs", (t) => {
  const alphabet = ["a", "b", "0", "é", "\ud83d", "\u0000"];
  const strings = [""];
  for (const x of alphabet) strings.push(x);
  for (const x of alphabet) for (const y of alphabet) strings.push(x + y);
  for (const a of strings) for (const b of strings) assert.equal(timingSafeEqual(a, b), a === b, JSON.stringify([a, b]));
  const rnd = mulberry32(SEED);
  t.diagnostic(`seed ${SEED}`);
  for (let k = 0; k < 20000; k++) {
    const n = 1 + Math.floor(rnd() * 70);
    let a = "";
    for (let i = 0; i < n; i++) a += String.fromCharCode(Math.floor(rnd() * 0x10000));
    // Same length, one code unit off (the case timing attacks probe), or equal.
    const i = Math.floor(rnd() * n);
    const b = rnd() < 0.5 ? a : a.slice(0, i) + String.fromCharCode(a.charCodeAt(i) ^ (1 + Math.floor(rnd() * 0xffff))) + a.slice(i + 1);
    assert.equal(timingSafeEqual(a, b), a === b);
  }
  for (const bad of [null, undefined, 1, {}]) assert.equal(timingSafeEqual(bad, "x"), false);
});

test("I2b proved exhaustively: a Razorpay webhook signature with any single hex digit changed is refused (64 x 15 cases)", async () => {
  const body = '{"event":"payment.captured"}';
  const good = await hmacSha256Hex("webhook_secret", body);
  assert.equal(await verifyWebhook(body, good, "webhook_secret"), true);
  assert.equal(await verifyWebhook(body, ` ${good.toUpperCase()} `, "webhook_secret"), true);
  let cases = 0;
  for (let i = 0; i < good.length; i++) {
    for (const d of "0123456789abcdef") {
      if (d === good[i]) continue;
      const bad = good.slice(0, i) + d + good.slice(i + 1);
      assert.equal(await verifyWebhook(body, bad, "webhook_secret"), false);
      cases += 1;
    }
  }
  assert.equal(cases, 64 * 15);
  // No secret configured, or no header: always refused (WebCrypto would even throw on a zero-length HMAC key, so the
  // `!secret` guard at razorpay.js:84,94 is what keeps an unset secret from turning into a 500).
  for (const secret of ["", undefined, null]) {
    assert.equal(await verifyWebhook(body, good, secret), false);
    assert.equal(await verifyPaymentSignature({ orderId: "o", paymentId: "p", signature: good, secret }), false);
  }
  for (const header of ["", null, undefined]) assert.equal(await verifyWebhook(body, header, "webhook_secret"), false);
});

test("I2c: the checkout signature binds order and payment: 1000 seeded swaps/edits of either id are refused", async (t) => {
  const rnd = mulberry32(SEED + 1);
  t.diagnostic(`seed ${SEED + 1}`);
  for (let k = 0; k < 1000; k++) {
    const orderId = `order_${Math.floor(rnd() * 1e9)}`;
    const paymentId = `pay_${Math.floor(rnd() * 1e9)}`;
    const signature = await hmacSha256Hex("razorpay_secret", `${orderId}|${paymentId}`);
    assert.equal(await verifyPaymentSignature({ orderId, paymentId, signature, secret: "razorpay_secret" }), true);
    const other = `order_${Math.floor(rnd() * 1e9)}`;
    if (other !== orderId) {
      assert.equal(await verifyPaymentSignature({ orderId: other, paymentId, signature, secret: "razorpay_secret" }), false);
    }
    assert.equal(await verifyPaymentSignature({ orderId: paymentId, paymentId: orderId, signature, secret: "razorpay_secret" }), false);
  }
});

// ---- I3: amounts ----------------------------------------------------------------------------------------------------

test("I3 proved exhaustively: PayPal's decimal amount reads back to the same minor units for every amount 0..1,000,000", () => {
  for (let c = 0; c <= 1_000_000; c++) {
    // What createPayPalOrder sends, then what the capture and webhook handlers compare it with (index.js:471, 517).
    assert.equal(Math.round(Number(amountValue(c)) * 100), c);
  }
});

// ---- I4: OAuth1 encoding --------------------------------------------------------------------------------------------

test("I4 proved exhaustively: percentEncode leaves exactly RFC 3986 unreserved characters and %XX-encodes every other code point", () => {
  const unreserved = /^[A-Za-z0-9\-._~]$/;
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue; // lone surrogates: new URL() has already replaced them with U+FFFD
    const ch = String.fromCodePoint(cp);
    const out = percentEncode(ch);
    if (unreserved.test(ch)) {
      assert.equal(out, ch);
    } else {
      const bytes = [...new TextEncoder().encode(ch)];
      assert.equal(out, bytes.map((b) => "%" + b.toString(16).toUpperCase().padStart(2, "0")).join(""));
    }
  }
  // Output is ASCII, so the JS string sort in signatureBaseString is the byte order RFC 5849 3.4.1.3.2 asks for.
  const base = signatureBaseString("GET", "https://apps.garmin.com/x?b=2&a=%C3%A9&a=1", { z: "!" });
  assert.equal(base, "GET&https%3A%2F%2Fapps.garmin.com%2Fx&a%3D%25C3%25A9%26a%3D1%26b%3D2%26z%3D%2521");
});

// ---- I5: the whole Worker, sequentially, against a reference model -------------------------------------------------

const GARMIN_MODES = [200, 202, 409, 500, 503, 404, "throw"];
const garminOk = (mode) => mode === 200 || mode === 202 || mode === 409;
const DAY = 24 * 60 * 60 * 1000;

test("I5 argued + tested: 1000 seeded random histories of webhooks, replays, checkouts and cron runs match the model", async (t) => {
  const seed = SEED + 2;
  t.diagnostic(`seed ${seed}`);
  const rnd = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const realNow = Date.now;
  let clock = 1_800_000_000_000;
  Date.now = () => clock;
  let steps = 0;
  try {
    for (let run = 0; run < 1000; run++) {
      const ids = { R: "req-R", U: "req-U" }; // R pays with Razorpay in INR, U with PayPal in USD
      let allowPaid = null; // the request a valid confirmation is being delivered for, during that action only
      const history = { [ids.R]: ["pending"], [ids.U]: ["pending"] };
      // Hooks run inside the Worker, whose try/catch would swallow a thrown assertion: collect, then check per step.
      const violations = [];
      const check = (fn) => {
        try {
          fn();
        } catch (error) {
          violations.push(error.message);
        }
      };
      const kv = fakeKV({
        onPut: (key, value) => check(() => {
          if (!key.startsWith("req:")) return;
          const id = key.slice(4);
          const to = JSON.parse(value).status;
          const from = history[id].at(-1);
          assert.ok(RANK[to] >= RANK[from], `stored ${id} went ${from} -> ${to}`);
          if (from === "failed" || from === "unlocked") assert.equal(to, from, `${id} left ${from}`);
          if (from === "pending" && to !== "pending") assert.equal(allowPaid, id, `${id} became ${to} without a valid payment`);
          history[id].push(to);
        }),
      });
      kv.map.set(`req:${ids.R}`, record(ids.R, { orderId: "order_1" }));
      kv.map.set("order:order_1", ids.R);
      kv.map.set(`req:${ids.U}`, record(ids.U, { amount: 199, currency: "USD", paypalOrderId: "PP_1" }));
      kv.map.set("paypal:PP_1", ids.U);
      const env = newEnv(kv);
      const model = { [ids.R]: { status: "pending", paidAt: null }, [ids.U]: { status: "pending", paidAt: null } };

      let step = {};
      const handler = async (url) => {
        if (url.startsWith("https://apps.garmin.com/")) {
          const id = new URL(url).searchParams.get("appUnlockRequestId");
          // Garmin is only ever called for a request stored as paid (index.js:660).
          check(() => assert.equal(statusOf(kv, id), "paid", `Garmin called for ${id} stored as ${statusOf(kv, id)}`));
          if (step.garmin === "throw") throw new DOMException("The operation timed out.", "TimeoutError");
          return new Response("", { status: step.garmin });
        }
        if (url === "https://api.razorpay.com/v1/payments/pay_1") {
          return jsonResponse({ id: "pay_1", order_id: "order_1", status: step.payStatus, amount: step.amount, currency: step.currency });
        }
        if (url.endsWith("/v1/oauth2/token")) return jsonResponse({ access_token: "tok", expires_in: 3600 });
        if (url.endsWith("/v1/notifications/verify-webhook-signature")) {
          return jsonResponse({ verification_status: step.verified ? "SUCCESS" : "FAILURE" });
        }
        if (url.endsWith("/v2/checkout/orders/PP_1/capture")) {
          return jsonResponse({
            id: "PP_1",
            status: "COMPLETED",
            purchase_units: [{ custom_id: ids.U, payments: { captures: [{ id: "CAPTURE_1", status: step.captureStatus, amount: { currency_code: step.currency, value: step.value } }] } }],
          });
        }
        throw new Error(`unexpected fetch ${url}`);
      };

      const nSteps = 5 + Math.floor(rnd() * 20);
      for (let s = 0; s < nSteps; s++) {
        steps += 1;
        clock += Math.floor(rnd() * 10 * 60 * 60 * 1000);
        const kind = pick(["rzpWebhook", "verify", "ppWebhook", "ppCapture", "cron", "cron"]);
        const amountOk = rnd() < 0.75;
        const currencyOk = rnd() < 0.85;
        step = { garmin: pick(GARMIN_MODES) };
        const before = { [ids.R]: { ...model[ids.R] }, [ids.U]: { ...model[ids.U] } };
        let valid = false;
        let target = null;
        let request;
        if (kind === "rzpWebhook") {
          target = ids.R;
          const event = pick(["payment.captured", "payment.captured", "payment.failed", "refund.processed", "payment.authorized"]);
          const sigOk = rnd() < 0.8;
          valid = sigOk && event === "payment.captured" && amountOk && currencyOk;
          const body = JSON.stringify({
            event,
            payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: amountOk ? 19900 : 100, currency: currencyOk ? "INR" : "USD" } } },
          });
          request = await razorpayWebhookRequest(body, sigOk ? "webhook_secret" : "wrong_secret");
        } else if (kind === "verify") {
          target = ids.R;
          const sigOk = rnd() < 0.8;
          step.payStatus = pick(["captured", "captured", "authorized", "failed"]);
          step.amount = amountOk ? 19900 : 100;
          step.currency = currencyOk ? "INR" : "USD";
          valid = sigOk && step.payStatus === "captured" && amountOk && currencyOk;
          const signature = await hmacSha256Hex(sigOk ? "razorpay_secret" : "nope", "order_1|pay_1");
          request = new Request("https://unlock.test/api/verify-payment", {
            method: "POST",
            body: JSON.stringify({ razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: signature }),
          });
        } else if (kind === "ppWebhook") {
          target = ids.U;
          step.verified = rnd() < 0.8;
          valid = step.verified && amountOk && currencyOk;
          request = paypalWebhookRequest(ids.U, amountOk ? "1.99" : "1.00", currencyOk ? "USD" : "EUR");
        } else if (kind === "ppCapture") {
          target = ids.U;
          step.captureStatus = pick(["COMPLETED", "COMPLETED", "PENDING"]);
          step.value = amountOk ? "1.99" : "1.00";
          step.currency = currencyOk ? "USD" : "EUR";
          valid = step.captureStatus === "COMPLETED" && amountOk && currencyOk;
          request = new Request("https://unlock.test/api/paypal/capture-order", {
            method: "POST",
            body: JSON.stringify({ requestId: ids.U, orderId: "PP_1" }),
          });
        }

        // The reference model: what the README rules say must happen.
        if (kind === "cron") {
          // A batch of 8 holds both requests, and the fetch mock answers every Garmin call alike.
          for (const id of [ids.R, ids.U]) {
            const m = model[id];
            if (m.status !== "paid") continue;
            if (garminOk(step.garmin)) m.status = "unlocked";
            else if (clock - m.paidAt >= DAY) m.status = "failed";
          }
        } else if (valid) {
          const m = model[target];
          const webhook = kind === "rzpWebhook" || kind === "ppWebhook";
          if (m.status === "pending") {
            m.status = "paid";
            m.paidAt = clock;
          }
          if (m.status === "paid" && (webhook || before[target].status === "pending") && garminOk(step.garmin)) m.status = "unlocked";
        }

        allowPaid = valid ? target : null;
        await withFetch(handler, async () => {
          if (kind === "cron") await worker.scheduled({}, env, {});
          else await worker.fetch(request, env);
        });
        allowPaid = null;

        assert.deepEqual(violations, [], `run ${run} step ${s} ${kind}`);
        for (const id of [ids.R, ids.U]) {
          const where = `run ${run} step ${s} ${kind} valid=${valid} garmin=${step.garmin} ${id}`;
          assert.equal(statusOf(kv, id), model[id].status, where);
          // Side indexes agree with the record (index.js:649, 687-688).
          assert.equal(kv.map.has(`paid:${id}`), model[id].status === "paid", `${where} paid: index`);
          assert.equal(kv.map.has(`done:${id}`), model[id].status === "unlocked", `${where} done: marker`);
          assert.equal(kv.map.has(`failed:${id}`), model[id].status === "failed", `${where} failed: marker`);
        }
      }
    }
  } finally {
    Date.now = realNow;
  }
  t.diagnostic(`${steps} steps`);
  assert.ok(steps >= 10000);
});

// ---- Counterexamples ------------------------------------------------------------------------------------------------

test(
  "C1 stored status never goes backward when the checkout callback and the webhook overlap",

  async () => {
    const history = [];
    const kv = fakeKV({ onPut: (key, value) => key === "req:req-1" && history.push(JSON.parse(value).status) });
    kv.map.set("req:req-1", record("req-1", { orderId: "order_1" }));
    kv.map.set("order:order_1", "req-1");
    const env = newEnv(kv);
    const lookup = deferred();
    const lookupStarted = deferred();
    let garminCalls = 0;
    await withFetch(
      async (url) => {
        if (url.startsWith("https://api.razorpay.com/v1/payments/")) {
          lookupStarted.resolve();
          return lookup.promise;
        }
        if (url.startsWith("https://apps.garmin.com/")) {
          garminCalls += 1;
          // Garmin unlocks on the first call; the second call's answer is lost on the way back.
          if (garminCalls === 1) return new Response("", { status: 200 });
          throw new DOMException("The operation timed out.", "TimeoutError");
        }
        throw new Error(url);
      },
      async () => {
        // The buyer's page posts the checkout callback; it has read the record (pending) and waits on Razorpay.
        const signature = await hmacSha256Hex("razorpay_secret", "order_1|pay_1");
        const verify = worker.fetch(
          new Request("https://unlock.test/api/verify-payment", {
            method: "POST",
            body: JSON.stringify({ razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: signature }),
          }),
          env,
        );
        await lookupStarted.promise;
        // Meanwhile Razorpay's webhook arrives and finishes: paid, Garmin 200, unlocked.
        const body = JSON.stringify({
          event: "payment.captured",
          payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 19900, currency: "INR" } } },
        });
        await worker.fetch(await razorpayWebhookRequest(body), env);
        assert.equal(statusOf(kv, "req-1"), "unlocked");
        lookup.resolve(jsonResponse({ id: "pay_1", order_id: "order_1", status: "captured", amount: 19900, currency: "INR" }));
        await verify;
      },
    );
    for (let i = 1; i < history.length; i++) assert.ok(RANK[history[i]] >= RANK[history[i - 1]], `went ${history.join(" -> ")}`);
  },
);

test(
  "C2 a request Garmin has unlocked is never stored as failed",

  async () => {
    const kv = fakeKV();
    const paidAt = Date.now() - 25 * 60 * 60 * 1000; // a day after the payment, PayPal still redelivers webhooks
    kv.map.set("req:req-U", record("req-U", { amount: 199, currency: "USD", paypalOrderId: "PP_1", status: "paid", paymentId: "CAPTURE_1", paidAt }));
    kv.map.set("paid:req-U", String(paidAt));
    kv.map.set("paypal:PP_1", "req-U");
    const env = newEnv(kv);
    const cronGarmin = deferred();
    const cronCalled = deferred();
    let garminCalls = 0;
    await withFetch(
      async (url) => {
        if (url.endsWith("/v1/oauth2/token")) return jsonResponse({ access_token: "tok", expires_in: 3600 });
        if (url.endsWith("/v1/notifications/verify-webhook-signature")) return jsonResponse({ verification_status: "SUCCESS" });
        if (url.startsWith("https://apps.garmin.com/")) {
          garminCalls += 1;
          if (garminCalls === 1) {
            cronCalled.resolve();
            return cronGarmin.promise; // the cron job's call hangs until its 10 s timeout
          }
          return new Response("", { status: 200 }); // the webhook's call unlocks
        }
        throw new Error(url);
      },
      async () => {
        const cron = worker.scheduled({}, env, {});
        await cronCalled.promise;
        const hook = await worker.fetch(paypalWebhookRequest("req-U"), env);
        assert.equal(hook.status, 200);
        assert.equal(statusOf(kv, "req-U"), "unlocked");
        cronGarmin.reject(new DOMException("The operation timed out.", "TimeoutError"));
        await cron;
      },
    );
    assert.equal(kv.map.get("done:req-U"), "1");
    assert.equal(statusOf(kv, "req-U"), "unlocked", `stored ${statusOf(kv, "req-U")}, failed:=${kv.map.get("failed:req-U")}`);
  },
);

test(
  "C3 a captured Razorpay payment is never acknowledged as 'unknown order' (KV is eventually consistent)",

  async () => {
    // Two Cloudflare locations over one KV store. Writes are seen at once where they were made, and elsewhere only
    // after 60 s, as Cloudflare documents for Workers KV.
    const store = new Map();
    let now = 0;
    const at = (home) => ({
      async get(key) {
        const e = store.get(key);
        return e && (e.home === home || now - e.at >= 60_000) ? e.value : null;
      },
      async put(key, value) {
        store.set(key, { value, at: now, home });
      },
      async delete(key) {
        store.delete(key);
      },
      async list() {
        return { keys: [], list_complete: true };
      },
    });
    const buyerSide = newEnv(at("BOM"));
    const webhookSide = newEnv(at("SIN"));
    await withFetch(
      async (url) => {
        if (url.endsWith("/v1/orders")) return jsonResponse({ id: "order_1" });
        if (url.startsWith("https://apps.garmin.com/")) return new Response("", { status: 200 });
        throw new Error(url);
      },
      async () => {
        const pay = await worker.fetch(
          new Request("https://unlock.test/api/create-order", {
            method: "POST",
            headers: { "cf-ipcountry": "IN" },
            body: JSON.stringify({
              requestId: "req-1",
              callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-1",
              appPageUrl: "https://apps.garmin.com/apps/abc",
            }),
          }),
          buyerSide,
        );
        assert.equal(pay.status, 200);
        now += 20_000; // a UPI payment takes about 20 s; the buyer then closes the tab
        const body = JSON.stringify({
          event: "payment.captured",
          payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 19900, currency: "INR" } } },
        });
        const hook = await worker.fetch(await razorpayWebhookRequest(body), webhookSide);
        const answer = await hook.json();
        // 200 with "unknown order" tells Razorpay to stop; the money is captured and nothing will ever unlock.
        assert.notEqual(answer.note, "unknown order", `webhook answered ${hook.status} ${JSON.stringify(answer)}`);
      },
    );
  },
);

test(
  "C4 every paid request is eventually retried by the cron job",

  async () => {
    const kv = fakeKV();
    // E.g. records hand-edited by support to "refunded", or written by a newer version with a new status.
    for (let i = 0; i < 8; i++) {
      kv.map.set(`req:a${i}`, record(`a${i}`, { status: "refunded" }));
      kv.map.set(`paid:a${i}`, "1");
    }
    kv.map.set("req:z-buyer", record("z-buyer", { status: "paid", paidAt: Date.now() }));
    kv.map.set("paid:z-buyer", String(Date.now()));
    const env = newEnv(kv);
    const called = [];
    await withFetch(
      async (url) => {
        called.push(url);
        return new Response("", { status: 200 });
      },
      async () => {
        for (let run = 0; run < 3; run++) await worker.scheduled({}, env, {});
      },
    );
    assert.equal(statusOf(kv, "z-buyer"), "unlocked", `after 3 cron runs: ${called.length} Garmin calls, z-buyer ${statusOf(kv, "z-buyer")}`);
  },
);
