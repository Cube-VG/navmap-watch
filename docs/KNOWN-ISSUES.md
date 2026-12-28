# Known limitations at launch

Things that are true today and will stay true unless someone does the work. Written down so support answers are
consistent and nobody discovers them from a one-star review.

## 1. The seven-day trial resets if the app is reinstalled

The trial clock lives in the app's own storage (`getTrialDaysRemaining()` in `watch/source/NavMapApp.mc`), because
Garmin gives developers no server-side clock for trials. It starts on the first navigation, not the first launch.
Uninstalling NavMap clears that storage, so reinstalling starts another seven days. NavBridge keeps the end date it
was told and shows the trial card and reminders, but Garmin still lets a reset watch run the app.

**Mitigation:** none, short of writing the start date somewhere Garmin controls. Accept it: it costs a determined
person a reinstall, and fighting it would mean a backend and a licence check.

## 2. Someone can be charged twice

Each press of **Unlock** in the Connect IQ Store arrives with a *new* `appUnlockRequestId`, and the unlock service has
no way to recognise the same person. If Garmin shows Unlock again to someone who already bought it, they can pay
again.

**Mitigation:** Garmin normally hides Unlock once the app is owned, so this should be rare. Refund the duplicate in
Razorpay when it happens.

## 3. A refund does not revoke the unlock

Garmin holds the unlock against the account, and the service has no switch to take it back. A refunded customer keeps
working software.

**Mitigation:** stated plainly in `docs/refunds.html`. Refunds are given in good faith, and repeated requests can be
declined.

## 4. On an iPhone, NavMap doesn't follow Google Maps' own navigation

iOS does not let any app read another app's notifications, so a navigation running in Google Maps on an iPhone can't be
shown on the watch. NavMap gets its own route from Google instead and the watch follows it (`bridge/`, `watch/source/Trip.mc`).
After a wrong turn the two can choose different roads.

iOS may also put Garmin Connect to sleep, and then the watch's requests get no further than the phone (error -104). Turns
go on, because the watch has the route; map pictures and new routes wait until Garmin Connect is opened.

**Mitigation:** the site says both. The watch says "Open Garmin Connect" when that is the reason.

## 5. A fresh build machine needs all 19 device files

`tools/build-watch.sh --package` exports one `.iq` covering every product in the manifest, and `monkeyc` fails if any
of them is missing:

```
ERROR: Device ids 'fr265s', 'd2mach1', 'venu3s', … are not recognized.
```

This machine now has all 19 official profiles and has built the 0.17 package. A new build machine still needs every
watch listed in `watch/manifest.xml` installed before a `--package` build.

## 6. A store build is refused unless the unlock URL answers

`build-watch.sh --publish/--package` checks that `<iq:unlockURL>` actually responds. A `404` or a dead connection
stops the build, because uploading it would lock every buyer out on day 8.

**Mitigation:** deploy the unlock service first; `NAVBRIDGE_SKIP_UNLOCK_CHECK=1` overrides when you know what you are
doing (an offline build, say).
