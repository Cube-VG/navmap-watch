# NavMap for Android — the app, designed

Written 2026-12-12, before implementation. This is the design plan for shipping **NavMap
(NavBridge) on Google Play** as a finished product, not a setup page.

Visual direction: the **Wise design language** in DESIGN-wise.md — lime #9fe870, ink #0e0f0c,
sage canvas #e8ebe6, 24 dp cards, a heavy display face over Inter.
Screens: docs/design/app-mockups.html (rendered in docs/design/renders/).

---

## 1. The diagnosis

The app today is one NestedScrollView with nine stacked cards in this order: header, live
session, trial, watch, setup checklist, route line + travel mode + API key + eco switch,
privacy, admin notification inspector, developer log.

It is honest and complete. It is also **a settings file with a scrollbar**, and that is why it
does not read as an app:

| Problem | Consequence on a Play listing |
|---|---|
| Nine unrelated jobs share one scroll | Nobody can tell what the app is for in the first 5 seconds |
| Every control is the same visual weight | The one thing that matters (will my watch work?) has no priority |
| Setup state is prose inside checklist rows | Users can't answer "what's left?" without reading |
| Legal and developer content sits inline with daily actions | Feels improvised; a reviewer sees "developer log" on the main screen |
| No first-run sequence | A new user lands half-configured with no idea why |

The fix is not decoration. It is **structure**: one screen, one job.

---

## 2. What the app actually is

The watch is the instrument. The phone app is the **pre-ride check**: the 20 seconds before you
put your gloves on, and the 3 seconds mid-ride when you wonder whether it's still alive.

Two moments, and everything serves one of them:

**A. Pre-ride — "am I good to go?"**
Answer in under a second, in one word, with exactly one next action if the answer is no.

**B. Live — "is it still working?"**
A mirror of the watch. Glanceable, dark, one number that matters. No controls.

Everything else — key, permissions, battery, pairing, trial, privacy — is *setup*, and setup
belongs behind a single checklist that reports progress, not a wall of cards.

### The readiness state machine

One computed state drives the home screen, the tab badge, and notification copy. This is the
spine of the redesign; the UI is a projection of it.

| State | Condition | Home shows | Primary action |
|---|---|---|---|
| NEEDS_CONSENT | consent not given | "One thing to fix" | Read and agree |
| NO_ACCESS | notification listener off | "One thing to fix" | Turn it on |
| NO_KEY | no Maps key, or key rejected | "One thing to fix" | Paste a key |
| NOT_PAIRED | no watch paired | "One thing to fix" | Pair the watch |
| WATCH_OFFLINE | paired, Garmin Connect unreachable | "Watch is out of reach" | Open Garmin Connect |
| BATTERY_RISKY | battery optimisation on | **Ready**, with a quiet warning | Optional fix |
| READY | everything satisfied | "Ready to ride." | Simulate / open watch |
| LIVE | a route is running | live mirror | none |

Rules:

1. **Show the first blocker only** — in the order above. One fix per screen, one button.
2. Battery is a *warning*, never a blocker: the app still works, it just may die overnight.
3. Every state is reachable from a cold start with no network.
4. The state is recomputed on resume and on every watch poll; transitions animate (see §9).

---

## 3. Principles

1. **One screen, one decision.** If a screen has two primary buttons, it is two screens.
2. **Answer first, explain on demand.** Three words at the top; the paragraph lives behind a tap.
3. **Never make the rider scroll to find out if they can ride.** Nothing important below the fold.
4. **Say the true thing.** The current app already does this well ("That isn't a Google Maps
   key…"). Keep it; strip the jokes, keep the precision.
5. **A toast is not a state.** Anything the user just changed must leave a lasting mark on the
   screen — a saved key shows the saved key, not an empty field and a message that fades.

Corollary: the app **shows** status, it does not **narrate** it. No onboarding carousel of
"Welcome to NavMap! Here's what you can do!" — each screen performs its job and moves on.

---

## 4. Information architecture

    Splash (≤ 400 ms)
    ├─ first run? ──► Onboarding flow (8 steps, exits to the shell at any point)
    └─ otherwise  ──► Shell
                      ├─ Ride     status, live mirror, trial
                      ├─ Watch    pairing, connection, battery
                      ├─ Setup    the four checks, each its own screen
                      └─ You      trial/unlock, riding prefs, privacy, help

    Overlays (no tab change)
      Unlock sheet · Permission explainers · Key entry · Pair watch
      Share target ("Navigate with NavMap") → starts a route, lands on Ride

**Four tabs, always visible, never reordered.** Setup is not a temporary tab that disappears when
done — a revoked permission or a new phone brings it back, and a vanishing tab is a support ticket.

### Why these four

- **Ride** answers the only question asked daily.
- **Watch** is the only physical dependency; hardware state deserves its own surface.
- **Setup** is the one-time (and occasionally again) work; keeping it separate keeps Ride clean.
- **You** is the lowest-frequency, highest-legal-density surface — trial, privacy, help.

### Alternatives considered and rejected

| Option | Why not |
|---|---|
| 3 tabs (Home / Watch / Settings), setup as a modal | Setup returns too often; a modal can't show progress |
| No tabs, one dashboard with a gear icon | That is what exists today |
| 5 tabs (+ Help) | Help is a symptom-driven flow, not a destination; 5 tabs get tight at 360 dp |
| Setup tab disappears when complete | Users lose the mental model; reviewers lose the path to permissions |

### Back behaviour

- Tab to tab: no back stack (standard Android).
- Tab to detail (step, unlock, article): back returns to the tab, scroll preserved.
- Onboarding: back goes one step; back on step 1 exits to the shell with setup unfinished.
- System back never exits mid-purchase or mid-permission-grant without confirmation.

---

## 5. First run, step by step

Today the user lands on a page with a consent alert and a red checklist. The replacement is a
sequence where **each screen changes exactly one thing**.

| # | Screen | Job | Primary | Secondary |
|---|---|---|---|---|
| 1 | Welcome | One sentence on what this is | Get started | I already set up NavMap |
| 2 | Consent | Required agreement + cost disclosure | Agree and continue | Not now (app stays off) |
| 3 | Notification access | Teach the system path | Open settings | I'll do this later |
| 4 | Battery | Why NavMap must survive Doze | Allow | Skip (warning only) |
| 5 | Maps key — intro | What a key is, and who pays | Get a key | I have one |
| 6 | Maps key — entry | Validate before saving | Save key | Test my key |
| 7 | Pair watch | Wait for the watch, with a way out | Pair a watch | Open Garmin Connect |
| 8 | Test ride | Prove it works end to end | Start a demo ride | Skip |

Rules:

- A **segmented progress bar** on every step; "2 of 4" counts the four *required* checks only.
  Welcome, consent and test ride are framing, not counted.
- **Skip is allowed** everywhere except consent; skipping creates a NEEDS_* state and a persistent
  "Finish setup" entry point on Ride — never a modal at the worst possible moment.
- **Return detection**: after a trip to system settings the app re-checks on resume and advances
  itself with a tick animation and a light haptic. No "Did you do it? [Yes] [No]".
- The flow is **resumable at any step**; killing the app mid-flow returns to that step.

---

## 6. Screen inventory

25 screens. "Detail" means a full spec below; the rest are one paragraph in the build ticket.

**Onboarding**

| # | Screen | Purpose |
|---|---|---|
| 1 | Welcome | Positioning, one CTA (detail) |
| 2 | Consent | Terms + what leaves the phone (detail) |
| 3 | Notification access | System path, three numbered steps (detail) |
| 4 | Battery | One toggle, one consequence (detail) |
| 5 | Maps key — intro | What a key is; the cost reality |
| 6 | Maps key — entry | Paste/scan, validation, help accordion (detail) |
| 7 | Maps key — saved | The saved state: masked key, Test, Change (detail) |
| 8 | Pair watch | Searching state, Garmin Connect fallback (detail) |
| 9 | Test ride | Demo session, success state, "you're set" |

**Shell**

| # | Screen | Purpose |
|---|---|---|
| 10 | Ride — Ready | The answer, cockpit card, two actions (detail) |
| 11 | Ride — Needs attention | One blocker, one fix (detail) |
| 12 | Ride — Live | Mirror of the watch (detail) |
| 13 | Ride — Degraded | No data / no GPS; turns still work |
| 14 | Watch — Connected | Identity, liveness, battery (detail) |
| 15 | Watch — Not paired | Empty state with a single path |
| 16 | Setup — Checklist | Four rows + progress (detail) |
| 17 | Setup — Step detail | One generic screen, reused four times |
| 18 | You | Trial, riding prefs, privacy, help (detail) |
| 19 | Unlock | Price, value, Play Billing (detail) |
| 20 | Help — Symptoms | List of symptoms (detail) |
| 21 | Help — Article | One symptom, one fix, one verification |
| 22 | Privacy — What we know | Plain-language data page |
| 23 | Privacy — Withdraw | Destructive confirm; says what stops |
| 24 | About | Version, licences, credits, Google attribution |
| 25 | Developer | Hidden: log, notification inspector, adb status |

---

## 7. Core screen specs

Each spec: layout → states → copy → motion → edge cases.

### 7.1 Ride — Ready (mockup 04)

    status bar
    [mark] NavMap                              (no gear — settings live in You)
    "Ready to" / "ride."                       Display 40/1.04/800
    "Everything is set. Start a route…"        Body 16, two lines max

    ┌ dark cockpit card (24 dp, ink) ──────────────────┐
    │ WATCH                               ● Connected  │
    │ [ring] Forerunner 165                            │
    │        Last check-in 12 s ago · 82% battery       │
    │ ────────────────────────────────────────         │
    │ ✓ Key    ✓ Turns    ✓ Battery                    │
    └──────────────────────────────────────────────────┘

    [ Simulate a ride ]           primary, lime, 56 dp
    [ Open NavMap on the watch ]  secondary, white
    ────────────────────────────────────────────────
    Trial · 5 days left                  [Unlock ₹199]
    tab bar

- The cockpit card is **the watch, reflected**: ink surface, lime accents, the same vocabulary the
  wrist uses. It is the one dark surface on a light screen, so the eye lands on it second.
- The trial strip is a **persistent, quiet row** — never a modal, never red.
- No settings gear: the tab bar already owns that.

**States:** ready (above) · ready with battery warning (amber hairline on the cockpit, "May stop
overnight — fix") · checking (skeleton on the cockpit, CTAs disabled; never a spinner over the
whole screen).

**Motion:** arriving at ready from a fix plays a 480 ms lime ring sweep on the cockpit plus one
light haptic. No confetti.

**Edge cases:** watch paired but stale (over 5 min) → "Last seen 12 min ago" in amber, not an
error. No Garmin Connect → secondary action becomes "Install Garmin Connect".

### 7.2 Ride — Needs attention (mockup 05)

Same skeleton as Ready, with three deliberate differences:

1. The headline names the *symptom*, not the setting: "One thing to fix." / "Notification access
   is off, so the watch won't get turns."
2. The blocker is a **full-width tinted card** (warning surface #fff6d1, 1.5 dp #b86700 edge)
   holding the explanation and the fix button *inside the card* — so the action cannot be mistaken
   for a generic CTA.
3. "Ride check · 3 of 4 passed" collapses the rest into one row with a segmented bar.

The good state (watch connected) stays visible below, because reassurance is part of the answer.

**Motion:** the tinted card enters with a 200 ms fade and 8 dp rise on state change. Nothing loops.
**Edge cases:** with several blockers this screen shows only the first; "3 of 4" is the path to the rest.

### 7.3 Ride — Live (mockup 06)

Only while a route runs; the rest of the app stays reachable.

- Ink background; everything else recedes.
- Eyebrow "Next turn · MG Road", **turn glyph 64 dp**, distance at 56/0.95/800 in lime.
- A stats card: arrive time, remaining time.
- The next two steps as a quiet list — this is what makes the phone useful as a passenger or
  parking mirror.
- "Mirrored on Forerunner 165" as a trust line.
- No controls except "Open NavMap on the watch" and a support link.

**Motion:** distance cross-fades 160 ms on update; the glyph cross-fades only when the manoeuvre
type changes. Never animate the number counting — it reads as a slot machine.
**Edge cases:** no data → banner "Map images paused · turns still work"; watch unreachable → the
mirror greys and says "Last seen 2 min ago".

### 7.4 Setup — Checklist (mockup 07)

Four rows, each a whole card, each tappable:

- Done: lime tick, title, and the fact ("Agreed 12 Nov", "AIza••••••3fQ").
- Outstanding: numbered badge, the **consequence** as subtitle ("Off — no turns reach the watch"),
  an ink "Fix" pill, and a 1.5 dp ink border on the card.
- Progress: four segments plus "3 of 4 complete".
- Footer note: the one fact people get wrong (pairing is per phone).

**Why cards, not a list:** each row is a destination, and the border treatment makes the single
outstanding item impossible to miss.

### 7.5 Maps key — entry (mockup 08)

- Progress bar + "2 of 4" in the app bar.
- Eyebrow GOOGLE MAPS, headline "Paste your key.", one line that teaches the format: "It starts
  with AIza and is 39 characters."
- Field 56 dp, 12 dp radius, 1.5 dp ink border; the **error state turns the border red and the
  message explains the rule**, not the failure ("That key is too short — 39 characters expected").
- "How do I get one?" collapsed by default; expands to three steps and a deep link.
- The clipboard offer is **explicit** ("Found a key on your clipboard · Tap Paste"), never silent.
- Save stays disabled until the key passes local format checks; a server test is the second gate.

### 7.6 Maps key — saved (mockup 13)

The state the current app is missing. Saving a key is not a toast: it is a change of mode.

| State | The block shows |
|---|---|
| **Empty** | the field, hint "Google Maps API key (AIza…)", Save disabled until valid |
| **Saved, untested** | tick, "Google Maps key saved", "…aSK1 · Not tested yet", actions Test key / Change |
| **Saved, working** | same, status becomes "Working" after a successful test |
| **Rejected** | error icon, "Google rejected it", Test and Change still offered |
| **Editing** | the field, prefilled with the current key, Cancel + "Update key" |

Rules:

- The field and the summary are **never both visible**. An empty field next to a "saved" message
  is the ambiguity this screen exists to remove.
- A rejected entry **keeps what was typed** and explains the rule in place; it never clears the
  field, because the user's next move is to fix one character.
- The summary says *which* key (last four) and *whether Google accepted it*. "Saved" alone is
  not an answer to "will my map work?".
- Testing is one tap from the summary, not buried behind a menu item called "HD maps & test".
- A short status line may echo the state ("HD maps not tested yet."), but it never asks for the
  action twice — the summary owns the buttons.

**Edge cases:** restricted or expired key → "Google rejected it" with a link to the API
restrictions page. Offline → allow save, verify later, status "Not tested yet".
Removing the key: Change, clear the field, Save.

### 7.7 Watch (mockup 09)

A dark identity card (name, Garmin Connect, battery, watch app version), a primary "Open NavMap on
the watch", and three diagnostic rows: turns arriving, battery for NavMap, Garmin Connect battery.
Each row states the **user-visible consequence**, not the setting name.

**Empty state:** "No watch paired yet", illustration, one button. Never a list of dead rows.

### 7.8 You (mockup 10)

- Trial card first: big number, "left of 7", ink CTA. After purchase it becomes a quiet "Unlocked"
  row — not a celebration.
- Riding: "I travel by" (Auto / Car / Motorbike / Bicycle / Walking) and Eco mode.
- Privacy: what NavMap knows, withdraw consent, policy and terms.
- Help: symptoms, diagnostic report.
- Version lives in the header, not in a row.

### 7.9 Unlock (mockup 11)

Full-screen dark sheet. Price at 72/0.9/800 in lime, one sentence of value, four promises, trust
pills, a single CTA. The fine print states the two things people complain about later: it is
one-time, and Google bills map data separately.

**States:** trial active · trial ended (same screen, different subhead) · purchasing (button
progresses, everything else disabled) · purchased (dismiss to Ride) · error (inline, retry) ·
restore (sub-screen explaining the Play account).

---

## 8. Design system

Implemented as **:design** — tokens and components, zero business logic.

### 8.1 Colour

Brand and semantic values come from DESIGN-wise.md. Two adjustments are needed for a phone-sized
product, both about contrast:

| Token | Light | Dark | Note |
|---|---|---|---|
| primary | #9FE870 | #9FE870 | The only accent. Never a success colour. |
| on-primary | #0E0F0C | #0E0F0C | |
| primary-pale | #E2F6D5 | #24301D | tinted surfaces, badges |
| canvas | #E8EBE6 | #0E0F0C | the sage page |
| surface | #FFFFFF | #191B17 | cards |
| surface-2 | #F3F5F0 | #23261E | nested and quiet cards |
| ink | #0E0F0C | #F2F4EE | text |
| body | #454745 | #B9BFB4 | |
| mute | #6B6D6A | #8F958B | spec says #868685; that is 3.3:1 on white and fails AA for body. Darkened one step to 4.7:1. |
| positive | #2EAD4B | #2EAD4B | icons and fills only — 3.2:1 as text |
| positive-deep | #054D28 | #9FE870 | text on light |
| warning | #FFD11A | #FFD11A | fills only |
| warning-content | #4A3B1C | #FFE08A | text on warning surfaces |
| negative | #D03238 | #FF8A8A | |
| negative-deep | #A72027 | #FFB4B4 | text |
| line | rgba(14,15,12,.12) | rgba(255,255,255,.12) | hairlines |

Review rules: lime is **only** for primary actions and brand moments; status uses the semantic
families; a status pill always carries a word or an icon, never colour alone.

**Dynamic colour is off.** Material You would repaint the lime and destroy the identity.

### 8.2 Type

Display face: **Manrope 800** (the open substitute the design doc allows for Wise Sans 900).
Body and UI: **Inter** with calt on. Both subset to latin plus latin-ext, about 120 KB, bundled —
no runtime download.

Sizes are **derived for a 390 dp phone**, not copied from the 126 px web scale:

| Token | Size / line / weight | Use |
|---|---|---|
| display | 40 / 1.04 / 800 / -0.035em | the one hero per screen |
| display-s | 32 / 1.08 / 800 / -0.03em | onboarding titles |
| h1 | 27 / 1.10 / 800 / -0.03em | page titles |
| h2 | 20 / 1.20 / 800 / -0.02em | card titles |
| numeral | 56 / 0.95 / 800 / -0.045em | distance, price, days |
| body-l | 17 / 1.50 / 400 | reading copy |
| body | 16 / 1.50 / 400 | default |
| label | 16 / 1.45 / 600 | buttons and rows |
| small | 14 / 1.45 / 400 | secondary |
| caption | 13 / 1.35 / 400 | metadata |
| overline | 11 / 1.20 / 600 / 0.11em caps | eyebrows |

Nothing below 12 sp. Type scales to 200% without clipping (§10).

### 8.3 Shape, space, depth

- Grid: 4 dp. Screen gutter **20 dp**. Card padding **20 dp**. Section gap **24 dp**.
- Radius: cards 24, buttons 24, inputs 12, chips and pills 999, icon buttons full.
- Depth comes from **surface contrast**, not shadows (Wise's rule). Only the bottom bar and modal
  sheets carry a hairline plus a scrim.
- Buttons are 56 dp tall (48 dp minimum everywhere); icon buttons 40 dp visual, 48 dp touch.

### 8.4 Components (16)

| Component | Notes |
|---|---|
| StatusPill | ok / warn / bad / live / ghost; always a word, optional dot |
| ReadinessHero | display text plus optional sub; animates on state change |
| CockpitCard | ink card mirroring the watch: connected / stale / offline |
| CheckRow | done / todo / blocked; number or tick; consequence as subtitle |
| PrimaryButton | lime, ink text, 56 dp, 24 dp radius; disabled is 32% ink on lime |
| SecondaryButton | white, hairline |
| TertiaryButton | text only, ink |
| IconCircle | 36 dp, tints: surface / lime / ink |
| TextField | 56 dp, 12 dp radius, floating label, error and helper |
| SegmentedProgress | four segments, animated fill |
| ToggleRow | label, consequence, switch |
| ChoiceRow | label, current value, chevron |
| NoticeCard | warning / info / error; tinted, bordered, action inside |
| EmptyState | illustration, one line, one button |
| BottomBar | four destinations, 76 dp, hairline, no shadow |
| Sheet | 24 dp top radius, drag handle, 40% scrim |

Every component ships: default, pressed (8% ink overlay), disabled, focused (2 dp ink ring), and a
TalkBack label. The component gallery is the first thing built.

### 8.5 Iconography

24 dp grid, 1.9 dp stroke, round caps and joins, 2 dp optical padding. One family only (Material
Symbols Rounded, subset) plus three bespoke marks: turn arrows, the watch, the route line.
Decorative SVG is hidden from accessibility.

---

## 9. Motion and haptics

| Token | Value | Use |
|---|---|---|
| micro | 120 ms | press, toggle |
| standard | 200 ms | fades, tab cross-fade, list insert |
| state | 320 ms | readiness change, card enter |
| reveal | 480 ms | success sweep, pair confirmation |

Easing: standard (0.2, 0, 0, 1), decelerate (0.05, 0.7, 0.1, 1), accelerate (0.3, 0, 0.8, 0.15).
No bounce and no spring except the readiness ring.

- **Tabs**: 200 ms cross-fade with the incoming content scaling 1.02 to 1.00.
- **Detail push**: shared-axis X, 320 ms; back reverses it.
- **State change**: hero text swaps with a 12 dp vertical cross-fade; the ring sweeps once.
- **Turn updates**: cross-fade 160 ms. Never a count-up.
- **Haptics**: CONFIRM on save, REJECT on invalid input, DOUBLE_TICK on pair success, TICK on step
  completion. Never on scroll.
- **Reduced motion**: transforms become fades, sweeps are skipped, no parallax.
- **Battery**: nothing animates while backgrounded or screen-off.

---

## 10. Accessibility

- **Targets**: 48 dp minimum, 56 dp for primary actions.
- **Contrast**: AA for all text; the semantic pairs above are the approved combinations. mute is
  darkened; positive and warning are never small text.
- **TalkBack**: the cockpit card is one node — "Forerunner 165, connected, 82% battery". State
  changes announce via liveRegion polite: "Ready to ride."
- **Dynamic type** to 200%: no fixed-height text containers; rows grow; the tab bar switches to
  icon-only labels above 150%, which is Material's own behaviour and is adopted deliberately.
- **Colour independence**: every status has a word.
- **Focus**: logical order, visible 2 dp ring, no traps; sheets dismiss with back.
- **Localisation-ready**: all strings in strings.xml, no concatenation, plurals via plurals. The
  watch already parses notifications in 17 languages; the UI ships English first.

---

## 11. Voice

Rules: second person, present tense, no exclamation marks, numbers instead of adjectives, say what
happens then what to do. The app already has this voice — the redesign removes the jokes that do
not survive translation.

| Instead of | Write |
|---|---|
| "Oops! Something went wrong." | "Google rejected this key." |
| "Almost out of trial days!" | "2 days left." |
| "Enable notification access to unlock the full experience" | "Without this, the watch gets no turns." |
| "Successfully saved!" | "Saved." |
| "Are you sure you want to withdraw consent?" | "Withdraw consent? Map images, turns and the route line stop until you agree again." |

---

## 12. Play Store readiness

Publishing is a product constraint, not a checklist after the fact. Four things change the design.

### 12.1 Billing — the one that can block launch

The unlock is sold on the web today (Razorpay in India, PayPal elsewhere). Google Play's payments
policy requires **Google Play Billing for digital content sold inside the app**. If the Play build
sells the unlock, the Unlock screen must use Play Billing (library 7 or newer), with a one-time
product, a restore path, and server-side purchase verification.

Practical plan:

1. Keep the website checkout for web sales; that is allowed.
2. In the Play build, sell through Play Billing — the Unlock screen (mockup 11) is designed for it
   and does not depend on the web flow.
3. Do **not** put a "cheaper on our site" link in the app. External offers are a separate
   programme with eligibility rules; confirm against the current policy text before relying on it.
4. The trial stays as it is (enforced by the watch), but copy must say "one-time", not
   "subscription".

### 12.2 Permissions

| Permission | Play treatment | Design requirement |
|---|---|---|
| BIND_NOTIFICATION_LISTENER_SERVICE | Allowed, reviewed; high-trust | Dedicated explainer with the exact system path (screen 3); never requested cold |
| POST_NOTIFICATIONS | Runtime, Android 13+ | Asked in context (trial reminders), not at launch |
| REQUEST_IGNORE_BATTERY_OPTIMIZATIONS | Restricted; needs justification | Prefer the settings route if review pushes back; the UI works either way |
| FOREGROUND_SERVICE (+ data sync) | Declared with type | Nothing user-facing |
| Location (if the phone reads it) | Data Safety declaration | The privacy screen must state it plainly |

### 12.3 Data safety

What must be declared, based on what the code does today:

- **Location** — processed on device; shared with Google Maps Platform under the user's own key.
- **App info and performance** — crash logs and diagnostics via Firebase Crashlytics and
  Performance; encrypted in transit; not used for advertising.
- **No** personal info, contacts or messages. The notification listener reads Google Maps
  navigation only, and the listing should say so.
- No account is created, so no account-deletion route is required; "withdraw consent" is the
  data-deletion path and must exist in-app.

### 12.4 Assets and listing

| Asset | Spec | Status |
|---|---|---|
| App icon | 512x512 PNG, 32-bit; adaptive plus monochrome | **To design** — see below |
| Feature graphic | 1024x500 | To do |
| Phone screenshots | 4 to 8, 9:16, at least 1080 px wide | From these mockups |
| 7 and 10 inch tablet shots | optional but recommended | Not planned for v1 |
| Short description | 80 characters max | "Turns and a map on your Garmin, from Google Maps on your phone." |
| Full description | 4000 characters max | Rewrite of store/description.txt |
| Privacy policy URL | required | navmap.download/privacy.html exists |
| Category | Maps & Navigation (alt: Tools) | Decide by keyword research |
| Content rating | Everyone | No ads, no restricted goods |

**Naming.** The product people pay for is *NavMap*; *NavBridge* is plumbing. Ship on Play as
**NavMap** with the package id unchanged (com.cubevg.navbridge) so existing installs update. Do not
put "Google Maps" or "Garmin" in the app title; use them factually in the description with the
existing non-affiliation line.

**Icon.** The current mark is a tick in a rounded square — it reads "checklist". A navigation
product on a home screen needs a mark that says "going somewhere": a route line turning into an
arrow, ink on lime or lime on ink. No map pin: it is the most clichéd shape in the category.

### 12.5 Technical gates

AAB, 64-bit, targetSdk 36 (already), Play App Signing enrolled, real keystore (the current build
falls back to the debug key), minify enabled in release, a baseline profile, strict
network security config (all traffic HTTPS), and lint clean at error level.

---

## 13. Build plan

Compose is the right host for this design: the component set is state-driven, transitions are
explicit, and previews make design review cheap. Business logic is already isolated in **:core**
(pure Kotlin, well tested) — do not touch it.

### Structure

    :core      unchanged: parsing, protocol, codec, distance
    :design    tokens, type, 16 components, previews, screenshot tests
    :app       MainActivity → Compose host, NavHost, ViewModels
               feature/onboarding, feature/ride, feature/watch, feature/setup, feature/you

The render() loop of nine findViewById clusters becomes one StateFlow of UiState; UiState is the
readiness machine of §2 plus watch, trial and session data.

### Phases

| Phase | Scope | Exit criteria | Estimate |
|---|---|---|---|
| 0 | Sign-off, tokens, icon, component gallery | Gallery matches mockups; contrast and a11y pass | 3–4 d |
| 1 | Shell: four tabs, navigation, empty screens, UiState | Tabs navigate; state machine unit-tested | 4 d |
| 2 | Onboarding, eight steps, permission returns | Fresh install to first successful demo ride, no dead ends | 5 d |
| 3 | Ride (four states), Watch, Setup plus step screens | Every state reachable behind a debug switch | 6 d |
| 4 | You, Unlock plus Play Billing, Help, Privacy, Developer | Purchase tested on the internal testing track | 5 d |
| 5 | Play assets, policy forms, listing copy, screenshots | Internal to closed to production review passed | 4 d |
| 6 | Hardening: battery, Doze, OEM quirks, RTL, 200% text | Device matrix green | 4 d |

About 5 to 6 weeks for one developer, about 3 weeks for two (phases 2 to 4 parallelise; 0 and 1 do
not). Estimates assume the existing logic is reused as-is and no new watch protocol work.

### Definition of done, per screen

- Matches the mockup at 360x740 and 412x915, light and dark.
- Every state implemented (loading, empty, error, success) — not just the happy path.
- TalkBack pass, 200% text pass, reduced-motion pass.
- Screenshot test committed; no hardcoded strings.

---

## 14. How we will know it works

| Metric | Today | Target |
|---|---|---|
| Fresh install to first successful turn | unknown, likely under 50% | 70% or better |
| Launch to a correct answer | — | under 2 s |
| Setup completion (4 of 4) | unknown | 80% of week-one users |
| Support contacts per 100 installs | unknown | under 2 |
| Trial to paid (Play installs) | n/a | 8% or better |
| Crash-free sessions | — | 99.5% or better |
| Store rating | — | 4.5 or better |

Instrument anonymous funnel events only (step shown, step completed, blocker hit). No location, no
trip data. That constraint is the brand.

---

## 15. What we are deliberately not building

- **A map in the app.** The watch is the display; a phone map would be a second product.
- **Trip history.** Privacy is a feature, not a policy page.
- **Accounts or cloud sync.** Pairing is local; a login adds GDPR surface for no benefit.
- **Ads, upsells, tiers.** One purchase, once.
- **A car-mode dashboard.** Driving use is out of scope and invites policy review.
- **Multi-watch support** in v1 — one watch per phone, stated plainly.

---

## 16. Decisions I need from you

1. **Name**: ship as *NavMap* (recommended) or keep *NavBridge*?
2. **Billing**: Play Billing in the Play build (recommended), or keep the Play build free and sell
   only on the web? This changes screen 18 and the review risk.
3. **Battery permission**: keep the direct REQUEST_IGNORE_BATTERY_OPTIMIZATIONS intent, or route
   users through settings to reduce review friction?
4. **Tablet support**: design 7 and 10 inch from the start, or phone-only for v1?
5. **Dark mode**: build it in v1 (the mockups show it on Live and Unlock), or light-only?

Everything else here is implementation detail and can be decided in build tickets.
