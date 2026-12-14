# Setting up NavMap by hand

For a guided overview, see the [website setup guide](https://navmap.download/setup.html). This page contains the detailed manual instructions. You need the same things as the [README](../README.md) lists.

## 1. Download the two apps
- Download `NavBridge.apk`, the free phone app, from [the latest release](https://github.com/Cube-VG/navmap-watch/releases/latest).
- Install NavMap from the [Connect IQ Store](https://apps.garmin.com/apps/f18fe040-5bb7-41a0-afb0-f61edf418dab).
- Developers can instead [build the watch app from source](DEVELOPING.md) for their supported device. Precompiled `.prg` and `.iq` watch packages are not offered in the public release.

## 2. Make a Google Maps key (Optional)
Turn arrows, road names, and vibration alerts work immediately without any key. The key is only required if you want visual map pictures and the blue route line from Google. Google gives **10,000 free Static Maps images a month**; a billing account with a card is required for verification, and normal personal use usually stays inside the free tier.

1. [Open Google Cloud Credentials](https://console.cloud.google.com/google/maps-apis/credentials).
2. Click **Create credentials → API key**.
3. Enable **Maps Static API** (for map pictures) and **Routes API** (for route lines).
4. Copy the key (starts with `AIza`). When you switch to NavBridge, it detects the key from your clipboard and offers to save it with one tap.
5. In NavBridge, open **HD maps & test**, paste the key, and tap **Test key**. It checks the same Static Maps and Routes API calls the app uses and tells you exactly what to fix: billing, an API that isn’t enabled, or a key restriction.

## 3. Put NavMap on the watch
Install it from the [Connect IQ Store](https://apps.garmin.com/apps/f18fe040-5bb7-41a0-afb0-f61edf418dab). The USB instructions below are for a watch package you built yourself for your device.

1. Plug the watch into the computer with its charging cable. On Windows and Linux it shows up like a phone or a USB stick. On a Mac you need [OpenMTP](https://openmtp.ganeshrvel.com/) to open it.
2. Copy the `.prg` file into the watch's **GARMIN** folder, then into **Apps**. If a NavMap file is there already, give the new file the same name so it replaces the old one (`tools/build-watch.sh` names it `NavMap.prg`). The watch takes a NavMap under a new name for a new app that must pair again, so delete any other NavMap file.
3. Unplug the watch. NavMap is now in the watch's list of activities and apps (press **START** on the watch face).

## 4. Install NavBridge
1. Copy `NavBridge.apk` to the phone, or download it on the phone, and open it.
2. If Android asks, allow your browser or Files app to **install unknown apps**.
3. If Play Protect warns about an unknown developer, tap **More details → Install anyway**.

## 5. Set up NavBridge
Open NavBridge. It first shows **Before you start**: what NavBridge does with your location, and that Google's terms apply to the map and route line. Read it and tap **Agree**. Until you do, NavMap shows no map or turns.

Open **HD maps & test**, paste your key and tap **Test key**. It checks the two Google calls the app uses and shows exactly what to fix if something is missing.

The **Setup** card shows only what is still missing; completed steps disappear.

| Step | Why |
|---|---|
| **Google Maps terms and your location** | Your OK from **Before you start**, if you tapped **Not now** there: tap **Read**. You can withdraw it any time under **Privacy and terms**. |
| **Notification access** | Lets NavBridge read Google Maps' turn-by-turn notification. |
| **"Restricted setting"?** | Android 13 and later block this switch for every app installed from a file. Tap **OK** and go back to NavBridge: it then offers **Open App info**. There, tap **⋮ → Allow restricted settings** and confirm, come back, and turn on notification access again. Android only shows that menu item after it has refused the switch once. (A Play Store install doesn't need this.) |
| **Notifications** | For the trial reminder and when the watch needs a button press. |

During a ride NavBridge shows a "Sending turns to your watch" notification, which keeps it running with the screen off, so you don't need to set its battery use to **Unrestricted**. The notification goes by itself a few minutes after navigation ends; between rides nothing of NavBridge runs except Android's notification access. If the watch keeps disconnecting, check **Garmin Connect → App info → Battery** instead. NavBridge doesn't ask for your location.

Under **I travel by**, pick Auto (default), Car, Motorbike, Bicycle or Walking. Auto mode automatically synchronizes with your navigation mode in Google Maps.

## 6. Pair the watch, then test
1. With NavBridge open on the phone, open NavMap on the watch. Within a few seconds NavBridge's **Watch** card says "Paired with NavMap", and NavBridge hands the watch your key. From then on NavBridge answers only this watch. The trial starts on your first navigation, not on install; NavBridge shows the days left and reminds you at 2 days and 1 day.
2. Tap **Simulate navigation**. If NavMap isn't open, the watch asks to open it: press **START**. A demo ride appears with turn arrows, distances and an arrival time, through the same path as real Google Maps navigation. The map and the blue route line appear once the watch has GPS, by a window or outside.

## 7. Ride
- **Turns only:** start navigation in Google Maps as usual. The watch asks to open NavMap. Press **START** once and the turns appear.
- **Turns and the blue route line:** in Google Maps, open the destination, tap **Share** and pick **Navigate with NavMap**. NavBridge works out the route and starts Google Maps navigation for you. If you take another way, NavBridge draws a new line from where you are once you've been 60 m off the old one for 8 seconds.
- **For rides longer than 2 minutes:** first open NavMap on the watch yourself (press **START** on the watch face and pick NavMap). When it says "Waiting for Google Maps", start navigating. Opened from the watch's app list, it stays open; the phone's "Open NavMap?" prompt is only a shortcut and Garmin can close that launch. If the screen goes dark with just a turn arrow, it is dimmed — press a button. If it returns to the watch face, open NavMap from the app list.

Tap "Google" (or "Google Maps" in the store build), or press **START**, to see the map data credits for 5 seconds.

The watch buzzes twice before each turn, timed by your speed: one long buzz about 25 seconds before, and three short ones about 6 seconds before, when the turn banner turns blue. It lights up with each buzz and stays lit for the last 120 m before a turn. In between, the screen dims to the next turn's arrow and distance; raise your wrist or press a button to see the map. When you arrive it shows "Arrived" and closes.

The map can't stay on all the time: Garmin lets a Connect IQ app hold the screen bright for only about a minute, and the dimmed screen may light only a tenth of its pixels, too few for a map. Garmin's own apps don't have these limits.

For the longest bright screen, on the watch hold **Up → System → Display**, and in both **General Use** and **During Activity** set **Timeout** to the longest value, turn **Gesture** on, and leave **Always On Display** on.

## Troubleshooting
First check that NavBridge's Setup items are complete and Garmin Connect is connected to the watch. The older scripts' default download flow expects watch files that are no longer in the current release; use the manual or source-build instructions above.

- **Nothing on the watch:**
  1. Open NavBridge and check that every Setup step is green.
  2. Check that the **Watch** card shows the watch as connected and says "Paired with NavMap".
  3. Check that the **Log** has a line for the Google Maps notification.
- **"Press the button on the watch":** Garmin always asks before opening an app on the watch, so one press is the minimum.
- **NavMap closes after a few minutes:** the watch closes NavMap about 2 minutes after the last button press when the phone's prompt opened it. NavBridge asks the watch to open it again: press **START**. To avoid it, open NavMap from the watch's list before you start navigating. If it closes the moment navigation starts, update NavBridge: before 0.11 it asked even when NavMap was open, and the watch closes an open NavMap when it shows that prompt. NavBridge's **Log** says how long NavMap ran and why it closed, after "NavMap closed".
- **"The watch didn't show the prompt":** the watch said no to a new "Open NavMap?", for example because it still shows an earlier one. Press **START** if it asks; otherwise tap **Try again** in NavBridge's notification, or open NavMap from the watch's app list.
- **Watch says "Waiting for GPS":** the map, the route line and your arrow need the watch's own GPS, which needs open sky. Indoors it may never find you; outside it takes from a few seconds to a couple of minutes. The phone's location isn't used.
- **Watch says "Open NavBridge to agree":** you haven't agreed in NavBridge yet, or withdrew. Open NavBridge, read **Before you start** and tap **Agree**, or tap **Read** on the first Setup line.
- **Watch says "No map key yet":** NavBridge hasn't given the watch your key. Check that the first Setup line is green and that NavBridge shows "Google Maps key: …" with the last 4 characters of yours, then keep NavMap open for a few seconds.
- **Watch says "Loading map" and no map comes:** check in the Google Cloud console that **Maps Static API** is enabled for the key's project and that billing is linked. The watch gets the pictures through Garmin Connect, so that must be connected too. When the phone has no internet, no map comes, but the turns and the route line still show, on the plain ground. Over the route line the watch then says "Loading map", or "No map: error" with the number of the last failure: 401 or 403 is Google refusing the key, a negative number is the watch, phone or internet connection.
- **Watch says "Open NavBridge to pair":** NavBridge is paired with another watch, or NavMap was set up again, for example copied to the watch under a new file name. With NavMap 0.13 and NavBridge 0.12 or later, opening NavBridge (or sharing a place to it) is enough: NavMap pairs by itself within a few seconds, because its hello through Garmin Connect vouches for it. Otherwise open NavBridge, tap **Pair again**, then open NavMap on the watch within 10 minutes. The Watch card counts these refusals as "N refused: not the paired watch".
- **Watch says "NavBridge not answering":** open NavBridge on the phone and check that it's running and up to date. Its Watch card should say "Answering NavMap on 127.0.0.1:18165", and "NavMap is open" while the watch fetches turns.
- **Watch says "Phone not connected":** the watch has lost Bluetooth to the phone; open Garmin Connect.
- **Watch says "Waiting for Google Maps":** all is well; it's waiting for you to start navigating in Google Maps.
- **No route line:** the route line needs the Share → **Navigate with NavMap** start, because Google Maps doesn't tell other apps the route. The key's project also needs the **Routes API** enabled.
- **"Couldn't open the shared link: Google didn't answer":** NavBridge couldn't follow the short link Google Maps shared, not even through Google's other servers, so the phone probably has no internet. Tap **Start** in Google Maps instead: the watch still shows the turns, without the route line. The **Log** says why, after "Couldn't read the shared link".
- **"App not installed" when installing NavBridge:** an older NavBridge, signed differently, is in the way. Uninstall it, then install again.
- **Reporting a bug:** tap **Copy** under Log and paste it into [a new issue](https://github.com/Cube-VG/navmap-watch/issues), with a photo of the watch. Read it first: it can show where you were going.
