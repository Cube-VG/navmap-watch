// The iPhone setup page. One plain page: no framework, no build step, nothing loaded from elsewhere.

/** @param paired {phone, mode} once this iPhone has a watch, else null. Both are checked by the server, not free text. */
export const setupPage = (paired) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>NavMap on iPhone</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f3ec; --card: #fff; --ink: #1c1c1e; --soft: #5f5f64; --line: #d9d5cb; --blue: #1a73e8; --bad: #b3261e; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111214; --card: #1b1d20; --ink: #f2f2f4; --soft: #a1a1a6; --line: #3a3c40; --blue: #8ab4f8; --bad: #ff8a80; } }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 20px 16px 48px; font: 17px/1.5 system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); }
  main { max-width: 30rem; margin: 0 auto; }
  h1 { font-size: 1.6rem; line-height: 1.2; margin: 8px 0 4px; }
  h2 { font-size: 1.1rem; margin: 0 0 8px; }
  p { margin: 0 0 12px; }
  .soft, small { color: var(--soft); }
  section { background: var(--card); border-radius: 16px; padding: 18px; margin-top: 16px; }
  label { display: block; font-weight: 600; margin: 14px 0 4px; }
  input[type=text], select { width: 100%; font: inherit; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 10px; padding: 12px; min-height: 48px; }
  #code { font-size: 1.5rem; letter-spacing: .2em; }
  .tick { display: flex; gap: 10px; font-weight: 400; align-items: flex-start; }
  .tick input { width: 22px; height: 22px; flex: none; margin: 2px 0 0; }
  button { width: 100%; min-height: 48px; margin-top: 14px; border: 0; border-radius: 12px; font: inherit; font-weight: 650; background: #1a73e8; color: #fff; }
  button.quiet { background: transparent; color: var(--blue); border: 1px solid var(--line); }
  button:disabled { opacity: .55; }
  a { color: var(--blue); }
  ol { padding-left: 1.3rem; margin: 0; }
  li { margin-bottom: 10px; }
  code { font: 13px/1.4 ui-monospace, Menlo, monospace; overflow-wrap: anywhere; }
  .after { margin: 14px 0; }
  summary { padding: 12px 0; color: var(--blue); cursor: pointer; }
  .say { min-height: 1.5em; margin: 10px 0 0; }
  .say.bad { color: var(--bad); }
  [hidden] { display: none !important; }
</style>
</head>
<body><main>
<h1>NavMap on iPhone</h1>
<p class="soft">Share a place from Google Maps and your Garmin guides you there.</p>

<section id="setup">
  <h2>Connect your watch</h2>
  <form id="pair">
    <label for="code">Code on the watch</label>
    <input type="text" id="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" required>
    <small>Open NavMap on the watch. The code shows after a few seconds. If it doesn’t, hold the watch’s menu button (UP on a Forerunner).</small>
    <label for="key">Google Maps key</label>
    <input type="text" id="key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…" required>
    <small><a href="/setup.html">How to get a key</a>. It needs the Maps Static API and the Routes API.</small>
    <label class="tick"><input type="checkbox" id="agree" required>
      <span>I agree to the <a href="https://maps.google.com/help/terms_maps/">Google Maps terms</a> and the <a href="/privacy.html">NavMap privacy page</a>. My watch sends its position to NavMap’s server, which asks Google for the route.</span></label>
    <button>Connect</button>
    <p class="say" role="status"></p>
  </form>
</section>

<section id="send" hidden>
  <h2>Send a place</h2>
  <form id="go">
    <label for="link">Google Maps link or address</label>
    <input type="text" id="link" autocomplete="off" autocapitalize="off" placeholder="https://maps.app.goo.gl/…" required>
    <label for="mode">Travel by</label>
    <select id="mode"><option value="car">Car</option><option value="motorbike">Motorbike</option><option value="cycle">Bicycle</option><option value="walk">Walking</option></select>
    <button>Send to watch</button>
    <button type="button" class="quiet" id="stop">Stop navigation</button>
    <p class="say" role="status"></p>
  </form>
</section>

<section id="shortcut" hidden>
  <h2>Faster: share straight from Google Maps</h2>
  <p>Add the NavMap shortcut once. After that it is Share, then NavMap. It travels by what is chosen above.</p>
  <button type="button" id="add">Copy my code and get the shortcut</button>
  <ol class="after">
    <li>Tap <b>Download</b>, then open <b>NavMap</b> from Safari’s downloads.</li>
    <li>Paste the code when it asks for it, then tap <b>Add Shortcut</b>.</li>
    <li>The first time you share a place, tap <b>Allow</b>.</li>
  </ol>
  <details>
  <summary>Make it by hand instead</summary>
  <ol>
    <li>Open the <b>Shortcuts</b> app, tap <b>+</b> and name it <b>NavMap</b>.</li>
    <li>Tap <b>ⓘ</b>, turn on <b>Show in Share Sheet</b>, tap <b>Done</b>.</li>
    <li>Add the action <b>Get Contents of URL</b> and enter <code>https://navmap.download/iphone/go</code> <button type="button" class="quiet" data-copy="https://navmap.download/iphone/go">Copy address</button></li>
    <li>Open its arrow. Set <b>Method</b> to <b>POST</b> and <b>Request Body</b> to <b>JSON</b>.</li>
    <li>Add a <b>Text</b> field named <code>p</code> and paste your code: <button type="button" class="quiet" data-copy="${paired?.phone ?? ""}">Copy my code</button></li>
    <li>Add a <b>Text</b> field named <code>u</code> and choose <b>Shortcut Input</b>.</li>
    <li>Add the action <b>Show Notification</b> with <b>Contents of URL</b>.</li>
  </ol>
  </details>
  <p class="soft">Keep the code to yourself: whoever has it can send places to your watch.</p>
</section>

<section id="leave" hidden>
  <h2>Disconnect</h2>
  <p class="soft">Deletes your Google key, the pairing and the current trip from the server.</p>
  <button type="button" class="quiet" id="forget">Disconnect and delete</button>
  <p class="say" role="status"></p>
</section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const paired = ${JSON.stringify(paired)};
$("setup").hidden = !!paired;
for (const id of ["send", "shortcut", "leave"]) $(id).hidden = !paired;
async function post(path, body, at) {
  const say = at.querySelector(".say");
  const buttons = at.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  say.className = "say";
  say.textContent = "One moment…";
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    say.textContent = text;
    if (!res.ok) say.className = "say bad";
    return res.ok ? text : null;
  } catch {
    say.className = "say bad";
    say.textContent = "No connection. Try again.";
    return null;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
$("pair").onsubmit = async (e) => {
  e.preventDefault();
  if (await post("/iphone/pair", { code: $("code").value, key: $("key").value, agree: $("agree").checked }, $("setup"))) location.replace("/iphone");
};
$("go").onsubmit = async (e) => {
  e.preventDefault();
  if (await post("/iphone/go", { p: paired.phone, u: $("link").value, m: $("mode").value }, $("send"))) $("link").value = "";
};
$("mode").onchange = () => post("/iphone/mode", { p: paired.phone, m: $("mode").value }, $("send"));
$("stop").onclick = () => post("/iphone/stop", { p: paired.phone }, $("send"));
for (const b of document.querySelectorAll("[data-copy]")) {
  const label = b.textContent;
  b.onclick = async () => {
    await navigator.clipboard.writeText(b.dataset.copy);
    b.textContent = "Copied";
    setTimeout(() => (b.textContent = label), 2000);
  };
}
$("add").onclick = async () => {
  await navigator.clipboard.writeText(paired.phone).catch(() => {});   // it can be copied below as well
  location.href = "/NavMap.shortcut";
};
$("forget").onclick = async () => {
  if (!confirm("Disconnect this iPhone and delete your key from the server?")) return;
  if (await post("/iphone/forget", { p: paired.phone }, $("leave"))) location.replace("/iphone");
};
if (paired) $("mode").value = paired.mode;
</script>
</body>
</html>`;
