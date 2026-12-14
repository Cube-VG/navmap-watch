// The small pages this service serves. Plain HTML strings: no framework, no build step.

const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/** JSON for an inline script; escaping `<` prevents a crafted request id from closing the script tag. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

const SYMBOLS = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };

export function formatMoney(amount, currency) {
  const major = Number(amount) / 100;
  const symbol = SYMBOLS[currency] ?? `${currency} `;
  // ₹199 has no decimals; $1.99 needs them.
  return `${symbol}${major % 1 === 0 ? major.toFixed(0) : major.toFixed(2)}`;
}

function shell(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; background: #f6f3ec; color: #1c1c1e; padding: 24px; }
  main { width: 100%; max-width: 26rem; background: #fff; border-radius: 18px; padding: 28px; box-shadow: 0 10px 40px rgba(0,0,0,.08); }
  h1 { font-size: 1.35rem; margin: 0 0 .35rem; letter-spacing: -.01em; }
  .price { font-size: 2.4rem; font-weight: 700; letter-spacing: -.03em; margin: .6rem 0 .1rem; }
  .sub { color: #6b6b70; margin: 0 0 1.4rem; font-size: .95rem; }
  button { width: 100%; border: 0; border-radius: 12px; padding: 15px 18px; font: inherit; font-weight: 650; background: #1a73e8; color: #fff; cursor: pointer; }
  button:disabled { opacity: .55; cursor: default; }
  .status { min-height: 1.2em; margin: .6rem 0 0; color: #6b6b70; font-size: .85rem; }
  .status.error { color: #b3261e; }
  .note { color: #6b6b70; font-size: .82rem; margin-top: 1rem; }
  ul { padding-left: 1.1rem; color: #333; }
  a { color: #1a73e8; }
  @media (prefers-color-scheme: dark) {
    body { background: #111214; color: #f2f2f4; }
    main { background: #1b1d20; box-shadow: none; }
    .sub, .note { color: #a1a1a6; }
    ul { color: #cfcfd4; }
  }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

export function paymentPage({ amount, currency, requestId, callbackUrl, appPageUrl }) {
  const price = formatMoney(amount, currency);
  return shell(
    "Unlock NavMap",
    `<h1>Unlock NavMap</h1>
<p class="sub">One payment, yours for good. No subscription.</p>
<p class="price">${escapeHtml(price)}</p>
<p class="sub">Pay any time — on day 2 or on day 200. Turns keep working either way.</p>
<button id="pay" type="button">Pay ${escapeHtml(price)}</button>
<p id="status" class="status" role="status" aria-live="polite"></p>
<p class="note">Secure payment by Razorpay. By paying you agree to the <a href="https://navmap.download/refunds.html">refund policy</a>.</p>
<p class="note"><strong>Already paid?</strong> Don't pay again. Reopen NavMap from the Connect IQ Store; if it still asks for payment, email support@navmap.download and we will sort it out.</p>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
  var unlock = ${scriptJson({ requestId, callbackUrl, appPageUrl })};
  var requestId = unlock.requestId;
  var payButton = document.getElementById("pay");
  var statusLine = document.getElementById("status");
  var completed = false;

  function setStatus(message, isError) {
    statusLine.textContent = message || "";
    statusLine.classList.toggle("error", Boolean(isError));
  }

  function setBusy(busy) {
    payButton.disabled = busy;
  }

  async function createOrder() {
    var response = await fetch("/api/create-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(unlock)
    });
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok || !data.order_id) {
      throw new Error(data.error || "Could not start the payment.");
    }
    return data;
  }

  // Razorpay only calls back after it has taken the payment, so nothing here turns the pay button back on. Every
  // outcome ends on the status page, which shows what the server has stored.
  async function verifyPayment(response, attempt) {
    setStatus("Confirming payment…");
    var notCapturedYet = false;
    try {
      var result = await fetch("/api/verify-payment", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature
        })
      });
      var data = await result.json().catch(function () { return {}; });
      notCapturedYet = result.ok && data.status === "pending";
    } catch (error) {}
    if (notCapturedYet && attempt < 5) {
      setTimeout(function () { verifyPayment(response, attempt + 1); }, 3000);
      return;
    }
    window.location.href = "/return?rid=" + encodeURIComponent(requestId);
  }

  function openCheckout(order) {
    if (typeof Razorpay === "undefined") {
      setBusy(false);
      setStatus("The payment window could not load. Check your connection and try again.", true);
      return;
    }
    var checkout = new Razorpay({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      name: "NavMap",
      description: "NavMap unlock",
      theme: { color: "#1a73e8" },
      handler: function (response) {
        completed = true;
        verifyPayment(response, 1);
      },
      modal: {
        ondismiss: function () {
          if (completed) return;
          setBusy(false);
          setStatus("Payment cancelled. You can try again.");
        }
      }
    });
    checkout.on("payment.failed", function (response) {
      setBusy(false);
      var description = response && response.error && response.error.description;
      setStatus(description ? "Payment failed: " + description : "Payment failed. Please try again.", true);
    });
    checkout.open();
  }

  payButton.addEventListener("click", async function () {
    setBusy(true);
    setStatus("Opening secure checkout…");
    try {
      var order = await createOrder();
      openCheckout(order);
    } catch (error) {
      setBusy(false);
      setStatus(error.message || "Could not start the payment.", true);
    }
  });
</script>`,
  );
}

export function paypalPage({ amount, currency, requestId, callbackUrl, clientId, appPageUrl }) {
  const price = formatMoney(amount, currency);
  return shell(
    "Unlock NavMap",
    `<h1>Unlock NavMap</h1>
<p class="sub">One payment, yours for good. No subscription.</p>
<p class="price">${escapeHtml(price)}</p>
<p class="sub">Pay with PayPal or a card. The price is charged in US dollars.</p>
<div id="paypal-button-container"></div>
<p id="status" class="status" role="status" aria-live="polite"></p>
<p class="note">Secure payment by PayPal. By paying you agree to the <a href="https://navmap.download/refunds.html">refund policy</a>.</p>
<p class="note"><strong>Already paid?</strong> Don't pay again. Reopen NavMap from the Connect IQ Store; if it still asks for payment, email support@navmap.download and we will sort it out.</p>
<p class="note"><a href="${escapeHtml(appPageUrl ?? "https://apps.garmin.com/apps/f18fe040-5bb7-41a0-afb0-f61edf418dab")}">Back to NavMap in the Connect IQ Store</a></p>
<script src="https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&intent=capture&components=buttons"></script>
<script>
  var unlock = ${scriptJson({ requestId, callbackUrl, appPageUrl })};
  var requestId = unlock.requestId;
  var statusLine = document.getElementById("status");
  // True once the buyer has approved the payment in PayPal. From then on money may have moved, so no message may
  // say "try again": every outcome goes to the status page, which shows what the server has stored.
  var approved = false;

  function setStatus(message, isError) {
    statusLine.textContent = message || "";
    statusLine.classList.toggle("error", Boolean(isError));
  }

  function showStatusPage() {
    window.location.href = "/return?rid=" + encodeURIComponent(requestId);
  }

  if (typeof paypal === "undefined") {
    setStatus("PayPal could not load. Check your connection and try again.", true);
  } else {
    paypal.Buttons({
      style: { layout: "vertical", color: "blue", shape: "pill", label: "paypal", height: 45 },
      createOrder: async function () {
        setStatus("Opening PayPal…");
        var response = await fetch("/api/paypal/create-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(unlock)
        });
        var data = await response.json().catch(function () { return {}; });
        if (!response.ok || !data.order_id) {
          throw new Error(data.error || "Could not start the PayPal payment.");
        }
        return data.order_id;
      },
      onApprove: async function (data) {
        approved = true;
        setStatus("Confirming payment…");
        try {
          await fetch("/api/paypal/capture-order", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ requestId: requestId, orderId: data.orderID })
          });
        } catch (error) {}
        showStatusPage();
      },
      onCancel: function () {
        setStatus("Payment cancelled. You can try again.");
      },
      onError: function (error) {
        console.error(error);
        if (approved) {
          showStatusPage();
          return;
        }
        setStatus("PayPal could not start the payment. Nothing was charged. Please try again.", true);
      }
    }).render("#paypal-button-container").catch(function () {
      setStatus("PayPal could not start. Check your connection and try again.", true);
    });
  }
</script>`,
  );
}

export function internationalPage({ appPageUrl }) {
  return shell(
    "International checkout",
    `<h1>International checkout is being set up</h1>
<p class="sub">NavMap's India checkout is live. Card payments from outside India are not available yet, so nothing has been charged.</p>
<p class="sub">When the international checkout is ready, open the Unlock button in the Connect IQ Store again.</p>
<p class="note">Questions: <a href="mailto:support@navmap.download">support@navmap.download</a></p>
<p class="note"><a href="${escapeHtml(appPageUrl ?? "https://apps.garmin.com/apps/f18fe040-5bb7-41a0-afb0-f61edf418dab")}">Back to NavMap in the Connect IQ Store</a></p>`,
  );
}

const STORE_URL = "https://apps.garmin.com/apps/f18fe040-5bb7-41a0-afb0-f61edf418dab";

// One entry per stored status, plus `unknown` for an id we have no record of. Each says only what that status proves.
const STATUS_COPY = {
  unlocked: {
    title: "NavMap is unlocked",
    lines: [
      "Garmin has unlocked NavMap for your account. Open it on your watch.",
      "If the watch still shows the trial, update NavMap from the Connect IQ Store. Reinstalling only refreshes the entitlement; the unlock belongs to your Garmin account, not to the install.",
    ],
  },
  paid: {
    title: "Payment received",
    lines: [
      "Your payment is saved. We are waiting for Garmin to mark the app unlocked, and we keep asking until it does. This usually takes a few seconds.",
      "You will not be charged again, and there is no need to pay a second time. This page checks again by itself.",
    ],
  },
  pending: {
    title: "No payment confirmed yet",
    lines: [
      "The payment provider has not confirmed a payment for this unlock. If you have just paid, this can take a minute or two: do not pay again. This page checks again by itself.",
    ],
  },
  failed: {
    title: "Paid, but not unlocked",
    lines: [
      "We received your payment, but Garmin did not accept the unlock and we have stopped retrying. Do not pay again.",
      "Email support@navmap.download with the reference below. We will unlock NavMap by hand or refund you.",
    ],
  },
  unknown: {
    title: "We can't find this unlock",
    lines: [
      "This link does not match an unlock we know about, so there is no payment to show.",
      "To unlock NavMap, open it in the Connect IQ Store and use the Unlock button there. If money left your account, email support@navmap.download.",
    ],
  },
};

/**
 * What the buyer sees after paying, and on any later visit once a payment is recorded. `status` is the stored status
 * for that request id, or "unknown". There is no pay button on this page in any status.
 */
export function statusPage({ status, appPageUrl, requestId, payUrl }) {
  const copy = STATUS_COPY[status];
  if (!copy) throw new Error(`no page for unlock status: ${status}`);
  const waiting = status === "pending" || status === "paid";
  return shell(
    copy.title,
    `<h1>${escapeHtml(copy.title)}</h1>
${copy.lines.map((line) => `<p class="sub">${escapeHtml(line)}</p>`).join("\n")}
${
  status === "unlocked"
    ? `<ul>
  <li>Open the Connect IQ Store on your phone.</li>
  <li>Open NavMap, or update it if the trial screen still appears.</li>
  <li>The trial countdown should be gone.</li>
</ul>`
    : ""
}${status === "failed" ? `<p class="note">Reference: ${escapeHtml(requestId)}</p>` : ""}${
      status === "pending" && payUrl
        ? `<p class="note">Only if you did not finish paying: <a href="${escapeHtml(payUrl)}">go back to the payment page</a>.</p>`
        : ""
    }${waiting ? `<p id="refresh" class="note" role="status" aria-live="polite"></p>` : ""}
<p class="note"><a href="${escapeHtml(appPageUrl ?? STORE_URL)}">Back to NavMap in the Connect IQ Store</a></p>${
      waiting
        ? `
<script>
  var requestId = ${scriptJson(requestId)};
  var shown = ${scriptJson(status)};
  var checks = 0;
  // Five minutes of checking, then stop: a tab left open must not read storage all day.
  var timer = setInterval(async function () {
    checks += 1;
    if (checks > 60) {
      clearInterval(timer);
      document.getElementById("refresh").textContent = "This page has stopped checking. Reload it to check again.";
      return;
    }
    try {
      var response = await fetch("/api/status?rid=" + encodeURIComponent(requestId), { cache: "no-store" });
      var data = await response.json();
      if (data.status && data.status !== shown) window.location.reload();
    } catch (error) {}
  }, 5000);
</script>`
        : ""
    }`,
  );
}

export function errorPage(message, detail) {
  return shell(
    "Something went wrong",
    `<h1>Something went wrong</h1>
<p class="sub">${escapeHtml(message)}</p>
${detail ? `<p class="note">${escapeHtml(detail)}</p>` : ""}
<p class="note">Nothing has been charged. If money left your account, email the address on navmap.download and it will be refunded.</p>`,
  );
}
