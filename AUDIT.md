# Dead code and technical debt audit

Written 2026-12-12, against 5b9911a. Method: Android lint (authoritative for resources), call-site
greps for every public function, dependency-to-usage check, plus a manual read of the areas lint
cannot see (Watch, Worker, scripts).

Scope: 48 Kotlin files, 5 Monkey C files, 11 Worker files, 2 setup scripts, ~16.8k tracked lines.

**Verified and deliberately NOT removed** — recorded here so nobody deletes them later:

| Thing | Why it stays |
|---|---|
| tools/navcodec.py + NavCodec.kt + navcodec-vectors.py | Python is the spec, Kotlin is the port, the vectors are the oracle. NavCodecTest consumes vectors.json. Removing either side deletes the test. |
| core/MapsNotification.kt | The filename matches no class; it defines RawNotification, NavInfo and MapsNotificationParser, used in five places. |
| keyDialogOpen | Read as a re-entry guard at MainActivity.kt:321. |
| CreditProbe (app) / CreditStrip (core) | Complementary: one fetches, the other measures pixels. Not a duplicate. |
| NavServer.kt | Thin wrapper over core LoopbackServer; the split is deliberate and tested. |

---

## Summary

| # | Finding | Kind | Size | Risk | Priority |
|---|---|---|---|---|---|
| 1 | firebase-perf: no code references, but self-initialising | dependency | ~500 KB APK, 1 startup hook | telemetry decision | P1 |
| 2 | 4 dead MapsKeyTest URL helpers | dead code | 4 lines | low | P0 |
| 3 | NavSession.setPhoneOrigin unused | dead code | 6 lines | low | P0 |
| 4 | DebugLog.record(Throwable) unused | dead code | 12 lines | low | P0 |
| 5 | 25 unused resources from the pre-Wise palette | dead resources | 25 entries | low | P0 |
| 6 | Two key-entry UIs for one job | duplication | ~120 lines | medium | P1 |
| 7 | setup.sh + setup.ps1 superseded and broken | legacy | 2,432 lines | medium | P1 |
| 8 | Per-second PackageManager calls in render() | redundant work | 2 IPC per tick | low | P1 |
| 9 | NavSession.kt: 869 lines, four responsibilities | complexity | 869 lines | high | P2 |
| 10 | MainActivity.kt: 799 lines | complexity | 799 lines | high | P2 |
| 11 | docs/design/verify published on the site | abandoned files | 10 PNG | low | P1 |
| 12 | 20 hardcoded strings, 23 UseKtx hints | debt | — | low | P2 |

---

## 1. Dead code

### 1.1 firebase-perf — unused dependency

Where: android/app/build.gradle.kts (plugin and implementation, via the BOM).

Why unnecessary: no reference to FirebasePerformance, trace( or perf anywhere in the source. Only
Crashlytics is used.

Important nuance: "unused in code" is not the same as "inactive". The firebase-perf Gradle plugin
adds a ContentProvider that initialises the SDK by itself, so it is probably collecting automatic app
start and network traces today even though nothing references it.

Impact: removes a library and its auto-installed initializer from every cold start; expect a few
hundred KB of APK and one less startup hook. Also removes one Data Safety line.

Risk: you would stop receiving automatic performance traces. That is a telemetry decision, not a
dead-code one. If nobody looks at the perf dashboard, remove it; if you do, keep it and say so in the
README.

Plan: decide first. If removing: drop the plugin line and the implementation line, rebuild, confirm
Crashlytics still fires.

### 1.2 MapsKeyTest URL helpers

Where: MapsKeyTest.kt:59-62 — credentialsUrl(), billingUrl(), staticApiUrl(), routesApiUrl().

Why unnecessary: zero call sites. They expose constants the object already uses internally.

Impact: 4 functions.

Risk: a future help screen may want them; re-adding is one line.

Plan: delete, or make private if a help screen is planned.

### 1.3 NavSession.setPhoneOrigin

Where: NavSession.kt:703.

Why unnecessary: no callers. Location arrives through onWatchPosition and the navigation path.

Impact: 6 lines.

Risk: low. Nothing reflects into it.

Plan: delete.

### 1.4 DebugLog.record(Throwable, String?)

Where: DebugLog.kt:33.

Why unnecessary: no callers; entries are written through log().

Impact: 12 lines.

Risk: consider wiring it into the crash handler instead of deleting, if uncaught exceptions should
be logged. That is a feature decision, not dead code.

Plan: delete, or wire it up. Do not leave it unused.

---

## 2. Duplicate logic

### 2.1 Two key-entry UIs

Where: the inline editor on the Setup tab (activity_main.xml, key_editor and key_saved) and
showApiKeyDialog() at MainActivity.kt:315-440, opened by "HD maps and test".

Why consolidate: both accept a key, validate with the same Prefs.looksLikeMapsKey, save with the same
saveKey(), and offer the same test. Users meet two screens for one job — exactly the confusion the
0.18 key work set out to remove.

Impact: removes dialog_api_key.xml, ~120 lines of Kotlin, and one of the two places that can write a
key.

Risk: the dialog also carries the test call and the fix-a-key deep link. Those must move into the
inline flow first, or the fix path is lost.

Plan: make the inline editor own add, change, test and remove. Test already exists on the saved
panel as key_test, so the dialog can become a thin test-only view or disappear.

### 2.2 Two setup paths

Where: setup.sh (1,313 lines) and setup.ps1 (1,119 lines) versus tools/build-watch.sh,
tools/build-phone.sh, tools/check-signing-key.sh.

Why: the scripts predate the current release flow and, per the README, their default download flow
does not work with the current release.

Impact: 2,432 lines — the largest single deletion available.

Risk: docs/DEVELOPING.md still points at them, and the scripts encode adb steps the docs only
describe in prose.

Plan: move both to legacy/ with a note, or delete after porting the adb steps into
docs/DEVELOPING.md. Do not delete before the doc is updated.

---

## 3. Unused UI components and resources

Android lint (:app:lintDebug) is authoritative here. 25 entries, all safe:

| Kind | Resources |
|---|---|
| colours (18) | wise_lime_active, wise_ink_deep, wise_mute, wise_positive, wise_warning, wise_warning_bg, wise_negative, color_ink, color_charcoal, color_canvas_white, color_cream_wash, color_ash, color_stone, color_pearl, color_phoenix_orange, color_nav_blue, color_nav_blue_dark, card_stroke_light |
| drawables (2) | ic_app_icon_badge, ic_stop_24dp |
| strings (4) | maps_key_title, maps_key_setup_detail, how_to_get_key, log |
| styles (1) | Widget.NavBridge.Button.Tonal |

Why: the 18 colours are the pre-Wise palette, kept as aliases during the theme swap and now
unreferenced. The tonal button style was defined but every button uses the Material style plus theme
colours.

Impact: no runtime effect; removes the ambiguity of two palettes in one file.

Risk: keep step_done, step_todo and step_optional — they are read from Kotlin.

Plan: delete, rebuild, confirm nothing resolves at runtime (lint already proves nothing does).

---

## 4. Overly complex implementations

### 4.1 NavSession.kt — 869 lines, four jobs

Mixed responsibilities: navigation lifecycle (onNav, begin, finish), the watch link
(onWatchConnected, onPoll, pump, onSent), route acquisition (setDestination, requestRoute, onReroute)
and off-route detection (checkOffRoute, onWatchPosition).

Impact of splitting: three files of roughly 300 lines, each testable. Route logic needs no Android
context, so it can move to :core and be unit-tested like the rest.

Risk: high. This is the app's heart, stateful, with timing rules (POLL_GONE_MS, STARTUP_QUIET_MS).
A behaviour-preserving split needs the manual ride tests repeated after each step.

Plan: two steps, no behaviour change. (1) Extract RouteController behind the same public surface.
(2) Extract WatchLink for open, close and poll bookkeeping.

### 4.2 MainActivity.kt — 799 lines

Mixes the tab shell, four renderers, two dialogs, admin-mode tap counting, the consent flow and
Crashlytics keys. The renderers are pure view updates.

Plan: introduce a UiState and move the render functions into one renderer. Do not move business
logic.

---

## 5. Redundant calls

### 5.1 Per-second PackageManager queries in render()

Where: MainActivity.kt:492 getEnabledListenerPackages(), and :501 isInstalled(garminConnect), both
inside render(), which the tick calls every second while navigating.

Why redundant: package install state and notification-access state change on user action, not once a
second. Both are binder calls.

Impact: two IPC round trips per second during a ride, on battery-sensitive work.

Risk: staleness. Cache with invalidation onResume and after each settings Intent — the only moments
they can change.

Plan: cache both in fields, recompute on onResume and on the existing refresh action.

### 5.2 No database

There is no database in this project. Nothing to consolidate.

---

## 6. Legacy and abandoned files

| Item | State | Action |
|---|---|---|
| docs/design/verify/ (10 PNG) | emulator screenshots; the screen tests redraw every state on each CI run (artifact "screens") | removed |
| docs/design/ (6.9 MB) | mockups and renders | decide: keep public or move out of docs/ |
| PLAN.md | last rewritten 2026-11-07, predates 0.18 and 0.19 | fold into README or delete |
| NavMap.iq, NavMap.prg, NavBridge.apk, dist/, .jdk17 (310 MB), android/.gradle | local artefacts, gitignored | make clean, or leave; they only confuse a read of the tree |
| store/ assets | Connect IQ listing, still in use | keep |

---

## 7. Technical debt worth paying

1. Hardcoded text (20 warnings): all user-facing strings in layouts. Blocks translation; the watch
   already parses 17 languages.
2. UseKtx (23 hints): mechanical, free maintainability.
3. StaticFieldLeak (3): CiqBridge holds an Application context in a static. Benign today, still
   worth a comment or a WeakReference so the warning does not become background noise.
4. DataExtractionRules missing: allowBackup is deprecated on 12+; add a rules file.
5. ObsoleteSdkInt: one SDK_INT check is dead because minSdk is 26.
6. ExportedContentProvider (SetupProvider): intentional (adb only, UID-guarded). Add a
   tools:ignore with the reason instead of leaving a warning.

---

## Execution plan

**P0 — today, no behaviour change** (about 30 minutes): delete the four dead functions; delete the
25 unused resources; rebuild; run tools/build-phone.sh (which runs :core:test) and launch once.

**P1 — this week** (about half a day): decide on firebase-perf; cache the two per-second
PackageManager reads; consolidate key entry into one screen; move docs/design out of docs/; update
DEVELOPING.md and retire the setup scripts.

**P2 — next** (days, needs ride testing): split NavSession; introduce UiState in MainActivity;
string extraction.

Nothing in P0 or P1 changes what the app does. P2 does, structurally, and that is where the
regression risk lives.
