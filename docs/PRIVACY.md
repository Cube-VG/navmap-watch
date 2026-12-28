# Privacy Policy and Terms for NavMap and NavBridge

Last updated: December 2026

NavMap (the Connect IQ watch app) and NavBridge (the Android companion app) provide turn-by-turn guidance and map display on supported Garmin AMOLED smartwatches using Google Maps navigation notifications from your Android device, or, with an iPhone (beta), a route from Google.

## 1. Privacy and Data Handling

- **Your Location Data**: NavBridge asks for your express, prior, revocable consent before obtaining or transmitting your location coordinates. Location data is ephemeral and used solely to fetch static map images and route lines for your current navigation session.
- **What Leaves Your Phone**: Only the following.
  - *Map pictures.* The watch sends its position to Google Maps Platform (Maps Static API) to get map pictures, using your own Google Cloud API key. Garmin Connect on your phone fetches them for the watch, possibly through Garmin's servers. NavBridge itself also asks the same API for a map picture of your area now and then, to measure Google's map credit line.
  - *Route line.* When you start with **Navigate with NavMap**, NavBridge follows the Google Maps link you shared and sends your start and destination to Google's Routes API, using your own key. If you leave the route, it asks again from the watch's position.
  - *Key test.* When you test your key in NavBridge, it makes one Maps Static API request and one Routes API request with that key.
  - *Phone-to-watch messages* travel through Garmin Connect.
  - *Crash reports* go to Google Firebase Crashlytics (see below).

  Apart from these, NavBridge does not send your location, routes, destinations, or navigation history to any server, and never to NavMap's developers. There is no analytics.
- **No Tracking or History**: NavBridge and NavMap do not store or track where you have been. No route history or location log is recorded on your device or externally.
- **Crash Reports**: If NavBridge crashes, it sends a crash report to Google Firebase Crashlytics. Google (Firebase) processes these reports for us. A report contains the stack trace, the device model, the Android version, the NavBridge version and a random id for this install (it is not your name, phone number or Google account, and it changes if you reinstall). Nothing else is attached: no log text, no destinations, no street names and no Google Maps key. Only real crashes are reported. NavBridge has no analytics and no performance monitoring.
- **Revocation**: You can withdraw your consent at any time inside NavBridge by opening the app and tapping **Withdraw consent** under *Privacy and terms*. NavBridge immediately clears all stored coordinates from memory, and the watch forgets your key and active route line.
- **iPhone (beta)**: There is no NavBridge on an iPhone, so our own server, which runs on Cloudflare, does its work.
  - *What it receives.* The place you share, and your watch's position while it waits for a place and when it needs a new route. It sends both to Google's Routes API with your own key.
  - *What it keeps.* Your Google Maps key (encrypted), the pairing, your way of travel and your language, until you disconnect. The destination and route are deleted when you arrive or stop, and after 12 hours at the latest. Your position is held in memory only: it is never stored or logged.
  - *Wrong pairing codes* are counted per internet address for 10 minutes, to stop guessing.
  - *Withdrawing consent.* **Disconnect and delete** on [navmap.download/iphone](https://navmap.download/iphone) deletes all of it at once.

## 2. Permissions

- **Notification Access**: NavBridge requires notification listener access solely to read turn directions, distances, and ETAs from Google Maps' active navigation notification. No other app notifications are read or processed.
- **Location Permission (Optional)**: If granted, phone location is used only to determine the starting point when sharing a destination directly to NavBridge. Otherwise, the watch's onboard GPS position is used.

## 3. Payment and Checkout Records

The one-time NavMap unlock is paid on our checkout page, which runs on Cloudflare. It picks the payment provider from the country Cloudflare reports for your connection: in India you pay ₹199 through Razorpay; everywhere else you pay US$1.99 through PayPal. Your card, UPI or PayPal details go to that provider, not to us.

We keep a record of each checkout for 90 days after it was last updated, so that we can answer "I paid but it did not unlock" questions. It is then deleted automatically. The record holds Garmin's unlock request id and callback address, the amount, currency and country, the payment provider's order and payment ids, whether the unlock went through, and the times. Razorpay and PayPal keep their own payment records under their own privacy policies.

## 4. Third-Party Services and Terms

NavMap incorporates features and content from Google Maps Platform. Your use of NavMap and NavBridge is subject to:
- [Google Maps End User Additional Terms of Service](https://maps.google.com/help/terms_maps/)
- [Google Privacy Policy](https://policies.google.com/privacy)

## 5. Safety Disclaimer

Always exercise caution and prioritize road safety. NavMap is designed for quick glances; do not interact with or touch the watch or phone while operating a vehicle, bicycle, or motorcycle. Comply with all local traffic laws and regulations regarding electronic devices.

## 6. Independence and Trademarks

NavMap and NavBridge are independent projects. Their code is source-available under the PolyForm Noncommercial License 1.0.0; it is not open source. They are not made by, affiliated with, sponsored by, or endorsed by Google LLC or Garmin Ltd.
- Google Maps and Android are trademarks of Google LLC.
- Garmin and Forerunner are trademarks of Garmin Ltd. or its subsidiaries.
