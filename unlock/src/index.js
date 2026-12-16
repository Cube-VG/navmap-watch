// NavMap's unlock endpoint for Garmin's app trials.
//
// Flow (see docs/MONETIZATION.md):
//   Garmin redirects a buyer here with appUnlockRequestId, callbackUrl and appPageUrl.
//   India pays with Razorpay; the rest of the world pays with PayPal. When the money is definitely ours we call
//   Garmin's callbackUrl back with a one-legged OAuth1 signature. Garmin then marks NavMap unlocked for that account.
//
// Three rules this file exists to enforce:
//   1. Unlock only after a verified provider signature/capture, never on the browser landing back here.
//   2. Never unlock the same request twice. Retries and webhook redelivery are normal, and Garmin answers 409.
//   3. Write `paid` down before calling Garmin, so a slow Garmin never loses a payment: the cron job retries it.
//
// Every request has one status (see state.js): pending -> paid -> unlocked, or paid -> failed when we give up.

import { sign } from "./oauth1.js";
import { createOrder, fetchPayment, verifyPaymentSignature, verifyWebhook } from "./razorpay.js";
import {
  captureFromOrder,
  capturePayPalOrder,
  createPayPalOrder,
  getPayPalOrder,
  verifyPayPalWebhook,
} from "./paypal.js";
import { errorPage, internationalPage, paymentPage, paypalPage, statusPage } from "./page.js";
import { nextStatus, parseRecord } from "./state.js";

const KV_TTL = 60 * 60 * 24 * 90; // 90 days: long enough to answer "where is my unlock" questions
// How long the cron job keeps asking Garmin before a paid request is handed to a person.
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;
// Per cron run. Each retry is one Garmin call plus a few KV operations, and a free Worker gets 50 subrequests.
const RETRY_BATCH = 8;
// A `paid:` index key is written just before its record. Leave a young one alone so the cron job cannot delete it
// in the gap between those two writes.
const INDEX_GRACE_MS = 10 * 60 * 1000;
// A Razorpay webhook for an order we cannot see yet is retried this long after the payment: KV needs up to 60 s to
// reach every location. Older unknown orders are not ours (or expired) and are acknowledged.
const UNKNOWN_ORDER_RETRY_S = 60 * 60;

/**
 * Cloudflare fills in request.cf.country. The header is a fallback for `wrangler dev` and tests; behind Cloudflare
 * the header is set by the edge too, so a browser cannot choose its own price.
 */
export function countryFrom(request, env = {}) {
  // Local-only override so a developer in India can exercise the USD path without a VPN. Production never sets
  // ALLOW_COUNTRY_OVERRIDE.
  const override =
    env.ALLOW_COUNTRY_OVERRIDE === "1"
      ? new URL(request.url).searchParams.get("country")
      : null;
  const cfCountry = override || request.cf?.country;
  const headerCountry = request.headers.get("cf-ipcountry");
  return String(cfCountry || headerCountry || "").toUpperCase();
}

/**
 * India pays in rupees so UPI works. Everyone outside India pays US$1.99 in dollars. One price per currency keeps
 * Indian cards out of dollar conversion and gives US buyers the price they were shown.
 */
export function priceForCountry(country, env = {}) {
  const normalized = String(country || "").toUpperCase();
  if (normalized === "IN") {
    return { amount: Number(env.PRICE_INR ?? 19900), currency: "INR" };
  }
  return { amount: Number(env.PRICE_USD ?? 199), currency: "USD" };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/health") return json({ ok: true });
      if (url.pathname === "/unlock" && request.method === "GET") return await handleUnlock(request, url, env);
      if (url.pathname === "/api/create-order" && request.method === "POST") {
        return await handleCreateOrder(request, env);
      }
      if (url.pathname === "/api/verify-payment" && request.method === "POST") {
        return await handleVerifyPayment(request, env);
      }
      if (url.pathname === "/api/paypal/create-order" && request.method === "POST") {
        return await handlePayPalCreateOrder(request, env);
      }
      if (url.pathname === "/api/paypal/capture-order" && request.method === "POST") {
        return await handlePayPalCaptureOrder(request, env);
      }
      if (url.pathname === "/api/paypal/webhook" && request.method === "POST") {
        return await handlePayPalWebhook(request, env);
      }
      if (url.pathname === "/razorpay/webhook" && request.method === "POST") return await handleWebhook(request, env);
      if (url.pathname === "/return" && request.method === "GET") return await handleReturn(url, env);
      if (url.pathname === "/api/status" && request.method === "GET") return await handleStatus(url, env);
      return new Response("Not found", { status: 404 });
    } catch (error) {
      console.error("unlock service failed:", error?.stack ?? error);
      if (url.pathname.startsWith("/api/")) return json({ error: "The server could not complete that." }, 500);
      return page(errorPage("We couldn't complete that.", "Nothing has been charged."), 500);
    }
  },

  /** Cron: retry every request that is paid but not yet unlocked. */
  async scheduled(_controller, env) {
    await retryPaid(env);
  },
};

/** Only ever call back to Garmin. Without this, /unlock is an open request forwarder. */
export function isGarminUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    return url.hostname === "garmin.com" || url.hostname.endsWith(".garmin.com");
  } catch {
    return false;
  }
}

async function handleUnlock(request, url, env) {
  const requestId = url.searchParams.get("appUnlockRequestId");
  const callbackUrl = url.searchParams.get("callbackUrl");
  const appPageUrl = url.searchParams.get("appPageUrl");

  if (!requestId || !callbackUrl || !appPageUrl) {
    return page(
      errorPage(
        "This link is missing something Garmin normally sends.",
        "Open the Connect IQ Store on your phone, find NavMap, and use the Unlock button there.",
      ),
      400,
    );
  }
  if (!isGarminUrl(callbackUrl) || !isGarminUrl(appPageUrl)) {
    return page(errorPage("This link didn't come from the Connect IQ Store."), 400);
  }
  // A GET stores nothing: the record is written when the buyer presses Pay, so loading this page any number of
  // times costs no KV writes.
  const existing = await loadRecord(env, requestId);
  if (existing && existing.status !== "pending") {
    return page(statusPage({ status: existing.status, appPageUrl: existing.appPageUrl, requestId }));
  }

  // The first Pay press fixes the currency. After that the stored currency picks the checkout, not today's country:
  // a rupee order shown with a PayPal button could never be paid.
  const price = hasPrice(existing) ? existing : priceForCountry(countryFrom(request, env), env);
  if (!Number.isInteger(price.amount) || price.amount <= 0) {
    return page(errorPage("The price isn't configured correctly."), 500);
  }
  const india = price.currency === "INR";

  // Razorpay cannot take international cards on this account. Keep USD behind the international gate until PayPal
  // is actually configured.
  if (!india && env.INTERNATIONAL_CHECKOUT !== "on") {
    return page(internationalPage({ appPageUrl }));
  }
  if (india && (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET)) {
    return page(
      errorPage("Payments aren't switched on yet.", "Razorpay keys are missing from this deployment."),
      503,
    );
  }
  if (!india && (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET)) {
    return page(
      errorPage("International payments aren't switched on yet.", "PayPal keys are missing from this deployment."),
      503,
    );
  }

  const shown = { amount: price.amount, currency: price.currency, requestId, callbackUrl, appPageUrl };
  return page(india ? paymentPage(shown) : paypalPage({ ...shown, clientId: env.PAYPAL_CLIENT_ID }));
}

async function loadRecord(env, requestId) {
  const raw = await env.ORDERS.get(`req:${requestId}`);
  return raw ? parseRecord(raw) : null;
}

function saveRecord(env, record) {
  return env.ORDERS.put(`req:${record.requestId}`, JSON.stringify(record), { expirationTtl: KV_TTL });
}

const hasPrice = (record) => Boolean(record?.amount && record?.currency);

/**
 * The record a create-order call works on: the stored one, or a new one built from what the payment page sends on
 * the first Pay press. A new record is not saved here; it is saved together with its order id, so a failed provider
 * call writes nothing. `currency` is the one this checkout can take.
 */
async function recordForOrder(request, env, body, requestId, currency) {
  const price = priceForCountry(countryFrom(request, env), env);
  const existing = await loadRecord(env, requestId);
  if (existing) {
    if (!hasPrice(existing)) Object.assign(existing, price);
    return { record: existing };
  }

  const { callbackUrl, appPageUrl } = body;
  if (!isGarminUrl(callbackUrl) || !isGarminUrl(appPageUrl)) {
    return { refusal: json({ error: "Unknown unlock request." }, 404) };
  }
  if (price.currency !== currency) {
    return { refusal: json({ error: "Your location changed. Reload this page and try again." }, 409) };
  }
  return {
    record: {
      requestId,
      callbackUrl,
      appPageUrl,
      amount: price.amount,
      currency: price.currency,
      country: countryFrom(request, env),
      status: "pending",
      createdAt: Date.now(),
    },
  };
}

/** A buyer who has paid must never get a second order. */
function alreadyPaidRefusal(record) {
  if (record.status === "pending") return null;
  const error =
    record.status === "unlocked" ? "This unlock is already complete." : "This unlock is already paid for.";
  return json({ error, status: record.status }, 409);
}

/** Creates the Razorpay order once per unlock request, then reuses it. */
async function ensureOrder(record, env) {
  if (!Number.isInteger(record.amount) || record.amount < 100) {
    throw new Error("order amount is invalid");
  }
  if (!record.currency) throw new Error("order currency is missing");
  if (record.orderId) return record;

  const order = await createOrder({
    keyId: env.RAZORPAY_KEY_ID,
    keySecret: env.RAZORPAY_KEY_SECRET,
    amount: record.amount,
    currency: record.currency,
    receipt: record.requestId.slice(0, 40),
    notes: {
      appUnlockRequestId: record.requestId,
      ...(record.country ? { country: record.country } : {}),
    },
  });
  if (!order?.id) throw new Error("Razorpay returned no order id");

  record.orderId = order.id;
  record.orderCreatedAt = Date.now();
  await saveRecord(env, record);
  await env.ORDERS.put(`order:${order.id}`, record.requestId, { expirationTtl: KV_TTL });
  return record;
}

async function handleCreateOrder(request, env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Payments aren't switched on yet." }, 503);
  }

  const body = await readJson(request);
  const requestId = body?.requestId ?? body?.appUnlockRequestId;
  if (typeof requestId !== "string" || !requestId) {
    return json({ error: "Missing requestId." }, 400);
  }

  const { record, refusal } = await recordForOrder(request, env, body, requestId, "INR");
  if (refusal) return refusal;
  const paid = alreadyPaidRefusal(record);
  if (paid) return paid;
  if (record.currency === "USD") {
    if (env.INTERNATIONAL_CHECKOUT !== "on") {
      return json({ error: "International checkout is not available yet." }, 503);
    }
    return json({ error: "Use the PayPal checkout for USD payments." }, 400);
  }

  try {
    await ensureOrder(record, env);
  } catch (error) {
    console.error("create order failed", requestId, error?.stack ?? error);
    if (error?.status === 401) return json({ error: "Payment gateway authentication failed." }, 401);
    if (error?.status === 429) {
      return json({ error: "Too many payment attempts. Wait a moment and try again." }, 429);
    }
    if (error?.status) return json({ error: "The payment gateway refused the order." }, 500);
    return json({ error: "Could not create the payment order." }, 500);
  }

  return json({
    order_id: record.orderId,
    amount: record.amount,
    currency: record.currency,
    key_id: env.RAZORPAY_KEY_ID,
  });
}

async function handleVerifyPayment(request, env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ success: false, error: "Payments aren't switched on yet." }, 503);
  }

  const body = await readJson(request);
  const orderId = body?.razorpay_order_id;
  const paymentId = body?.razorpay_payment_id;
  const signature = body?.razorpay_signature;

  if (typeof orderId !== "string" || typeof paymentId !== "string" || typeof signature !== "string") {
    return json({ success: false, error: "Missing payment fields." }, 400);
  }

  const valid = await verifyPaymentSignature({
    orderId,
    paymentId,
    signature,
    secret: env.RAZORPAY_KEY_SECRET,
  });
  if (!valid) {
    return json({ success: false, error: "Payment signature did not match." }, 400);
  }

  const requestId = await env.ORDERS.get(`order:${orderId}`);
  if (!requestId) return json({ success: false, error: "Unknown order." }, 404);
  const record = await loadRecord(env, requestId);
  if (!record) return json({ success: false, error: "Unknown order." }, 404);
  if (record.status !== "pending") return json({ success: true, status: record.status });

  // The signature proves Razorpay issued this payment id for our order, not that the money was captured. Ask
  // Razorpay, so the unlock does not hang on a webhook that may be late or never configured. A payment that is
  // not captured yet stays pending; the page asks again and the webhook still covers a closed tab.
  let payment;
  try {
    payment = await fetchPayment({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      paymentId,
    });
  } catch (error) {
    console.warn("could not read the Razorpay payment", requestId, error?.status ?? error?.message ?? error);
    return json({ success: true, status: "pending" });
  }
  if (payment?.status !== "captured") return json({ success: true, status: "pending" });
  if (
    payment.order_id !== orderId ||
    Number(payment.amount) !== record.amount ||
    String(payment.currency).toUpperCase() !== record.currency
  ) {
    console.error("Razorpay payment does not match the order", requestId, payment.amount, payment.currency);
    return json({ success: true, status: "pending" });
  }

  const result = await recordPayment(record, env, { paymentId, source: "razorpay-checkout" });
  return json({ success: true, status: result.status });
}

async function handlePayPalCreateOrder(request, env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    return json({ error: "PayPal isn't configured yet." }, 503);
  }
  if (env.INTERNATIONAL_CHECKOUT !== "on") {
    return json({ error: "International checkout is not available yet." }, 503);
  }

  const body = await readJson(request);
  const requestId = body?.requestId ?? body?.appUnlockRequestId;
  if (typeof requestId !== "string" || !requestId) {
    return json({ error: "Missing requestId." }, 400);
  }

  const { record, refusal } = await recordForOrder(request, env, body, requestId, "USD");
  if (refusal) return refusal;
  const paid = alreadyPaidRefusal(record);
  if (paid) return paid;
  if (record.currency !== "USD") {
    return json({ error: "PayPal is only used for USD payments." }, 400);
  }

  // Reuse an order that is still open; PayPal orders expire, so fall back to a new one.
  if (record.paypalOrderId) {
    try {
      const existing = await getPayPalOrder(env, record.paypalOrderId);
      if (["CREATED", "APPROVED", "PAYER_ACTION_REQUIRED"].includes(existing?.status)) {
        return json({ order_id: existing.id, amount: record.amount, currency: record.currency });
      }
      if (existing?.status === "COMPLETED") {
        return json({ error: "This payment is already complete." }, 409);
      }
    } catch (error) {
      console.warn("could not reuse PayPal order", requestId, error?.status ?? error);
    }
  }

  try {
    const order = await createPayPalOrder({ env, amount: record.amount, requestId });
    if (!order?.id) throw new Error("PayPal returned no order id");
    record.paypalOrderId = order.id;
    record.paypalCreatedAt = Date.now();
    await saveRecord(env, record);
    await env.ORDERS.put(`paypal:${order.id}`, requestId, { expirationTtl: KV_TTL });
    return json({ order_id: order.id, amount: record.amount, currency: record.currency });
  } catch (error) {
    console.error("create PayPal order failed", requestId, error?.stack ?? error);
    if (error?.status === 401 || error?.status === 403) {
      return json({ error: "PayPal authentication failed." }, 502);
    }
    if (error?.status === 429) {
      return json({ error: "Too many payment attempts. Wait a moment and try again." }, 429);
    }
    return json({ error: "Could not create the PayPal order." }, 502);
  }
}

async function handlePayPalCaptureOrder(request, env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    return json({ success: false, error: "PayPal isn't configured yet." }, 503);
  }
  if (env.INTERNATIONAL_CHECKOUT !== "on") {
    return json({ success: false, error: "International checkout is not available yet." }, 503);
  }

  const body = await readJson(request);
  const requestId = body?.requestId;
  const orderId = body?.orderId;
  if (typeof requestId !== "string" || typeof orderId !== "string" || !requestId || !orderId) {
    return json({ success: false, error: "Missing requestId or orderId." }, 400);
  }

  const record = await loadRecord(env, requestId);
  if (!record) return json({ success: false, error: "Unknown unlock request." }, 404);
  if (record.status === "unlocked" || (await env.ORDERS.get(`done:${requestId}`))) {
    return json({ success: true, already: true, status: "unlocked" });
  }
  // Paid or failed: the money is already recorded. Never capture a second time.
  if (record.status !== "pending") return json({ success: true, already: true, status: record.status });
  if (record.paypalOrderId !== orderId) {
    return json({ success: false, error: "That PayPal order does not match this unlock." }, 409);
  }

  let order;
  try {
    order = await capturePayPalOrder(env, orderId);
  } catch (error) {
    // A retry after the browser lost the capture response gets 422 from PayPal. Read the order instead.
    if (error?.status === 422) {
      try {
        order = await getPayPalOrder(env, orderId);
      } catch (lookupError) {
        console.error("PayPal capture already done but order lookup failed", requestId, lookupError?.stack ?? lookupError);
        return json({ success: false, error: "PayPal could not confirm the payment." }, 502);
      }
    } else {
      console.error("capture PayPal order failed", requestId, error?.stack ?? error);
      if (error?.status === 401 || error?.status === 403) {
        return json({ success: false, error: "PayPal authentication failed." }, 502);
      }
      if (error?.status === 429) {
        return json({ success: false, error: "Too many payment attempts. Wait a moment and try again." }, 429);
      }
      return json({ success: false, error: "PayPal could not capture the payment." }, 502);
    }
  }

  const unit = order?.purchase_units?.[0];
  const capture = captureFromOrder(order);
  if (order?.status !== "COMPLETED" || !capture) {
    return json({ success: false, error: "PayPal did not complete the payment." }, 400);
  }
  // An order can be COMPLETED while its capture is PENDING (PayPal is still reviewing the payment). That money is
  // not ours yet; the PAYMENT.CAPTURE.COMPLETED webhook unlocks it if PayPal lets it through.
  if (capture.status !== "COMPLETED") {
    console.warn("PayPal capture is not completed", requestId, capture.status);
    const error = "PayPal is still reviewing the payment.";
    return json({ success: false, status: "pending", error }, 202);
  }
  if (unit?.custom_id && unit.custom_id !== requestId) {
    console.error("PayPal order custom_id mismatch", requestId, unit.custom_id);
    return json({ success: false, error: "That PayPal order does not match this unlock." }, 400);
  }
  const capturedAmount = Math.round(Number(capture.amount?.value) * 100);
  if (capturedAmount !== record.amount || capture.amount?.currency_code !== record.currency) {
    console.error("PayPal amount/currency mismatch", requestId, capturedAmount, capture.amount);
    return json({ success: false, error: "The PayPal amount did not match the order." }, 400);
  }

  // Success here means "the payment is recorded". Whether Garmin has unlocked yet is in `status`, and the page the
  // browser goes to next shows it.
  const result = await recordPayment(record, env, { paymentId: capture.id, source: "paypal" });
  return json({ success: true, already: result.already, status: result.status });
}

async function handlePayPalWebhook(request, env) {
  const rawBody = await request.text();
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("bad payload", { status: 400 });
  }

  if (!(await verifyPayPalWebhook({ env, headers: request.headers, event }))) {
    console.warn("rejected a PayPal webhook with a bad signature");
    return new Response("bad signature", { status: 400 });
  }
  if (event.event_type !== "PAYMENT.CAPTURE.COMPLETED") {
    return json({ ok: true, note: "ignored" });
  }

  const capture = event.resource;
  const orderId = capture?.supplementary_data?.related_ids?.order_id;
  let requestId = capture?.custom_id;
  if (!requestId && orderId) requestId = await env.ORDERS.get(`paypal:${orderId}`);
  if (!requestId) {
    console.warn("PayPal webhook for an unknown order", orderId);
    return json({ ok: true, note: "unknown order" });
  }
  if (await env.ORDERS.get(`done:${requestId}`)) {
    return json({ ok: true, note: "already unlocked" });
  }

  const record = await loadRecord(env, requestId);
  if (!record) {
    console.error("PayPal order points at a missing request", requestId);
    return new Response("request record missing", { status: 500 });
  }
  const amount = Math.round(Number(capture?.amount?.value) * 100);
  if (amount !== record.amount || capture?.amount?.currency_code !== record.currency) {
    console.error("PayPal webhook amount/currency mismatch", requestId, amount, capture?.amount);
    return json({ ok: true, note: "amount mismatch" });
  }

  const result = await recordPayment(record, env, { paymentId: capture?.id, source: "paypal-webhook" });
  if (result.status === "paid") {
    console.error("PayPal webhook: Garmin refused", requestId, result.garminStatus);
    return new Response(`garmin returned ${result.garminStatus}`, { status: 500 });
  }
  return json({ ok: true, status: result.status, garminStatus: result.garminStatus, already: result.already });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function handleWebhook(request, env) {
  // The exact bytes, before any parsing: re-stringifying changes them and breaks the signature.
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!(await verifyWebhook(rawBody, signature, env.RAZORPAY_WEBHOOK_SECRET))) {
    console.warn("rejected a webhook with a bad signature");
    return new Response("bad signature", { status: 400 });
  }

  const event = JSON.parse(rawBody);
  const payment = event?.payload?.payment?.entity;
  const orderId = payment?.order_id ?? event?.payload?.order?.entity?.id;

  if (!orderId) {
    console.warn("webhook had no order id", event?.event);
    return json({ ok: true, note: "no order" });
  }
  if (event.event === "payment.failed") {
    console.warn("payment failed for order", orderId, payment?.error_description);
    return json({ ok: true, note: "failed payment noted" });
  }
  // Only a captured payment is money in the account. Refunds, disputes, authorisations and anything Razorpay adds
  // later are signed too, and none of them may unlock.
  if (event.event !== "payment.captured") {
    return json({ ok: true, note: "ignored" });
  }

  const requestId = await env.ORDERS.get(`order:${orderId}`);
  if (!requestId) {
    // Workers KV takes up to 60 s to reach other locations, so a fresh payment's order may not be visible here yet.
    // Ask Razorpay to retry those; acknowledge old ones (not ours, or expired) so Razorpay stops.
    const ageSeconds = Date.now() / 1000 - Number(payment?.created_at);
    if (!(ageSeconds > UNKNOWN_ORDER_RETRY_S)) {
      console.warn("webhook for an order not visible yet, asking Razorpay to retry", orderId);
      return json({ ok: false, note: "order not visible yet, retry" }, 503);
    }
    console.warn("webhook for an unknown order", orderId);
    return json({ ok: true, note: "unknown order" });
  }
  if (await env.ORDERS.get(`done:${requestId}`)) {
    return json({ ok: true, note: "already unlocked" });
  }

  const record = await loadRecord(env, requestId);
  if (!record) {
    console.error("order points at a missing request", requestId);
    return new Response("request record missing", { status: 500 });
  }

  // Defence in depth: the amount and currency must be the ones this server created the order with. A mismatch means
  // something is wrong upstream, so do not unlock and acknowledge the webhook to stop pointless retries.
  if (record.amount != null && payment?.amount != null && Number(payment.amount) !== Number(record.amount)) {
    console.error("webhook amount does not match the order", requestId, payment.amount, record.amount);
    return json({ ok: true, note: "amount mismatch" });
  }
  if (
    record.currency &&
    payment?.currency &&
    String(payment.currency).toUpperCase() !== String(record.currency).toUpperCase()
  ) {
    console.error("webhook currency does not match the order", requestId, payment.currency, record.currency);
    return json({ ok: true, note: "currency mismatch" });
  }

  const result = await recordPayment(record, env, { paymentId: payment?.id, source: "razorpay-webhook" });
  if (result.status === "paid") {
    // Deliberately a 500: Razorpay retries failed webhooks, and the customer has paid already.
    console.error("garmin refused the unlock", requestId, "status", result.garminStatus);
    return new Response(`garmin returned ${result.garminStatus}`, { status: 500 });
  }
  return json({ ok: true, status: result.status, garminStatus: result.garminStatus, already: result.already });
}

/** One line per change of status, as fields, so Workers Logs can filter on them. Ids only: no buyer details. */
function logMove(record, from, cause, extra = {}) {
  const line = {
    event: "unlock_state",
    requestId: record.requestId,
    from,
    to: record.status,
    cause,
    source: record.source ?? null,
    paymentId: record.paymentId ?? null,
    ...extra,
  };
  if (record.status === "failed") console.error(line);
  else console.log(line);
}

/**
 * A provider has confirmed the money. Every confirmed payment, from either provider and from their webhooks, comes
 * through here: it is written down as `paid` first and only then is Garmin asked to unlock. A repeat of the same
 * news changes nothing, so a redelivered webhook is harmless.
 */
async function recordPayment(callerRecord, env, { paymentId = null, source = "unknown" } = {}) {
  // The caller read its copy before a provider call that can take seconds; a webhook may have moved the request on
  // since. Decide from what is stored now, so the status never goes backward.
  const record = (await loadRecord(env, callerRecord.requestId)) ?? callerRecord;
  const { requestId } = record;
  const from = record.status;
  const to = nextStatus(from, "payment_confirmed");
  if (!to) {
    console.warn({ event: "unlock_state_refused", requestId, from, cause: "payment_confirmed", source, paymentId });
    return { status: from, already: false, garminStatus: null };
  }
  if (record.paymentId && paymentId && record.paymentId !== paymentId) {
    // The buyer was charged twice for one unlock. Nothing to change here, but someone owes a refund.
    console.error({ event: "second_payment", requestId, paymentId, firstPaymentId: record.paymentId, source });
  }
  if (to === "unlocked") return { status: to, already: true, garminStatus: 200 };

  if (from !== to) {
    record.status = to;
    record.paymentId = paymentId;
    record.source = source;
    record.paidAt = Date.now();
    // Index before record: if the Worker dies between the two writes, the cron job finds an index with no paid
    // record and clears it. The other order would leave a paid record the cron job can never find.
    await env.ORDERS.put(`paid:${requestId}`, String(record.paidAt), { expirationTtl: KV_TTL });
    await saveRecord(env, record);
    logMove(record, from, "payment_confirmed");
  }
  return tryUnlock(record, env);
}

/**
 * The single place that calls Garmin, for a record that is `paid`. Safe to run any number of times and from two
 * places at once: Garmin answers 409 to a repeat, which counts as unlocked. Only the cron job may give up.
 */
async function tryUnlock(record, env, { now = Date.now(), mayGiveUp = false } = {}) {
  let garminStatus = null;
  try {
    garminStatus = await callGarmin(record.callbackUrl, env);
  } catch (error) {
    // A timeout or network error. The payment is saved, so this is a retry for later, not a failure to report.
    console.warn({ event: "garmin_unreachable", requestId: record.requestId, error: String(error?.message ?? error) });
  }

  // 200 unlocked, 202 accepted in Garmin's test mode, 409 already unlocking. Anything else is ours to retry.
  const confirmed = garminStatus === 200 || garminStatus === 202 || garminStatus === 409;
  const cause = confirmed ? "garmin_confirmed" : "gave_up";
  if (!confirmed && !(mayGiveUp && now - (record.paidAt ?? now) >= GIVE_UP_AFTER_MS)) {
    return { status: record.status, already: false, garminStatus };
  }

  // The Garmin call can take 10 s, and a webhook may have unlocked the request meanwhile. Decide from what is
  // stored now, so a give-up never overwrites an unlock.
  record = (await loadRecord(env, record.requestId)) ?? record;
  const from = record.status;
  const to = nextStatus(from, cause);
  if (!to) {
    console.warn({ event: "unlock_state_refused", requestId: record.requestId, from, cause });
    return { status: from, already: false, garminStatus };
  }
  record.status = to;
  if (to === "unlocked") record.unlockedAt = now;
  else record.failedAt = now;
  await saveRecord(env, record);
  // `done:` stays for the handlers' duplicate-webhook guard; `failed:` lets support list what needs a person.
  await env.ORDERS.put(`${to === "unlocked" ? "done" : "failed"}:${record.requestId}`, "1", { expirationTtl: KV_TTL });
  await env.ORDERS.delete(`paid:${record.requestId}`);
  logMove(record, from, cause, { garminStatus });
  return { status: to, already: false, garminStatus };
}

/**
 * The cron job. Retries Garmin for every request still `paid`, and after GIVE_UP_AFTER_MS marks it `failed`. It
 * works from what is stored now, so a second run, or a run after one that died halfway, only does what is left.
 */
async function retryPaid(env, now = Date.now()) {
  const { keys } = await env.ORDERS.list({ prefix: "paid:", limit: RETRY_BATCH });
  for (const { name } of keys) {
    const requestId = name.slice("paid:".length);
    try {
      const raw = await env.ORDERS.get(`req:${requestId}`);
      let record = null;
      try {
        record = raw ? parseRecord(raw) : null;
      } catch (error) {
        // Unreadable (e.g. hand-edited to an unknown status). Drop the index so it stops filling every batch.
        console.error({ event: "unreadable_paid_record", requestId, error: String(error?.message ?? error) });
        await env.ORDERS.delete(name);
        continue;
      }
      if (record?.status === "paid") {
        await tryUnlock(record, env, { now, mayGiveUp: true });
        continue;
      }
      // An index left behind: the request already moved on, or its paid record was never written.
      const indexedAt = Number(await env.ORDERS.get(name));
      if (record?.status !== "pending" || now - indexedAt > INDEX_GRACE_MS) await env.ORDERS.delete(name);
    } catch (error) {
      // One unreadable record must not stop the rest of the batch.
      console.error({ event: "retry_failed", requestId, error: String(error?.message ?? error) });
    }
  }
}

async function callGarmin(callbackUrl, env) {
  const { header } = await sign({
    method: "GET",
    url: callbackUrl,
    consumerKey: env.GARMIN_OAUTH_KEY,
    consumerSecret: env.GARMIN_OAUTH_SECRET,
  });
  const response = await fetch(callbackUrl, {
    method: "GET",
    headers: { Authorization: header },
    // A hung callback shouldn't stall the webhook until Razorpay gives up.
    signal: AbortSignal.timeout(10_000),
  });
  return response.status;
}

/** The page a buyer lands on after paying. It shows what is stored for that id and nothing else. */
async function handleReturn(url, env) {
  const requestId = url.searchParams.get("rid");
  const record = requestId ? await loadRecord(env, requestId) : null;
  if (!record) return page(statusPage({ status: "unknown" }), 404);

  const payUrl = new URL("/unlock", url);
  payUrl.searchParams.set("appUnlockRequestId", requestId);
  payUrl.searchParams.set("callbackUrl", record.callbackUrl);
  payUrl.searchParams.set("appPageUrl", record.appPageUrl);
  return page(
    statusPage({
      status: record.status,
      appPageUrl: record.appPageUrl,
      requestId,
      payUrl: payUrl.pathname + payUrl.search,
    }),
  );
}

/** What the status page polls. Read-only. */
async function handleStatus(url, env) {
  const requestId = url.searchParams.get("rid");
  const record = requestId ? await loadRecord(env, requestId) : null;
  if (!record) return json({ status: "unknown" }, 404);
  return json({ status: record.status });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function page(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}
