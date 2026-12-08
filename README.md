# New TPP — Golf Tournament Pairing & Scoring

A modern, cross-platform replacement for the legacy USGA Tournament Pairing Program (TPP), built for **macOS**, **Windows**, and future **home-server** hosting.

## Features

- **All Popular Golf Formats:** Individual Stroke Play (Gross & Net), Best Ball (Four-Ball), Scramble, Shamble, Alternate Shot (Foursomes), Chapman / Pinehurst, Stableford, Quota, and Match Play.
- **Gross & Net Skins:** Field-wide or flighted skins, optional carryover, automatic hole-by-hole winner & pot payout calculation.
- **Multi-Venue Support:** Run a single event across 2+ courses/venues (across different rounds or within the same round), with per-venue, per-tee Course Handicaps and hole stroke dots.
- **Flexible Handicapping:** Automatic WHS Course Handicap & Playing Handicap allowances, plus manual Course Handicap overrides for custom-software leagues and CSV/GHIN roster imports.
- **Optional Purse & Payout Manager:** Enter total prize money, configure Gross/Net split, adjust the **% of players paid per flight**, and split ties or break them with USGA Match of Cards (9-6-3-1).
- **Print & Export Center:** Scorecards (with handicap stroke dots), Cart Signs, Tee Sheets, Alpha Check-In Sheets, and Leaderboard/Skins/Payout reports — exportable via **Print**, **PDF**, **PNG**, and **JPEG**.

## Running in Development

```bash
# Terminal 1: Start local API + SQLite server
npm run dev:server

# Terminal 2: Start Vite frontend
npm run dev
```

## Building Desktop Installers (macOS & Windows)

```bash
# Build app bundle
npm run build

# Package macOS (.dmg / .zip)
npm run package:mac

# Package Windows (.exe NSIS installer & portable)
npm run package:win
```

> Note: Building Windows NSIS installers is best run directly on a Windows machine (`npm install && npm run package:win`) or via GitHub Actions on `windows-latest`.

## Running on a Home Server (Optional)

Because New TPP separates the React UI from the Node/Express + SQLite API, you can run it on any Linux/Mac/Windows home server and access it from multiple devices in a browser:

```bash
npm run build
PORT=4123 NEW_TPP_DB_PATH=/path/to/new-tpp.db npx tsx src/server/standalone.ts
```

Then open `http://<your-server-ip>:4123` from any laptop, tablet, or phone on your network.
