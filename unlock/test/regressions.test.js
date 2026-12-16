// Property-based regression tests: one per bug the unlock service has had fixed. Each draws a few hundred random
// inputs from a seeded generator and checks a property the bug broke. A failure prints the seed, the case and its
// input; PROP_SEED=<n> node --test replays a case as case 0, or tries a different run.

import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { paymentPage, paypalPage, statusPage } from "../src/page.js";
import { hmacSha256Hex } from "../src/razorpay.js";

// ---- A tiny seeded property checker (no dependencies) -----------------------------------------------------------

const SEED = Number(process.env.PROP_SEED ?? 20261216);

function mulberry32(a) {
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function random(seed) {
  const next = mulberry32(seed);
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    word: (min, max) => {
      const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_";
      let s = "";
      for (let n = r.int(min, max); n > 0; n--) s += chars[Math.floor(next() * chars.length)];
      return s;
    },
  };
  return r;
}

async function forAll(name, cases, gen, check) {
  assert.ok(cases >= 200, "a property needs at least 200 cases");
  for (let i = 0; i < cases; i++) {
    const caseSeed = SEED + i;
    const input = gen(random(caseSeed));
    try {
      await check(input);
    } catch (error) {
      throw new Error(
        `Property "${name}" failed: seed ${SEED}, case ${i} (PROP_SEED=${caseSeed} replays it as case 0)\n` +
          `input: ${JSON.stringify(input)}\n${error.message}`,
        { cause: error },
      );
    }
  }
}

// ---- The Worker's surroundings, as in index.test.js ---------------------------------------------------------------

function fakeKV() {
  const map = new Map();
  return {
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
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

function newEnv(overrides = {}) {
  return {
    ORDERS: fakeKV(),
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
    ...overrides,
  };
}

const callbackUrl = (id) => `https://apps.garmin.com/appUnlock?appUnlockRequestId=${id}`;
const appPageUrl = "https://apps.garmin.com/apps/abc";

function unlockUrl(id) {
  const url = new URL("https://unlock.test/unlock");
  url.searchParams.set("appUnlockRequestId", id);
  url.searchParams.set("callbackUrl", callbackUrl(id));
  url.searchParams.set("appPageUrl", appPageUrl);
  return url;
}

const withCountry = (country) => (country ? { "cf-ipcountry": country } : {});

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push(String(input));
    return handler(String(input), init);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const TRIAL_OVER = /trial (has |is )?(ended|over|expired)|trial ended/i;

// ---- 6ad21c3: "Don't tell early payers their trial has ended" -----------------------------------------------------
// The payment page said "Your seven-day trial has ended", though Garmin shows Unlock during the trial too.
// Property: no page the service shows a buyer, for any country, price, request or stored status, says the trial is over.

test("6ad21c3: no page tells a buyer their trial has ended", async () => {
  await forAll(
    "no page says the trial is over",
    300,
    (r) => ({
      id: `req-${r.word(1, 40)}`,
      country: r.pick(["IN", "in", "US", "GB", "DE", "BR", "", "JP"]),
      priceInr: r.int(100, 10_000_000),
      priceUsd: r.int(1, 100_000),
      international: r.pick(["on", "off"]),
      stored: r.pick([null, "pending", "paid", "unlocked", "failed"]),
      storedCurrency: r.pick(["INR", "USD"]),
    }),
    async (c) => {
      const env = newEnv({ PRICE_INR: String(c.priceInr), PRICE_USD: String(c.priceUsd), INTERNATIONAL_CHECKOUT: c.international });
      if (c.stored) {
        await env.ORDERS.put(
          `req:${c.id}`,
          JSON.stringify({
            requestId: c.id,
            callbackUrl: callbackUrl(c.id),
            appPageUrl,
            amount: c.storedCurrency === "INR" ? c.priceInr : c.priceUsd,
            currency: c.storedCurrency,
            status: c.stored,
          }),
        );
      }
      await withFetch(
        async (url) => {
          throw new Error(`opening a page must not call out: ${url}`);
        },
        async () => {
          const response = await worker.fetch(new Request(unlockUrl(c.id), { headers: withCountry(c.country) }), env);
          const html = await response.text();
          assert.doesNotMatch(html, TRIAL_OVER, "/unlock");
          const back = await worker.fetch(new Request(`https://unlock.test/return?rid=${encodeURIComponent(c.id)}`), env);
          assert.doesNotMatch(await back.text(), TRIAL_OVER, "/return");
        },
      );
      // The page builders themselves, with any amount and currency.
      const amount = c.storedCurrency === "INR" ? c.priceInr : c.priceUsd;
      const args = { amount, currency: c.storedCurrency, requestId: c.id, callbackUrl: callbackUrl(c.id), appPageUrl };
      assert.doesNotMatch(paymentPage(args), TRIAL_OVER, "paymentPage");
      assert.doesNotMatch(paypalPage({ ...args, clientId: "paypal_client" }), TRIAL_OVER, "paypalPage");
      assert.doesNotMatch(statusPage({ status: c.stored ?? "pending", appPageUrl, requestId: c.id }), TRIAL_OVER, "statusPage");
    },
  );
});

// ---- e199055: "one payment state machine, webhook and cron finish what the browser didn't" -------------------------
// Before it, a Razorpay payment whose Garmin call failed left the request "pending": reopening Garmin's Unlock link
// showed the Pay button again (the buyer could pay twice), and nothing ever retried Garmin (the payment was lost).
// Property, over random interleavings of a buyer, Razorpay's webhook (with redelivery), the cron job, and a Garmin
// that answers at random:
//   1. once Razorpay has confirmed the money, the buyer is never offered a payment again;
//   2. Garmin is never called again once it has confirmed the unlock;
//   3. the stored status never moves backwards (pending < paid < unlocked);
//   4. once Garmin is reachable, the next cron run finishes every confirmed payment: nothing paid stays locked.

const GARMIN = [200, 202, 409, 429, 500, 502, 503, "timeout"];
const GARMIN_OK = new Set([200, 202, 409]);
const RANK = { pending: 0, paid: 1, unlocked: 2, failed: 2 };

function scenario(r) {
  const steps = [];
  for (let n = r.int(2, 12); n > 0; n--) {
    const kind = r.pick(["webhook", "webhook", "cron", "cron", "open", "pay", "return"]);
    steps.push(kind === "webhook" || kind === "cron" ? { kind, garmin: r.pick(GARMIN) } : { kind });
  }
  return { id: `req-${r.word(4, 24)}`, steps };
}

async function signedCapture(env, orderId, paymentId) {
  const body = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: 19900, currency: "INR" } } },
  });
  const signature = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, body);
  return new Request("https://unlock.test/razorpay/webhook", {
    method: "POST",
    headers: { "x-razorpay-signature": signature },
    body,
  });
}

const offersPayment = (html) => /id="pay"|paypal-button-container|\/api\/create-order|\/api\/paypal\/create-order/.test(html);

async function status(env, id) {
  const raw = await env.ORDERS.get(`req:${id}`);
  return raw ? JSON.parse(raw).status ?? "pending" : null;
}

const runCron = (env) =>
  // A Worker without a cron entry has nothing that retries: the run does nothing.
  typeof worker.scheduled === "function" ? worker.scheduled({ scheduledTime: Date.now(), cron: "*/5 * * * *" }, env, {}) : null;

test("e199055: a confirmed payment is never offered again, never unlocked twice, and always finished", async (t) => {
  // Each status change logs a line; thousands of them would bury the result.
  for (const level of ["log", "warn", "error"]) t.mock.method(console, level, () => {});
  await forAll("payment state machine", 300, scenario, async ({ id, steps }) => {
    const env = newEnv();
    // The buyer has opened the page and pressed Pay: the order exists, nothing is confirmed yet.
    await env.ORDERS.put(
      `req:${id}`,
      JSON.stringify({ requestId: id, callbackUrl: callbackUrl(id), appPageUrl, amount: 19900, currency: "INR", country: "IN", status: "pending", orderId: "order_1" }),
    );
    await env.ORDERS.put("order:order_1", id);

    let moneyTaken = false;
    let garminConfirmed = false;
    let lastRank = 0;
    let garmin = 200;
    // The Worker catches what a fetch throws, so a broken rule seen inside a call is noted and asserted after it.
    const broken = [];

    const fetchHandler = async (url) => {
      if (url.startsWith("https://apps.garmin.com/")) {
        if (garminConfirmed) broken.push("Garmin called again after it confirmed the unlock");
        if (garmin === "timeout") throw new DOMException("The operation timed out.", "TimeoutError");
        if (GARMIN_OK.has(garmin)) garminConfirmed = true;
        return new Response("", { status: garmin });
      }
      if (url === "https://api.razorpay.com/v1/orders") {
        if (moneyTaken) broken.push("a second Razorpay order for a request that is already paid");
        return new Response(JSON.stringify({ id: "order_1", amount: 19900, currency: "INR" }), { status: 200 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };

    await withFetch(fetchHandler, async () => {
      for (const [i, step] of steps.entries()) {
        const where = `step ${i} (${step.kind})`;
        if (step.garmin !== undefined) garmin = step.garmin;
        if (step.kind === "webhook") {
          await worker.fetch(await signedCapture(env, "order_1", "pay_1"), env);
          moneyTaken = true;
        } else if (step.kind === "cron") {
          await runCron(env);
        } else if (step.kind === "open") {
          const html = await (await worker.fetch(new Request(unlockUrl(id), { headers: withCountry("IN") }), env)).text();
          if (moneyTaken) assert.ok(!offersPayment(html), `${where}: Garmin's Unlock link offered a paid buyer a payment`);
        } else if (step.kind === "pay") {
          const response = await worker.fetch(
            new Request("https://unlock.test/api/create-order", {
              method: "POST",
              headers: { "content-type": "application/json", ...withCountry("IN") },
              body: JSON.stringify({ requestId: id, callbackUrl: callbackUrl(id), appPageUrl }),
            }),
            env,
          );
          const body = await response.json();
          if (moneyTaken) assert.ok(!(response.ok && body.order_id), `${where}: a paid buyer was given an order to pay`);
        } else if (step.kind === "return") {
          await worker.fetch(new Request(`https://unlock.test/return?rid=${id}`), env);
        }
        assert.deepEqual(broken, [], where);
        const now = await status(env, id);
        assert.ok(now in RANK, `${where}: unknown status ${now}`);
        assert.ok(RANK[now] >= lastRank, `${where}: status moved back to ${now}`);
        lastRank = RANK[now];
      }

      // Garmin is reachable again: the next cron run must finish whatever was paid for.
      garmin = 200;
      await runCron(env);
      assert.deepEqual(broken, [], "the last cron run");
    });

    const final = await status(env, id);
    if (moneyTaken) {
      assert.ok(garminConfirmed, "a confirmed payment never got Garmin's unlock");
      assert.equal(final, "unlocked", "a confirmed payment is not stored as unlocked");
    } else {
      assert.equal(final, "pending");
      assert.ok(!garminConfirmed, "Garmin unlocked a request nobody paid for");
    }
  });
});
