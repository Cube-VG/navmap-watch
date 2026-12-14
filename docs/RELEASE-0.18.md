# NavMap / NavBridge 0.18 — signing, upload and manual checklist

Written 2026-12-07. The code changes are in `dist/navmap-0.18.patch`. **The real Garmin signing key is not on the
machine this patch was prepared on**, so a valid `NavMap-publish.iq` could not be produced here.

The old 11 Nov package is preserved as `dist/NavMap-publish-OLD-2026-11-11.iq` (SHA-256 `b1c226bf…c4a27`). It is
signed with the key it was built with, but it does **not** contain the new trial/HD-maps changes. Do not upload it as
the new version.

A build of the latest code signed with a throwaway key is at `dist/NavMap-publish-0.18-DEV-ONLY.iq`
(SHA-256 `a64aa4f3…8ead5`). It is for inspection/testing only: **not for store upload**. The generic
`dist/NavMap-publish.iq` is intentionally absent until the signing PC produces the real one.

## 0. What is new

- The seven-day trial starts on the **first navigation**, not the first launch.
- The watch shows a `TRIAL 3d` badge; NavBridge shows the trial card and posts 2-day, 1-day and ended reminders.
- The watch reports map errors; NavBridge explains a rejected Google key and offers a tested fix.
- HD maps setup is a guided wizard with a real Static Maps + Routes API test.
- NavBridge 0.17 runs a foreground service, so the battery setup steps are gone.
- Setup is notification access + notifications only (plus the Android 13 restricted-settings detour for sideloads).

## 1. Get the code onto the signing server

Use either:

```bash
# If you committed and pushed from the Mac:
git pull

# Or apply the prepared patch from the repository root:
git apply /path/to/navmap-0.18.patch
```

The patch is against commit `a441336`. It applies cleanly to a clean checkout of that commit.

## 2. Build the store package with the real key

The key must be the one the live app already uses:

```bash
test -f ~/.config/navmap/developer_key.der      # must exist
unset NAVBRIDGE_WATCH_KEY                         # never use a throwaway key
bash tools/build-watch.sh fr165 --publish --package
```

Output: `dist/NavMap-publish.iq`.

The script deliberately refuses to build a store package if `https://navmap.download/unlock` does not answer.
Do not set `NAVBRIDGE_SKIP_UNLOCK_CHECK=1` for the store build.

## 3. Verify before uploading

```bash
bash tools/verify-publish.sh dist/NavMap-publish.iq
```

It checks:

- `dev_key.pub` fingerprint: `baf1332d41172f4994b0432dd9085f42adaf113e510de2ce9dba87825c568ac4`
- `iq:trialMode enable="true"`
- `iq:unlockURL` = `https://navmap.download/unlock`
- all 31 device `.prg` files

If it says **DO NOT UPLOAD**, stop and fix the build.


## 3b. If Garmin says the developer key doesn't match

A `.iq` is signed when `monkeyc` builds it; there is no separate signing step. "Already signed" on another PC normally
means that PC is looking at an existing `dist/NavMap-publish.iq` (the 11 Nov file), or a sync/CI job restored it.
The build script always overwrites the output, so move the old file aside and run the build again.

Run this on the PC that holds the real key:

```bash
bash tools/check-signing-key.sh
```

It prints, without showing the private key:

- the private key file's SHA-256 (compare it with the store fingerprint you were shown);
- the public key fingerprint derived from that private key;
- the package's own public key and file SHA-256;
- whether the package is signed with that key;
- whether the package is the old 11 Nov code or the new build.

How to read it:

| Result | Meaning | What to do |
|---|---|---|
| A fingerprint `739d3201…` | That is the public key of the key retired on 2026-10-17. Store versions since 3 Nov are signed with `baf1332d…` | Build with `~/.config/navmap/developer_key.der` and compare the **public key** lines |
| `MATCH`, new code | The package is signed with the key on this PC | Upload it. If Garmin still says mismatch, the listing is bound to a **different** key |
| `MISMATCH` | The old or wrong package is in `dist/` | Move it aside, rebuild with the real key, run the checker again |
| Store binds a key you no longer have | No package signed with a new key can update this listing | Contact Garmin Developer Support with the app ID and both fingerprints; a new key cannot update the existing listing |

Force a clean rebuild:

```bash
mv dist/NavMap-publish.iq dist/NavMap-publish.old
unset NAVBRIDGE_WATCH_KEY
bash tools/build-watch.sh fr165 --publish --package
bash tools/check-signing-key.sh
bash tools/verify-publish.sh
```

The new package must **not** have SHA-256 `b1c226bfde323c743fc6e38f00c1eea55701e07ff32ebd9baa8004551b0c4a27`
(that is the 11 Nov build) and the checker must show the new trial/map-key strings.

## 4. Upload the watch package

1. Sign in at <https://apps-developer.garmin.com>.
2. Open **My Apps → NavMap** (`f18fe040-5bb7-41a0-afb0-f61edf418dab`).
3. Choose **Upload New Version** (the exact label may be “Add Version” / “Upload”).
4. Upload `dist/NavMap-publish.iq`.
5. Set the app version to **2.2** (the live version is 2.1).
6. Paste the What’s New from `store/whats-new.txt` (or the shorter list below).

What’s New, shorter version:

```text
- The seven-day trial now starts on your first navigation, not the first launch.
- A small trial badge shows the days left while navigating.
- Map key problems now show a clear message; NavBridge explains and tests the key.
```

7. Confirm the monetisation settings:
   - **Payment Required: Yes**
   - Trial enabled via the manifest’s `trialMode`
   - Support email: `support@navmap.download`
   - Privacy policy: `https://navmap.download/privacy.html`
   - Refund policy linked in the description: `https://navmap.download/refunds.html`
8. Check the description still says the app is **free for seven days, starting on the first navigation**, then
   ₹199 / US$1.99 once. `store/description.txt` has the current copy.
9. Submit for review.

The app is removed from the store while a monetisation/review change is pending, so do this when you can watch it.

## 5. Publish NavBridge 0.17

The web APK link is `https://github.com/Cube-VG/navmap-watch/releases/latest/download/NavBridge.apk`, so the release
asset must be named exactly `NavBridge.apk`.

Test build (debug-signed, fine for your own phone):

```bash
cd android
./gradlew :app:assembleDebug
# android/app/build/outputs/apk/debug/app-debug.apk
```

Release build (needs the Android keystore, which is not in the repo):

```bash
cd android
NAVBRIDGE_KEYSTORE=/path/to/navbridge.jks \
NAVBRIDGE_KEYSTORE_PASSWORD='…' \
NAVBRIDGE_KEY_ALIAS='navbridge' \
./gradlew :app:assembleRelease
```

Upload the release APK to a GitHub Release tagged `v0.17`, asset name `NavBridge.apk`. Update the release notes with
the new trial/HD-maps/service changes. A Play release can follow later; the app already hides the restricted-settings
step when it is installed from Play.

## 5b. Website

Push the same commit to `main`. The GitHub Actions Pages workflow deploys `docs/` to <https://navmap.download>.
The updated setup guide, homepage trial copy and store description go live with it. Check the deployed
`setup.html` and `index.html` after the workflow finishes.

## 6. Test after the store build is live

1. Install NavMap from the Connect IQ Store on a real watch.
2. Start Google Maps navigation; confirm the trial badge appears and the trial starts on that first navigation.
3. Open NavBridge; confirm the trial card shows the days left and the end date.
4. Enter a real Google Maps key in **HD maps & test**; confirm both Static Maps and Routes pass, and the watch
   receives map pictures.
5. Break the key deliberately (or use a restricted key) and confirm the watch says “Map key issue — open NavBridge”
   and NavBridge shows the fix.
6. Make one real **US$1.99 PayPal** purchase from outside India. Confirm capture → webhook → Garmin unlock → the
   trial card disappears.
7. Check the Worker logs for `garmin refused the unlock` and `rejected a webhook with a bad signature`.

## 7. What is still not built

- A bundled demo map image. It needs a licensed/pre-rendered Google map asset; using OSM or a watch screenshot would
  either change the look or be misleading. The key wizard covers the real map.
- The Play Store release. The code is ready for it; Play is a separate manual step.

## 8. If you want the .iq built on this Mac

Copy the real key to `~/.config/navmap/developer_key.der` (or set `NAVBRIDGE_WATCH_KEY` to its path) and run the
command in step 2. Until that file exists, any package built here is signed with a throwaway key and Garmin will
reject it as an update to the live app.
