# NAVLOG — Flight Planner

A browser-based VFR/IFR navigation log that replicates a paper flight-planner
layout and does the dead-reckoning math for you: wind correction angle, true
and magnetic heading, ground speed, ETE/ETA, and fuel burn — all interpolated
from your own aircraft's POH performance charts.

**⚠️ Training tool only.** This is built for flight-training use (e.g. working
navlogs for a checkride or cross-country planning practice). It is **not**
approved for actual flight navigation. Always cross-check performance numbers
against your POH and current weather/NOTAMs before flying.

## Features

- Editable navlog grid: wind, TAS, TC/WCA/TH/Var/MH/**CH**, altitude,
  checkpoints, VOR ident + auto-generated Morse code, route, distance, GS,
  ETE/ETA/ATE/ATA, fuel.
- VFR/IFR toggle (True Course vs Magnetic Course workflow).
- **Compass deviation card**, saved per aircraft profile (persists for that
  N-number): enter the 12 standard headings once, or photograph the card
  and let Claude digitize it. The navlog's **CH** column applies it to MH
  automatically.
- **Print** button — a print-optimized layout for producing a paper copy or
  PDF (e.g. via the iPad share sheet's "Print" → "Save to Files").
- App icon + iPad "Add to Home Screen" support (manifest + Apple touch icon)
  so it launches full-screen like a native app.
- Aircraft/POH **profiles**, saved in your browser:
  - Upload a photo of a cruise performance chart, climb chart, takeoff
    distance chart, or landing distance chart.
  - Claude's vision API reads the chart and digitizes it into a data table —
    review and correct it before saving.
  - The app then interpolates (bilinear/trilinear) across altitude, %power,
    temperature, and weight as appropriate for each chart type.
- Climb-leg handling: mark a leg as the climb segment and it blends
  climb-chart time/fuel/distance with the remaining cruise portion.
- Takeoff/landing performance calculator (weight + pressure altitude + temp).
- Auto-calculated Zero Fuel Weight, Takeoff Weight, and Landing Weight
  (from fuel burned across all legs).
- One-click wind/temperature lookup per leg (free public weather sources),
  always editable afterward.
- Save/load multiple navlogs, editable radio-contact list, block in/out times.

## Getting started

No build step — it's plain HTML/CSS/JS, and every file sits in one flat
folder (no subfolders) so it's simple to drop straight into a repo.

1. **Run locally:** open `index.html` in a browser, or serve the folder
   (`python3 -m http.server`) so `fetch()` calls work reliably.
2. **Deploy to GitHub Pages:**
   - Push all these files to a repo (root of the repo, or a docs/ folder —
     your choice, just keep them together).
   - Repo Settings → Pages → Deploy from branch → `main` / root.
   - Your app will be live at `https://<you>.github.io/<repo>/`.
3. **Add to iPad Home Screen:** open the deployed URL in Safari → Share →
   "Add to Home Screen." It'll use the app icon and launch full-screen.
4. **Add your Anthropic API key** (⚙ Settings) to enable chart digitization.
   Get one at [console.anthropic.com](https://console.anthropic.com/settings/keys).
   The key is stored only in your browser's `localStorage` and is sent only
   to `api.anthropic.com` when you click "Read Chart with AI."

## How data is stored

Everything (profiles, navlogs, your API key) lives in **browser
`localStorage`** — nothing is sent to a server you don't control, and nothing
syncs across devices/browsers. Clearing your browser data will erase it, so
export/back up important navlogs if needed (a JSON export button is a
natural next addition — see Roadmap).

Since there's no login system yet, anyone using the same browser/profile
shares the same saved data — fine for a single pilot or a shared classroom
computer, not a substitute for real multi-user accounts.

## Chart digitization notes

- Works best with clear, well-lit, non-glare photos of the chart, straight-on
  (not at an angle).
- The AI reads the chart's numbers into rows of
  `{ altitude, powerPct, tempC, tas, fuelFlow }` (cruise),
  `{ altitude, weight, tempC, timeMin, fuelUsed, distanceNm }` (climb), or
  `{ weight, altitude, tempC, groundRoll, distOver50ft }` (takeoff/landing).
- **Always review the digitized table** — it's editable in the modal before
  you save it, and you can hand-enter/correct any row.
- More rows = better interpolation. If a chart uses a grid of lines rather
  than a table, ask for/sample several grid intersections.

## Weather lookups

- **Airport coordinates + surface conditions:** aviationweather.gov (public,
  keyless FAA/NWS API).
- **Winds/temperature aloft at a checkpoint + altitude:** Open-Meteo's
  pressure-level forecast (public, keyless), mapped to the nearest standard
  pressure level for your requested altitude.
- Only works for identifiers aviationweather.gov can geocode (mainly
  airports). For pure VOR/intersection waypoints, enter wind/temp manually.
- Always treat looked-up values as a starting point — verify against a
  current weather briefing before any real flight.

## Known simplifications / roadmap ideas

- Fuel weight is assumed at 6 lb/gal (avgas) for weight calculations —
  adjust in `app.js` (`computeWeights`) if your aircraft uses Jet-A or you
  want this configurable in the UI.
- Magnetic variation is manual-entry per leg (not auto-looked-up), per your
  spec — West positive / East negative convention, noted in the field's
  tooltip.
- No true multi-user accounts — see "How data is stored" above.
- No JSON export/import for navlogs yet (easy addition if you want it).
- Actual/GS "as flown" fields (ATE/ATA) are present but only manually
  entered — no automatic actual-vs-planned variance tracking yet.

## Compass deviation card

- Open **Aircraft Profiles** → select or create a profile → **Compass
  Deviation Card** → "Enter Manually" (12 standard headings, prefilled) or
  "Import Photo" (Claude reads a photo of the card).
- Saved with the aircraft profile, so it's tied to that N-number and reused
  across every navlog you fly with it.
- Deviation is interpolated for the exact MH of each leg (not just the 12
  standard points), including wraparound near 000°/360°.

## Printing

- Click **Print** in the top bar. This uses the browser's native print
  dialog with a print-specific layout (buttons/modals hidden, landscape
  orientation, light background for ink-friendliness).
- On iPad: Print → pinch-to-preview → share icon → "Save to Files" to get a
  PDF instead of using an actual printer.

## File structure

All files are flat (no subfolders) for easy repo/GitHub Pages deployment:

```
index.html            Page structure, all panels/modals
style.css              Avionics-panel visual theme + print stylesheet
manifest.json           PWA manifest (iPad Add-to-Home-Screen icon)
app.js                 State, rendering, event wiring (the app itself)
navmath.js               Wind triangle, heading/GS/time/fuel math
interpolate.js            1D/2D/3D linear interpolation engine
deviation.js               Compass deviation card interpolation
morse.js                    Morse code lookup + audible playback
weather.js                   aviationweather.gov + Open-Meteo lookups
chartAI.js                    Claude vision API chart/card digitization
storage.js                     localStorage persistence layer
icon-512.png, icon-192.png,     App icons (various sizes)
icon-32.png, icon-16.png
apple-touch-icon.png              iOS home-screen icon
favicon.ico                        Browser tab icon
```
