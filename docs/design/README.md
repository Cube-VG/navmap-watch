# App design assets

Source of truth for the Android app design described in [PLAN-APP.md](../../PLAN-APP.md).

- `app-mockups.html` — all fifteen screens, one file, self-contained (fonts in `fonts/`).
  Open it in a browser; each phone is 390 x 844 CSS px, the same as a Pixel 8 viewport.
- `navmap-app-screens.png` — a contact sheet of every screen (rendered at 1.5x).
- `renders/` — one PNG per screen at 2x, for store screenshots and design review.
- `fonts/` — Inter and Manrope, latin + latin-ext subsets (OFL), bundled so the file works offline.

## Editing

Edit `app-mockups.html` and re-render. Tokens live in the `:root` block at the top; every screen
is composed from the same primitives, so a token change moves the whole set.

    # one screen
    chrome --headless=new --hide-scrollbars --force-device-scale-factor=2 \
      --window-size=390,844 --screenshot=renders/04-ready.png \
      "file://$PWD/app-mockups.html#s4"

    # the contact sheet
    chrome --headless=new --hide-scrollbars --force-device-scale-factor=1.5 \
      --window-size=1362,4130 --screenshot=navmap-app-screens.png \
      "file://$PWD/app-mockups.html"

The trailing hash selects a single screen (`#s1` to `#s12`); with no hash the whole grid renders.

## What is not here yet

App icon, feature graphic, and store screenshots with device frames. Those come in phase 5 of the
plan, after the icon direction is chosen.
