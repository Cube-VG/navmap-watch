import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import worker, { countryFrom, isGarminUrl, priceForCountry } from "../src/index.js";
import { hmacSha256Hex } from "../src/razorpay.js";

function fakeKV() {
  const map = new Map();
  let writes = 0;
  return {
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      writes += 1;
      map.set(key, value);
    },
    async delete(key) {
      writes += 1;
      map.delete(key);
    },
    async list({ prefix = "", limit = 1000 } = {}) {
      const names = [...map.keys()].filter((key) => key.startsWith(prefix)).sort();
      return { keys: names.slice(0, limit).map((name) => ({ name })), list_complete: names.length <= limit };
    },
    size: () => map.size,
    writes: () => writes,
  };
}

function newEnv() {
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
  };
}

function unlockRequest(country, id = "req-1") {
  const url = new URL("https://unlock.test/unlock");
  url.searchParams.set("appUnlockRequestId", id);
  url.searchParams.set("callbackUrl", `https://apps.garmin.com/appUnlock?appUnlockRequestId=${id}`);
  url.searchParams.set("appPageUrl", "https://apps.garmin.com/apps/abc");
  const headers = country ? { "cf-ipcountry": country } : {};
  return new Request(url, { headers });
}

/** Replaces global fetch for the duration of one test and records what was called. */
async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return handler(String(input), init);
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

function webhookRequest(body, signature) {
  return new Request("https://unlock.test/razorpay/webhook", {
    method: "POST",
    headers: { "x-razorpay-signature": signature },
    body,
  });
}

function apiRequest(path, body, country) {
  return new Request(`https://unlock.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(country ? { "cf-ipcountry": country } : {}) },
    body: JSON.stringify(body),
  });
}

/** What the payment page posts on the first Pay press: the same three values Garmin put in the /unlock link. */
function payBody(id = "req-1") {
  return {
    requestId: id,
    callbackUrl: `https://apps.garmin.com/appUnlock?appUnlockRequestId=${id}`,
    appPageUrl: "https://apps.garmin.com/apps/abc",
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** PayPal's token, order, capture and webhook-verification calls, plus the Garmin callback. */
function paypalMock({
  orderId = "PP_1",
  requestId = "req-1",
  orderStatus = "CREATED",
  captureStatus = "COMPLETED",
  captureValue = "1.99",
  captureCurrency = "USD",
  verification = "SUCCESS",
  garminStatus = 200,
} = {}) {
  return async (url, init = {}) => {
    if (url.endsWith("/v1/oauth2/token")) {
      return jsonResponse({ access_token: "paypal_token", expires_in: 3600 });
    }
    if (url.endsWith("/v1/notifications/verify-webhook-signature")) {
      return jsonResponse({ verification_status: verification });
    }
    if (url.endsWith("/v2/checkout/orders") && init.method === "POST") {
      return jsonResponse({ id: orderId, status: "CREATED", links: [] });
    }
    if (url.endsWith(`/v2/checkout/orders/${orderId}/capture`) && init.method === "POST") {
      return jsonResponse({
        id: orderId,
        status: "COMPLETED",
        purchase_units: [
          {
            custom_id: requestId,
            payments: {
              captures: [
                {
                  id: "CAPTURE_1",
                  status: captureStatus,
                  amount: { currency_code: captureCurrency, value: captureValue },
                },
              ],
            },
          },
        ],
      });
    }
    if (url.endsWith(`/v2/checkout/orders/${orderId}`) && init.method === "GET") {
      return jsonResponse({
        id: orderId,
        status: orderStatus,
        purchase_units: [
          {
            custom_id: requestId,
            payments:
              orderStatus === "COMPLETED"
                ? {
                    captures: [
                      {
                        id: "CAPTURE_1",
                        status: captureStatus,
                        amount: { currency_code: captureCurrency, value: captureValue },
                      },
                    ],
                  }
                : undefined,
          },
        ],
      });
    }
    if (url.startsWith("https://apps.garmin.com/")) {
      return new Response("", { status: garminStatus });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
}

async function putRequest(env, id, overrides = {}) {
  await env.ORDERS.put(
    `req:${id}`,
    JSON.stringify({
      requestId: id,
      callbackUrl: `https://apps.garmin.com/appUnlock?appUnlockRequestId=${id}`,
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
      ...overrides,
    }),
  );
}

const PAID = JSON.stringify({
  event: "payment.captured",
  payload: {
    payment: { entity: { id: "pay_1", order_id: "order_1", amount: 19900, currency: "INR" } },
  },
});

test("isGarminUrl only allows https Garmin hosts", () => {
  assert.equal(isGarminUrl("https://apps.garmin.com/appUnlock?x=1"), true);
  assert.equal(isGarminUrl("https://garmin.com/x"), true);
  assert.equal(isGarminUrl("http://apps.garmin.com/appUnlock"), false, "http is not https");
  assert.equal(isGarminUrl("https://evil.test/garmin.com"), false);
  assert.equal(isGarminUrl("https://garmin.com.evil.test/"), false);
  assert.equal(isGarminUrl("not a url"), false);
});

test("health responds", async () => {
  const response = await worker.fetch(new Request("https://unlock.test/health"), newEnv());
  assert.equal(response.status, 200);
});

test("unlock refuses a callback that isn't Garmin's", async () => {
  const url = new URL("https://unlock.test/unlock");
  url.searchParams.set("appUnlockRequestId", "req-1");
  url.searchParams.set("callbackUrl", "https://attacker.example/steal");
  url.searchParams.set("appPageUrl", "https://apps.garmin.com/apps/abc");
  const response = await worker.fetch(new Request(url), newEnv());
  assert.equal(response.status, 400);
});

test("unlock refuses when Garmin's parameters are missing", async () => {
  const response = await worker.fetch(new Request("https://unlock.test/unlock"), newEnv());
  assert.equal(response.status, 400);
});

test("priceForCountry charges India in rupees and everyone else in dollars", () => {
  assert.deepEqual(priceForCountry("IN", {}), { amount: 19900, currency: "INR" });
  assert.deepEqual(priceForCountry("in", {}), { amount: 19900, currency: "INR" });
  assert.deepEqual(priceForCountry("US", {}), { amount: 199, currency: "USD" });
  assert.deepEqual(priceForCountry("GB", {}), { amount: 199, currency: "USD" });
  assert.deepEqual(priceForCountry("", {}), { amount: 199, currency: "USD" });
  assert.deepEqual(priceForCountry("IN", { PRICE_INR: "29900" }), { amount: 29900, currency: "INR" });
  assert.deepEqual(priceForCountry("US", { PRICE_USD: "299" }), { amount: 299, currency: "USD" });
});

test("countryFrom reads Cloudflare's country and falls back to the header", () => {
  assert.equal(countryFrom(new Request("https://unlock.test", { headers: { "cf-ipcountry": "in" } })), "IN");
  assert.equal(countryFrom(new Request("https://unlock.test")), "");

  const request = new Request("https://unlock.test", { headers: { "cf-ipcountry": "US" } });
  Object.defineProperty(request, "cf", { value: { country: "IN" } });
  assert.equal(countryFrom(request), "IN", "request.cf wins over a header");

  const override = new Request("https://unlock.test/?country=US");
  assert.equal(countryFrom(override, { ALLOW_COUNTRY_OVERRIDE: "1" }), "US");
  assert.equal(countryFrom(override, {}), "", "the override must be opt-in for local development");
});

test("India gets a ₹199 INR order and the checkout API returns it", async () => {
  const env = newEnv();
  await withFetch(
    async () =>
      new Response(JSON.stringify({ id: "order_in", amount: 19900, currency: "INR" }), { status: 200 }),
    async (calls) => {
      const response = await worker.fetch(unlockRequest("IN"), env);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /₹199/);
      assert.match(html, /\/api\/create-order/);
      assert.match(html, /\/api\/verify-payment/);
      assert.doesNotMatch(html, /razorpay_secret/i, "the key secret must never reach the page");
      assert.equal(calls.length, 0, "opening the page must not create an order");

      const orderResponse = await worker.fetch(apiRequest("/api/create-order", payBody("req-1"), "IN"), env);
      assert.equal(orderResponse.status, 200);
      assert.deepEqual(await orderResponse.json(), {
        order_id: "order_in",
        amount: 19900,
        currency: "INR",
        key_id: "rzp_test_key",
      });

      assert.equal(calls.length, 1);
      const body = JSON.parse(calls[0].init.body);
      assert.equal(body.amount, 19900);
      assert.equal(body.currency, "INR");
      assert.equal(body.notes.country, "IN");

      // Pressing Pay again must reuse the order, not create a second one.
      const again = await worker.fetch(apiRequest("/api/create-order", payBody("req-1"), "IN"), env);
      assert.equal(again.status, 200);
      assert.equal((await again.json()).order_id, "order_in");
      assert.equal(calls.length, 1, "the existing order must be reused, not recreated");
    },
  );
  assert.equal(await env.ORDERS.get("order:order_in"), "req-1");
});

test("outside India gets the PayPal checkout page", async () => {
  const env = newEnv();
  const response = await worker.fetch(unlockRequest("US"), env);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /\$1\.99/);
  assert.match(html, /paypal-button-container/);
  assert.match(html, /paypal_client/);
  assert.match(html, /\/api\/paypal\/create-order/);
  assert.match(html, /\/api\/paypal\/capture-order/);
  assert.doesNotMatch(html, /paypal_secret/i, "the PayPal secret must never reach the page");

  assert.equal(env.ORDERS.size(), 0, "opening the page must not store anything or create an order");
});

test("PayPal creates a USD order, reuses it, and maps it back to the request", async () => {
  const env = newEnv();
  await worker.fetch(unlockRequest("US"), env);

  await withFetch(paypalMock({ orderId: "PP_1" }), async (calls) => {
    const response = await worker.fetch(apiRequest("/api/paypal/create-order", payBody("req-1"), "US"), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { order_id: "PP_1", amount: 199, currency: "USD" });

    const createCalls = calls.filter(
      (call) => call.url.endsWith("/v2/checkout/orders") && call.init?.method === "POST",
    );
    assert.equal(createCalls.length, 1);
    const body = JSON.parse(createCalls[0].init.body);
    assert.equal(body.intent, "CAPTURE");
    assert.equal(body.purchase_units[0].amount.value, "1.99");
    assert.equal(body.purchase_units[0].amount.currency_code, "USD");
    assert.equal(body.purchase_units[0].custom_id, "req-1");

    const again = await worker.fetch(apiRequest("/api/paypal/create-order", payBody("req-1"), "US"), env);
    assert.equal(again.status, 200);
    assert.equal((await again.json()).order_id, "PP_1");
    assert.equal(
      calls.filter((call) => call.url.endsWith("/v2/checkout/orders") && call.init?.method === "POST").length,
      1,
      "the open PayPal order must be reused",
    );
  });

  const record = JSON.parse(await env.ORDERS.get("req:req-1"));
  assert.equal(record.currency, "USD");
  assert.equal(record.country, "US");
  assert.equal(record.paypalOrderId, "PP_1");
  assert.equal(await env.ORDERS.get("paypal:PP_1"), "req-1");
});

test("PayPal capture unlocks once and rejects a mismatched amount", async () => {
  const env = newEnv();
  const id = "req-pp";
  await putRequest(env, id, {
    amount: 199,
    currency: "USD",
    country: "US",
  });
  const record = JSON.parse(await env.ORDERS.get(`req:${id}`));
  record.paypalOrderId = "PP_1";
  await env.ORDERS.put(`req:${id}`, JSON.stringify(record));
  await env.ORDERS.put("paypal:PP_1", id);

  await withFetch(paypalMock({ orderId: "PP_1", requestId: id }), async (calls) => {
    const response = await worker.fetch(
      apiRequest("/api/paypal/capture-order", { requestId: id, orderId: "PP_1" }),
      env,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, already: false, status: "unlocked" });
    assert.equal(calls.filter((call) => call.url.startsWith("https://apps.garmin.com/")).length, 1);

    const again = await worker.fetch(
      apiRequest("/api/paypal/capture-order", { requestId: id, orderId: "PP_1" }),
      env,
    );
    assert.equal(again.status, 200);
    assert.equal((await again.json()).already, true);
  });

  assert.equal(await env.ORDERS.get(`done:${id}`), "1");

  const bad = newEnv();
  await putRequest(bad, "req-bad", { amount: 199, currency: "USD", country: "US" });
  const badRecord = JSON.parse(await bad.ORDERS.get("req:req-bad"));
  badRecord.paypalOrderId = "PP_BAD";
  await bad.ORDERS.put("req:req-bad", JSON.stringify(badRecord));
  await withFetch(
    paypalMock({ orderId: "PP_BAD", requestId: "req-bad", captureValue: "2.99" }),
    async (calls) => {
      const response = await worker.fetch(
        apiRequest("/api/paypal/capture-order", { requestId: "req-bad", orderId: "PP_BAD" }),
        bad,
      );
      assert.equal(response.status, 400);
      assert.equal(calls.filter((call) => call.url.startsWith("https://apps.garmin.com/")).length, 0);
    },
  );
  assert.equal(await bad.ORDERS.get("done:req-bad"), null);
});

test("PayPal webhook verifies its signature and unlocks", async () => {
  const env = newEnv();
  const id = "req-hook";
  await putRequest(env, id, { amount: 199, currency: "USD", country: "US" });
  const record = JSON.parse(await env.ORDERS.get(`req:${id}`));
  record.paypalOrderId = "PP_HOOK";
  await env.ORDERS.put(`req:${id}`, JSON.stringify(record));
  await env.ORDERS.put("paypal:PP_HOOK", id);

  const body = JSON.stringify({
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    resource: {
      id: "CAPTURE_1",
      custom_id: id,
      amount: { currency_code: "USD", value: "1.99" },
      supplementary_data: { related_ids: { order_id: "PP_HOOK" } },
    },
  });
  const request = new Request("https://unlock.test/api/paypal/webhook", {
    method: "POST",
    headers: {
      "paypal-transmission-id": "t-id",
      "paypal-transmission-time": "t-time",
      "paypal-cert-url": "https://example.test/cert",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "t-sig",
      "content-type": "application/json",
    },
    body,
  });

  await withFetch(paypalMock({ orderId: "PP_HOOK", requestId: id }), async (calls) => {
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 200);
    assert.equal(calls.filter((call) => call.url.startsWith("https://apps.garmin.com/")).length, 1);
  });
  assert.equal(await env.ORDERS.get(`done:${id}`), "1");
});

test("PayPal webhook rejects a bad signature", async () => {
  const env = newEnv();
  const body = JSON.stringify({ event_type: "PAYMENT.CAPTURE.COMPLETED", resource: {} });
  const request = new Request("https://unlock.test/api/paypal/webhook", {
    method: "POST",
    headers: {
      "paypal-transmission-id": "t-id",
      "paypal-transmission-time": "t-time",
      "paypal-cert-url": "https://example.test/cert",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "t-sig",
      "content-type": "application/json",
    },
    body,
  });
  await withFetch(paypalMock({ verification: "FAILURE" }), async () => {
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 400);
  });
});

test("international checkout can be gated off without creating an order", async () => {
  const env = newEnv();
  env.INTERNATIONAL_CHECKOUT = "off";

  const us = await worker.fetch(unlockRequest("US"), env);
  assert.equal(us.status, 200);
  const html = await us.text();
  assert.match(html, /International checkout is being set up/);
  assert.doesNotMatch(html, /\$1\.99/);
  assert.equal(await env.ORDERS.get("req:req-1"), null, "no request or order is stored for a gated country");

  const india = await worker.fetch(unlockRequest("IN", "req-in"), env);
  assert.equal(india.status, 200);
  assert.match(await india.text(), /₹199/);

  await putRequest(env, "req-us", { amount: 199, currency: "USD", country: "US" });
  const blocked = await worker.fetch(
    apiRequest("/api/create-order", { requestId: "req-us" }),
    env,
  );
  assert.equal(blocked.status, 503);
  assert.match((await blocked.json()).error, /not available/i);
});

test("an existing PayPal order keeps the price it was created with", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-9",
    JSON.stringify({
      requestId: "req-9",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-9",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      paypalOrderId: "PP_OLD",
      amount: 199,
      currency: "USD",
      country: "US",
      status: "pending",
    }),
  );

  await withFetch(paypalMock({ orderId: "PP_OLD", requestId: "req-9", orderStatus: "CREATED" }), async (calls) => {
    const response = await worker.fetch(unlockRequest("US", "req-9"), env);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /\$1\.99/);
    assert.equal(calls.length, 0, "opening the page must not call PayPal");

    const orderResponse = await worker.fetch(
      apiRequest("/api/paypal/create-order", { requestId: "req-9" }),
      env,
    );
    assert.equal(orderResponse.status, 200);
    const order = await orderResponse.json();
    assert.equal(order.order_id, "PP_OLD");
    assert.equal(order.amount, 199);
    assert.equal(order.currency, "USD");
    assert.equal(
      calls.filter((call) => call.url.endsWith("/v2/checkout/orders") && call.init?.method === "POST").length,
      0,
      "the existing PayPal order must be reused",
    );
  });
});

test("create-order validates the request id", async () => {
  const env = newEnv();
  const missing = await worker.fetch(apiRequest("/api/create-order", {}), env);
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /requestId/);

  const unknown = await worker.fetch(apiRequest("/api/create-order", { requestId: "nope" }), env);
  assert.equal(unknown.status, 404);
  assert.match((await unknown.json()).error, /Unknown/);
});

test("create-order maps Razorpay auth and server failures", async () => {
  const env = newEnv();
  await putRequest(env, "req-gateway");

  await withFetch(
    async () => new Response("nope", { status: 401 }),
    async () => {
      const response = await worker.fetch(
        apiRequest("/api/create-order", { requestId: "req-gateway" }),
        env,
      );
      assert.equal(response.status, 401);
      assert.match((await response.json()).error, /authentication/i);
    },
  );

  await withFetch(
    async () => new Response("slow down", { status: 429 }),
    async () => {
      const response = await worker.fetch(
        apiRequest("/api/create-order", { requestId: "req-gateway" }),
        env,
      );
      assert.equal(response.status, 429);
      assert.match((await response.json()).error, /wait/i);
    },
  );

  await withFetch(
    async () => new Response("nope", { status: 500 }),
    async () => {
      const response = await worker.fetch(
        apiRequest("/api/create-order", { requestId: "req-gateway" }),
        env,
      );
      assert.equal(response.status, 500);
    },
  );
});

test("verify-payment accepts a valid signature and rejects a bad one", async () => {
  const env = newEnv();
  await putRequest(env, "req-7");
  await env.ORDERS.put("order:order_7", "req-7");

  const signature = await hmacSha256Hex("razorpay_secret", "order_7|pay_7");
  await withFetch(
    async () => {
      throw new Error("a bad signature must not reach Razorpay or Garmin");
    },
    async (calls) => {
      const invalid = await worker.fetch(
        apiRequest("/api/verify-payment", {
          razorpay_order_id: "order_7",
          razorpay_payment_id: "pay_7",
          razorpay_signature: "deadbeef",
        }),
        env,
      );
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).success, false);
      assert.equal(calls.length, 0);
    },
  );

  // A valid signature is now followed by one read of the payment from Razorpay (see the row 3 tests below).
  await withFetch(razorpayPaymentMock({ id: "pay_7", order_id: "order_7" }), async () => {
    const valid = await worker.fetch(
      apiRequest("/api/verify-payment", {
        razorpay_order_id: "order_7",
        razorpay_payment_id: "pay_7",
        razorpay_signature: signature,
      }),
      env,
    );
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { success: true, status: "unlocked" });
  });
});

test("verify-payment requires all three fields", async () => {
  const response = await worker.fetch(
    apiRequest("/api/verify-payment", { razorpay_order_id: "order_7" }),
    newEnv(),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).success, false);
});

test("verify-payment rejects a valid signature for an unknown order", async () => {
  const env = newEnv();
  const signature = await hmacSha256Hex("razorpay_secret", "order_missing|pay_missing");
  const response = await worker.fetch(
    apiRequest("/api/verify-payment", {
      razorpay_order_id: "order_missing",
      razorpay_payment_id: "pay_missing",
      razorpay_signature: signature,
    }),
    env,
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).success, false);
});

test("webhook with a bad signature neither unlocks nor calls Garmin", async () => {
  const env = newEnv();
  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const response = await worker.fetch(webhookRequest(PAID, "deadbeef"), env);
      assert.equal(response.status, 400);
      assert.equal(calls.length, 0, "Garmin must not be called for an unsigned webhook");
    },
  );
});

test("webhook unlocks once, survives a duplicate, and signs the Garmin call", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-1",
    JSON.stringify({
      requestId: "req-1",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-1",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_1", "req-1");

  const signature = await hmacSha256Hex("webhook_secret", PAID);

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const first = await worker.fetch(webhookRequest(PAID, signature), env);
      assert.equal(first.status, 200);
      assert.equal(calls.length, 1);
      assert.match(calls[0].url, /^https:\/\/apps\.garmin\.com\/appUnlock/);
      assert.match(calls[0].init.headers.Authorization, /^OAuth /);
      assert.match(calls[0].init.headers.Authorization, /oauth_signature_method="HMAC-SHA1"/);

      // Razorpay redelivers, and users reload pages. Garmin must not be called a second time.
      const second = await worker.fetch(webhookRequest(PAID, signature), env);
      assert.equal(second.status, 200);
      assert.equal(calls.length, 1, "the second webhook must be a no-op");
    },
  );

  const record = JSON.parse(await env.ORDERS.get("req:req-1"));
  assert.equal(record.status, "unlocked");
  assert.equal(record.paymentId, "pay_1");
});

test("a Garmin failure returns 500 so Razorpay retries the webhook", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-2",
    JSON.stringify({
      requestId: "req-2",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-2",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_2", "req-2");

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: { entity: { id: "pay_2", order_id: "order_2", amount: 19900, currency: "INR" } },
    },
  });
  const signature = await hmacSha256Hex("webhook_secret", body);

  await withFetch(
    async () => new Response("nope", { status: 401 }),
    async () => {
      const response = await worker.fetch(webhookRequest(body, signature), env);
      assert.equal(response.status, 500);
      assert.equal(await env.ORDERS.get("done:req-2"), null, "must stay unlocked=false");
    },
  );
});

test("Garmin's 409 means already unlocking, which counts as success", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-3",
    JSON.stringify({
      requestId: "req-3",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-3",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_3", "req-3");
  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: { entity: { id: "pay_3", order_id: "order_3", amount: 19900, currency: "INR" } },
    },
  });
  const signature = await hmacSha256Hex("webhook_secret", body);

  await withFetch(
    async () => new Response("", { status: 409 }),
    async () => {
      const response = await worker.fetch(webhookRequest(body, signature), env);
      assert.equal(response.status, 200);
    },
  );
  assert.equal(await env.ORDERS.get("done:req-3"), "1");
});

test("a USD payment unlocks the app too", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-6",
    JSON.stringify({
      requestId: "req-6",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-6",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 199,
      currency: "USD",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_6", "req-6");

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: { entity: { id: "pay_6", order_id: "order_6", amount: 199, currency: "USD" } },
    },
  });
  const signature = await hmacSha256Hex("webhook_secret", body);

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const response = await worker.fetch(webhookRequest(body, signature), env);
      assert.equal(response.status, 200);
      assert.equal(calls.length, 1);
    },
  );
  assert.equal(await env.ORDERS.get("done:req-6"), "1");
});

test("webhook refuses a payment whose amount does not match the order", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-4",
    JSON.stringify({
      requestId: "req-4",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-4",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_4", "req-4");

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: { entity: { id: "pay_4", order_id: "order_4", amount: 100, currency: "INR" } },
    },
  });
  const signature = await hmacSha256Hex("webhook_secret", body);

  await withFetch(
    async () => {
      throw new Error("Garmin must not be called for a mismatched amount");
    },
    async (calls) => {
      const response = await worker.fetch(webhookRequest(body, signature), env);
      assert.equal(response.status, 200);
      assert.equal(calls.length, 0);
    },
  );
  assert.equal(await env.ORDERS.get("done:req-4"), null);
  assert.equal(JSON.parse(await env.ORDERS.get("req:req-4")).status, "pending");
});

test("webhook refuses a payment in a different currency", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-5",
    JSON.stringify({
      requestId: "req-5",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-5",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      status: "pending",
    }),
  );
  await env.ORDERS.put("order:order_5", "req-5");

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: { entity: { id: "pay_5", order_id: "order_5", amount: 19900, currency: "USD" } },
    },
  });
  const signature = await hmacSha256Hex("webhook_secret", body);

  await withFetch(
    async () => {
      throw new Error("Garmin must not be called for a currency mismatch");
    },
    async (calls) => {
      const response = await worker.fetch(webhookRequest(body, signature), env);
      assert.equal(response.status, 200);
      assert.equal(calls.length, 0);
    },
  );
  assert.equal(await env.ORDERS.get("done:req-5"), null);
});

// ---------------------------------------------------------------------------------------------------------------
// The unlock status: pending -> paid -> unlocked, or paid -> failed. One test per move and per refused move.
// These drive the Worker only through its HTTP routes and its cron entry, as a buyer, a provider and Cloudflare do.
// ---------------------------------------------------------------------------------------------------------------

const HOUR = 60 * 60 * 1000;
const garminCalls = (calls) => calls.filter((call) => call.url.startsWith("https://apps.garmin.com/"));
const stored = async (env, id) => JSON.parse(await env.ORDERS.get(`req:${id}`));
const get = (env, path, country) =>
  worker.fetch(new Request(`https://unlock.test${path}`, { headers: country ? { "cf-ipcountry": country } : {} }), env);

/** Razorpay's "read one payment" call, plus the Garmin callback. */
function razorpayPaymentMock({ id, order_id, status = "captured", amount = 19900, currency = "INR", garminStatus = 200 }) {
  return async (url) => {
    if (url === `https://api.razorpay.com/v1/payments/${id}`) {
      return jsonResponse({ id, order_id, status, amount, currency });
    }
    if (url.startsWith("https://apps.garmin.com/")) return new Response("", { status: garminStatus });
    throw new Error(`unexpected fetch: ${url}`);
  };
}

async function razorpayWebhook(env, event, { id = "req-1", orderId = "order_1", paymentId = "pay_1" } = {}) {
  const body = JSON.stringify({
    event,
    payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: 19900, currency: "INR" } } },
  });
  await env.ORDERS.put(`order:${orderId}`, id);
  return worker.fetch(webhookRequest(body, await hmacSha256Hex("webhook_secret", body)), env);
}

/** A request the way the code leaves it once a provider has confirmed the money and Garmin has not answered yet. */
async function putPaid(env, id, { paidAt = Date.now(), ...overrides } = {}) {
  await putRequest(env, id, { status: "paid", paymentId: "pay_1", source: "razorpay-webhook", paidAt, ...overrides });
  await env.ORDERS.put(`paid:${id}`, String(paidAt));
}

const runCron = (env) => worker.scheduled({ scheduledTime: Date.now(), cron: "*/5 * * * *" }, env, {});

/**
 * Runs a served page's own inline script against a minimal stand-in for the browser, so a test can press the
 * page's buttons and read what the buyer is told. `pageFetch` answers the page's calls back to this service.
 */
function runPage(html, { pageFetch, globals = {} } = {}) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  const elements = new Map();
  const getElementById = (id) => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, {
        textContent: "",
        disabled: false,
        classList: { toggle() {} },
        addEventListener: (type, fn) => (listeners[type] = fn),
        listeners,
      });
    }
    return elements.get(id);
  };
  const location = { href: "", reloads: 0, reload: () => (location.reloads += 1) };
  const timers = [];
  vm.runInNewContext(script, {
    document: { getElementById },
    window: { location },
    fetch: pageFetch,
    console: { error() {} },
    encodeURIComponent,
    setInterval: (fn) => timers.push(fn),
    clearInterval() {},
    setTimeout: (fn) => timers.push(fn),
    ...globals,
  });
  return { element: getElementById, location, timers };
}

/** The page's fetch, routed straight into the Worker. */
const intoWorker = (env, country) => (path, init = {}) =>
  worker.fetch(
    new Request(`https://unlock.test${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), ...(country ? { "cf-ipcountry": country } : {}) },
    }),
    env,
  );

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function putPayPalRequest(env, id, orderId) {
  await putRequest(env, id, { amount: 199, currency: "USD", country: "US", paypalOrderId: orderId });
  await env.ORDERS.put(`paypal:${orderId}`, id);
}

// ---- Row 1: PayPal took the money, Garmin was slow ---------------------------------------------------------------

test("row 1: PayPal captured but Garmin is down: the buyer is told the payment is saved, never to try again", async () => {
  const env = newEnv();
  await putPayPalRequest(env, "req-slow", "PP_1");

  const html = await (await get(env, unlockRequest("US", "req-slow").url.replace("https://unlock.test", ""), "US")).text();
  let buttons;
  const paypal = { Buttons: (config) => ((buttons = config), { render: async () => {} }) };
  const browser = runPage(html, { pageFetch: intoWorker(env, "US"), globals: { paypal } });

  await withFetch(paypalMock({ orderId: "PP_1", requestId: "req-slow", garminStatus: 503 }), async (calls) => {
    // The PayPal SDK calls onError when onApprove rejects.
    await buttons.onApprove({ orderID: "PP_1" }).catch((error) => buttons.onError(error));
    assert.equal(garminCalls(calls).length, 1);
  });

  assert.doesNotMatch(browser.element("status").textContent, /try again/i);
  assert.equal(browser.location.href, "/return?rid=req-slow");

  const record = await stored(env, "req-slow");
  assert.equal(record.status, "paid");
  assert.equal(record.paymentId, "CAPTURE_1");

  const statusHtml = await (await get(env, "/return?rid=req-slow")).text();
  assert.match(statusHtml, /Payment received/);
  assert.match(statusHtml, /no need to pay a second time/);

  // Coming back through Garmin's Unlock link must not offer a second payment.
  const reopened = await (await get(env, unlockRequest("US", "req-slow").url.replace("https://unlock.test", ""), "US")).text();
  assert.match(reopened, /Payment received/);
  assert.doesNotMatch(reopened, /paypal-button-container|try again/i);
});

test("row 1: a paid buyer gets no second order from either provider, and no second capture", async () => {
  const env = newEnv();
  await putPaid(env, "req-inr");
  await putPaid(env, "req-usd", { amount: 199, currency: "USD", paypalOrderId: "PP_1", source: "paypal" });

  await withFetch(
    async (url) => {
      throw new Error(`a paid request must not reach a payment provider: ${url}`);
    },
    async (calls) => {
      const razorpay = await worker.fetch(apiRequest("/api/create-order", payBody("req-inr"), "IN"), env);
      assert.equal(razorpay.status, 409);
      const paypal = await worker.fetch(apiRequest("/api/paypal/create-order", payBody("req-usd"), "US"), env);
      assert.equal(paypal.status, 409);
      const capture = await worker.fetch(
        apiRequest("/api/paypal/capture-order", { requestId: "req-usd", orderId: "PP_1" }),
        env,
      );
      assert.equal((await capture.json()).status, "paid");
      assert.equal(calls.length, 0);
    },
  );
});

test("row 1 (India): once Razorpay has called back, a failed confirmation never turns the Pay button back on", async () => {
  const env = newEnv();
  let checkout;
  class Razorpay {
    constructor(options) {
      checkout = options;
    }
    on() {}
    open() {}
  }
  const html = await (await get(env, unlockRequest("IN", "req-in").url.replace("https://unlock.test", ""), "IN")).text();
  const browser = runPage(html, { pageFetch: intoWorker(env, "IN"), globals: { Razorpay } });

  await withFetch(
    async (url) => {
      if (url === "https://api.razorpay.com/v1/orders") return jsonResponse({ id: "order_in" });
      throw new Error(`unexpected fetch: ${url}`);
    },
    async () => {
      await browser.element("pay").listeners.click();
      // A signature the server rejects stands in for any failed confirmation.
      checkout.handler({ razorpay_order_id: "order_in", razorpay_payment_id: "pay_x", razorpay_signature: "bad" });
      await settle();
    },
  );

  assert.equal(browser.element("pay").disabled, true, "Pay must stay off after Razorpay took a payment");
  assert.equal(browser.location.href, "/return?rid=req-in");
});

// ---- Row 2: "paid" is saved before Garmin is called, and something retries it ------------------------------------

test("row 2: pending -> paid is stored, with the payment id, before Garmin is called", async () => {
  const env = newEnv();
  await putRequest(env, "req-1");
  let seenByGarmin;

  await withFetch(
    async () => {
      seenByGarmin = await stored(env, "req-1");
      return new Response("", { status: 503 });
    },
    async () => {
      const response = await razorpayWebhook(env, "payment.captured");
      assert.equal(response.status, 500, "Razorpay should redeliver while Garmin is down");
    },
  );

  assert.equal(seenByGarmin.status, "paid");
  assert.equal(seenByGarmin.paymentId, "pay_1");
  const record = await stored(env, "req-1");
  assert.equal(record.status, "paid");
  assert.equal(typeof record.paidAt, "number");
  assert.equal(await env.ORDERS.get("done:req-1"), null);
});

test("row 2: Garmin timing out leaves the request paid, not lost", async () => {
  const env = newEnv();
  await putRequest(env, "req-1");
  await withFetch(
    async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    },
    async () => {
      await razorpayWebhook(env, "payment.captured");
    },
  );
  assert.equal((await stored(env, "req-1")).status, "paid");
});

test("row 2: the cron job moves paid -> unlocked, and a second run does nothing", async () => {
  const env = newEnv();
  await putPaid(env, "req-1");

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      await runCron(env);
      assert.equal(garminCalls(calls).length, 1);
      assert.match(calls[0].init.headers.Authorization, /^OAuth /);

      await runCron(env);
      assert.equal(garminCalls(calls).length, 1, "the second run must not call Garmin again");
    },
  );

  const record = await stored(env, "req-1");
  assert.equal(record.status, "unlocked");
  assert.equal(record.paymentId, "pay_1");
  assert.equal(await env.ORDERS.get("done:req-1"), "1");
  assert.match(await (await get(env, "/return?rid=req-1")).text(), /NavMap is unlocked/);
});

test("row 2: while Garmin keeps refusing, the cron job keeps the request paid and tries again next run", async () => {
  const env = newEnv();
  await putPaid(env, "req-1", { paidAt: Date.now() - 23 * HOUR });

  await withFetch(
    async () => new Response("", { status: 503 }),
    async (calls) => {
      await runCron(env);
      await runCron(env);
      assert.equal(garminCalls(calls).length, 2);
    },
  );
  assert.equal((await stored(env, "req-1")).status, "paid");
});

test("row 2: after a day of refusals the cron job moves paid -> failed, and the buyer is sent to support, not to pay", async () => {
  const env = newEnv();
  await putPaid(env, "req-1", { paidAt: Date.now() - 25 * HOUR });

  await withFetch(
    async () => new Response("", { status: 503 }),
    async (calls) => {
      await runCron(env);
      await runCron(env);
      assert.equal(garminCalls(calls).length, 1, "a failed request is not retried");
    },
  );

  const record = await stored(env, "req-1");
  assert.equal(record.status, "failed");
  assert.equal(record.paymentId, "pay_1", "support still needs the payment id");
  assert.equal(await env.ORDERS.get("failed:req-1"), "1");

  const statusHtml = await (await get(env, "/return?rid=req-1")).text();
  assert.match(statusHtml, /Paid, but not unlocked/);
  assert.match(statusHtml, /support@navmap\.download/);
  assert.match(statusHtml, /Reference: req-1/);

  const reopened = await (await get(env, unlockRequest("IN").url.replace("https://unlock.test", ""), "IN")).text();
  assert.match(reopened, /Paid, but not unlocked/);
  assert.doesNotMatch(reopened, /id="pay"/);
});

test("row 2: a cron run that died after writing 'unlocked' is finished by the next run without calling Garmin", async () => {
  const env = newEnv();
  await putRequest(env, "req-1", { status: "unlocked", paymentId: "pay_1", paidAt: Date.now() });
  await env.ORDERS.put("paid:req-1", String(Date.now()));

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      await runCron(env);
      assert.equal(calls.length, 0);
    },
  );
  assert.equal(await env.ORDERS.get("paid:req-1"), null);
  assert.equal((await stored(env, "req-1")).status, "unlocked");
});

test("refused: the cron job never unlocks or fails a request that is still pending", async () => {
  const env = newEnv();
  await putRequest(env, "req-old");
  await env.ORDERS.put("paid:req-old", String(Date.now() - 25 * HOUR));
  await putRequest(env, "req-new");
  await env.ORDERS.put("paid:req-new", String(Date.now()));

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      await runCron(env);
      assert.equal(calls.length, 0, "Garmin must not be called without a recorded payment");
    },
  );
  assert.equal((await stored(env, "req-old")).status, "pending");
  assert.equal(await env.ORDERS.get("paid:req-old"), null, "a stale index is cleared");
  assert.notEqual(await env.ORDERS.get("paid:req-new"), null, "an index whose record is still being written is kept");
});

test("refused: a payment confirmation for a failed request changes nothing and does not call Garmin", async () => {
  const env = newEnv();
  await putRequest(env, "req-1", { status: "failed", paymentId: "pay_1", paidAt: Date.now() - 30 * HOUR });

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const response = await razorpayWebhook(env, "payment.captured");
      assert.equal(response.status, 200, "acknowledged, so Razorpay stops redelivering");
      assert.equal(calls.length, 0);
    },
  );
  assert.equal((await stored(env, "req-1")).status, "failed");
});

test("a redelivered payment webhook for a paid request retries Garmin and keeps the first payment's details", async () => {
  const env = newEnv();
  const paidAt = Date.now() - HOUR;
  await putPaid(env, "req-1", { paidAt });

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const response = await razorpayWebhook(env, "payment.captured");
      assert.equal(response.status, 200);
      assert.equal(garminCalls(calls).length, 1);
    },
  );
  const record = await stored(env, "req-1");
  assert.equal(record.status, "unlocked");
  assert.equal(record.paidAt, paidAt);
});

// ---- Row 3: an India payment must not hang on the webhook --------------------------------------------------------

test("row 3: a captured India payment unlocks from the checkout callback, with no webhook", async () => {
  const env = newEnv();
  await putRequest(env, "req-in");
  await env.ORDERS.put("order:order_in", "req-in");
  const body = {
    razorpay_order_id: "order_in",
    razorpay_payment_id: "pay_in",
    razorpay_signature: await hmacSha256Hex("razorpay_secret", "order_in|pay_in"),
  };

  await withFetch(razorpayPaymentMock({ id: "pay_in", order_id: "order_in" }), async (calls) => {
    const response = await worker.fetch(apiRequest("/api/verify-payment", body), env);
    assert.deepEqual(await response.json(), { success: true, status: "unlocked" });
    assert.equal(garminCalls(calls).length, 1);
  });
  const record = await stored(env, "req-in");
  assert.equal(record.status, "unlocked");
  assert.equal(record.paymentId, "pay_in");
});

test("row 3: a signed India payment that is not captured, or is for another amount, stays pending", async () => {
  for (const payment of [{ status: "authorized" }, { amount: 100 }, { currency: "USD" }, { order_id: "order_other" }]) {
    const env = newEnv();
    await putRequest(env, "req-in");
    await env.ORDERS.put("order:order_in", "req-in");
    const body = {
      razorpay_order_id: "order_in",
      razorpay_payment_id: "pay_in",
      razorpay_signature: await hmacSha256Hex("razorpay_secret", "order_in|pay_in"),
    };

    await withFetch(razorpayPaymentMock({ id: "pay_in", order_id: "order_in", ...payment }), async (calls) => {
      const response = await worker.fetch(apiRequest("/api/verify-payment", body), env);
      assert.equal((await response.json()).status, "pending", JSON.stringify(payment));
      assert.equal(garminCalls(calls).length, 0, JSON.stringify(payment));
    });
    assert.equal((await stored(env, "req-in")).status, "pending");
  }
});

test("row 3: the waiting page checks the stored status by itself and reloads when it changes", async () => {
  const env = newEnv();
  await putRequest(env, "req-1");

  const waiting = await get(env, "/return?rid=req-1");
  const html = await waiting.text();
  assert.match(html, /No payment confirmed yet/);
  const browser = runPage(html, { pageFetch: intoWorker(env) });
  assert.equal(browser.timers.length, 1, "the waiting page must schedule its own check");

  await browser.timers[0]();
  assert.equal(browser.location.reloads, 0, "nothing changed, so nothing reloads");

  await withFetch(
    async () => new Response("", { status: 503 }),
    async () => {
      await razorpayWebhook(env, "payment.captured");
    },
  );
  assert.deepEqual(await (await get(env, "/api/status?rid=req-1")).json(), { status: "paid" });
  await browser.timers[0]();
  assert.equal(browser.location.reloads, 1, "pending -> paid must reload the page");

  const paidPage = runPage(await (await get(env, "/return?rid=req-1")).text(), { pageFetch: intoWorker(env) });
  assert.equal(paidPage.timers.length, 1, "the page keeps checking while paid");
  await withFetch(
    async () => new Response("", { status: 200 }),
    async () => {
      await runCron(env);
    },
  );
  await paidPage.timers[0]();
  assert.equal(paidPage.location.reloads, 1, "paid -> unlocked must reload the page");

  const unlockedHtml = await (await get(env, "/return?rid=req-1")).text();
  assert.doesNotMatch(unlockedHtml, /<script>/, "an unlocked page has nothing left to wait for");
});

// ---- Row 4: only "payment captured" from Razorpay unlocks --------------------------------------------------------

test("row 4: a signed Razorpay webhook that is not payment.captured neither marks paid nor calls Garmin", async () => {
  for (const event of ["refund.processed", "refund.created", "payment.authorized", "payment.dispute.created", "order.paid"]) {
    const env = newEnv();
    await putRequest(env, "req-1");
    await withFetch(
      async () => new Response("", { status: 200 }),
      async (calls) => {
        const response = await razorpayWebhook(env, event);
        assert.equal(response.status, 200, event);
        assert.equal(calls.length, 0, `${event} must not call Garmin`);
      },
    );
    assert.equal((await stored(env, "req-1")).status, "pending", event);
    assert.equal(await env.ORDERS.get("done:req-1"), null, event);
  }
});

// ---- Row 5: a PayPal capture still under review is not a payment -------------------------------------------------

test("row 5: a PayPal capture that is PENDING does not unlock; the later COMPLETED webhook does", async () => {
  const env = newEnv();
  await putPayPalRequest(env, "req-review", "PP_1");
  const mock = paypalMock({ orderId: "PP_1", requestId: "req-review", captureStatus: "PENDING", orderStatus: "COMPLETED" });

  await withFetch(mock, async (calls) => {
    const response = await worker.fetch(
      apiRequest("/api/paypal/capture-order", { requestId: "req-review", orderId: "PP_1" }),
      env,
    );
    assert.equal((await response.json()).success, false);
    assert.equal(garminCalls(calls).length, 0, "money under review must not unlock");
    assert.equal((await stored(env, "req-review")).status, "pending");

    // Pressing the PayPal button again must not start a second payment while the first is under review.
    const again = await worker.fetch(apiRequest("/api/paypal/create-order", payBody("req-review"), "US"), env);
    assert.equal(again.status, 409);
    assert.equal(calls.filter((call) => call.url.endsWith("/v2/checkout/orders")).length, 0);

    const webhook = new Request("https://unlock.test/api/paypal/webhook", {
      method: "POST",
      headers: {
        "paypal-transmission-id": "t-id",
        "paypal-transmission-time": "t-time",
        "paypal-cert-url": "https://example.test/cert",
        "paypal-auth-algo": "SHA256withRSA",
        "paypal-transmission-sig": "t-sig",
      },
      body: JSON.stringify({
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: { id: "CAPTURE_1", status: "COMPLETED", custom_id: "req-review", amount: { currency_code: "USD", value: "1.99" } },
      }),
    });
    assert.equal((await worker.fetch(webhook, env)).status, 200);
    assert.equal(garminCalls(calls).length, 1);
  });
  assert.equal((await stored(env, "req-review")).status, "unlocked");
});

// ---- Row 6: the thank-you page says only what is stored ----------------------------------------------------------

test("row 6: the return page never claims a payment for a missing id, an unknown id, or an unpaid request", async () => {
  const env = newEnv();
  await putRequest(env, "req-unpaid");

  for (const path of ["/return", "/return?rid=", "/return?rid=made-up"]) {
    const response = await get(env, path);
    assert.equal(response.status, 404, path);
    const html = await response.text();
    assert.match(html, /does not match an unlock we know about/, path);
    assert.doesNotMatch(html, /Payment received|verified the payment|is unlocked/, path);
  }

  const unpaid = await (await get(env, "/return?rid=req-unpaid")).text();
  assert.match(unpaid, /No payment confirmed yet/);
  assert.doesNotMatch(unpaid, /Payment received|verified the payment|is unlocked/);

  assert.equal((await get(env, "/api/status?rid=made-up")).status, 404);
});

// ---- Row 7: the country changing between two visits --------------------------------------------------------------

test("row 7: a request priced in one currency keeps its own checkout when the buyer's country changes", async () => {
  const env = newEnv();
  await putRequest(env, "req-inr", { country: "IN" });
  await putRequest(env, "req-usd", { amount: 199, currency: "USD", country: "US" });
  const path = (id) => unlockRequest(null, id).url.replace("https://unlock.test", "");

  const rupeesFromAbroad = await (await get(env, path("req-inr"), "US")).text();
  assert.match(rupeesFromAbroad, /₹199/);
  assert.match(rupeesFromAbroad, /"\/api\/create-order"/);
  assert.doesNotMatch(rupeesFromAbroad, /paypal-button-container/);

  const dollarsFromIndia = await (await get(env, path("req-usd"), "IN")).text();
  assert.match(dollarsFromIndia, /\$1\.99/);
  assert.match(dollarsFromIndia, /paypal-button-container/);

  // And the button on that page works: the order is created in the stored currency.
  await withFetch(
    async () => jsonResponse({ id: "order_abroad" }),
    async (calls) => {
      const response = await worker.fetch(apiRequest("/api/create-order", payBody("req-inr"), "US"), env);
      assert.equal(response.status, 200);
      assert.equal(JSON.parse(calls[0].init.body).currency, "INR");
    },
  );
});

// ---- Row 8: a page visit costs no storage writes ----------------------------------------------------------------

test("row 8: opening /unlock or /return any number of times writes nothing; the first Pay press stores the request", async () => {
  const env = newEnv();
  for (let visit = 0; visit < 20; visit++) {
    assert.equal((await worker.fetch(unlockRequest("IN", `req-${visit}`), env)).status, 200);
    assert.equal((await worker.fetch(unlockRequest("US", `req-us-${visit}`), env)).status, 200);
    await get(env, `/return?rid=req-${visit}`);
    await get(env, `/api/status?rid=req-${visit}`);
  }
  assert.equal(env.ORDERS.writes(), 0);

  await withFetch(
    async () => jsonResponse({ id: "order_first" }),
    async () => {
      const response = await worker.fetch(apiRequest("/api/create-order", payBody("req-0"), "IN"), env);
      assert.equal(response.status, 200);
    },
  );
  const record = await stored(env, "req-0");
  assert.equal(record.status, "pending");
  assert.equal(record.amount, 19900);
  assert.equal(record.currency, "INR");
  assert.equal(record.callbackUrl, payBody("req-0").callbackUrl);
});

test("row 8: the first Pay press is refused, and stores nothing, for a non-Garmin callback or a changed currency", async () => {
  const env = newEnv();
  await withFetch(
    async (url) => {
      throw new Error(`a refused request must not reach a provider: ${url}`);
    },
    async () => {
      const forged = { ...payBody("req-x"), callbackUrl: "https://evil.example/appUnlock" };
      assert.equal((await worker.fetch(apiRequest("/api/create-order", forged, "IN"), env)).status, 404);
      assert.equal((await worker.fetch(apiRequest("/api/paypal/create-order", forged, "US"), env)).status, 404);

      // The rupee page was shown, but the Pay press arrives from a country that is charged in dollars.
      assert.equal((await worker.fetch(apiRequest("/api/create-order", payBody("req-x"), "US"), env)).status, 409);
      assert.equal((await worker.fetch(apiRequest("/api/paypal/create-order", payBody("req-x"), "IN"), env)).status, 409);
    },
  );
  assert.equal(env.ORDERS.writes(), 0);
});

// ---- Row 9: one stored log line per change of status ------------------------------------------------------------

test("row 9: each change of status logs one structured line carrying ids only", async () => {
  const env = newEnv();
  await putRequest(env, "req-1");
  const lines = [];
  const original = { log: console.log, error: console.error };
  console.log = console.error = (line) => lines.push(line);
  try {
    await withFetch(
      async () => new Response("", { status: 200 }),
      async () => {
        await razorpayWebhook(env, "payment.captured");
      },
    );
    await putPaid(env, "req-2", { paidAt: Date.now() - 25 * HOUR });
    await withFetch(
      async () => new Response("", { status: 503 }),
      async () => {
        await runCron(env);
      },
    );
  } finally {
    Object.assign(console, original);
  }

  const moves = lines.filter((line) => line?.event === "unlock_state");
  assert.deepEqual(
    moves.map((line) => [line.requestId, line.from, line.to, line.cause]),
    [
      ["req-1", "pending", "paid", "payment_confirmed"],
      ["req-1", "paid", "unlocked", "garmin_confirmed"],
      ["req-2", "paid", "failed", "gave_up"],
    ],
  );
  assert.equal(moves[0].paymentId, "pay_1");
  for (const line of moves) {
    assert.deepEqual(
      Object.keys(line).filter((key) => !["event", "requestId", "from", "to", "cause", "source", "paymentId", "garminStatus"].includes(key)),
      [],
    );
  }
});

test("row 9: the deployment keeps stored logs on and schedules the retry job", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^\[observability\]\nenabled = true$/m);
  assert.match(toml, /^\[triggers\]\ncrons = \["[^"]+"\]$/m);
  assert.equal(typeof worker.scheduled, "function");
});

// ---- Records written before `paid` and `failed` existed ---------------------------------------------------------

test("a record written by the old code as unlocked still reads as unlocked everywhere", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-old",
    JSON.stringify({
      requestId: "req-old",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-old",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      country: "IN",
      status: "unlocked",
      createdAt: 1,
      orderId: "order_old",
      orderCreatedAt: 2,
      paymentId: "pay_old",
      source: "razorpay-webhook",
      unlockedAt: 3,
    }),
  );
  await env.ORDERS.put("done:req-old", "1");

  assert.match(await (await worker.fetch(unlockRequest("IN", "req-old"), env)).text(), /NavMap is unlocked/);
  assert.match(await (await get(env, "/return?rid=req-old")).text(), /NavMap is unlocked/);
  assert.equal((await worker.fetch(apiRequest("/api/create-order", payBody("req-old"), "IN"), env)).status, 409);

  await withFetch(
    async () => new Response("", { status: 200 }),
    async (calls) => {
      const response = await razorpayWebhook(env, "payment.captured", { id: "req-old", orderId: "order_old" });
      assert.equal(response.status, 200);
      await runCron(env);
      assert.equal(calls.length, 0, "an unlocked request is never sent to Garmin again");
    },
  );
});

test("a pending record written by the old page (request id only in the Pay press) can still be paid and unlocked", async () => {
  const env = newEnv();
  await env.ORDERS.put(
    "req:req-old",
    JSON.stringify({
      requestId: "req-old",
      callbackUrl: "https://apps.garmin.com/appUnlock?appUnlockRequestId=req-old",
      appPageUrl: "https://apps.garmin.com/apps/abc",
      amount: 19900,
      currency: "INR",
      country: "IN",
      status: "pending",
      createdAt: 1,
    }),
  );

  await withFetch(
    async (url) =>
      url.startsWith("https://apps.garmin.com/") ? new Response("", { status: 200 }) : jsonResponse({ id: "order_old" }),
    async () => {
      const order = await worker.fetch(apiRequest("/api/create-order", { requestId: "req-old" }), env);
      assert.equal(order.status, 200);
      const response = await razorpayWebhook(env, "payment.captured", { id: "req-old", orderId: "order_old" });
      assert.equal(response.status, 200);
    },
  );
  assert.equal((await stored(env, "req-old")).status, "unlocked");
});
