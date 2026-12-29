<div align="center">
  <img src="src-tauri/icons/128x128.png" alt="Tempo app icon" width="84" height="84" />
  <h1>Tempo</h1>
  <p>
    <strong>A native macOS menu bar app that puts your subscriptions and recurring bills on a month dial and reminds you before they're due.</strong>
  </p>
  <p>
    Named after <em>jatuh tempo</em> (Indonesian for <em>due date</em>).
  </p>
  <p>
    <img src="https://img.shields.io/badge/macOS-13%2B-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS 13+" />
    <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2" />
    <img src="https://img.shields.io/badge/Rust-Edition%202024-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License" />
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Tempo overview showing the desk calendar, the Every 30 days form, and the calendar and dial in dark mode" width="100%" />
</p>

---

## Why Tempo?

Most subscription trackers want an account, a cloud sync subscription of their own, or a full browser tab you'll forget to open. Tempo lives quietly in your macOS menu bar with a small countdown (like `2d`) next to its icon, opens as a translucent native popover, and stores everything in a single local JSON file on your Mac.

### Highlights

- **Month Dial & Desk Calendar** — See the whole month as a watch-face dial with a hand on today and your bills pinned to their due dates, or toggle to **Grid** for a spiral-bound desk calendar whose pages really turn. Every month has its own accent color.
- **Flexible Recurrence Rules** — Supports **Weekly**, **Monthly**, **Every N days** (great for 30-day ISP bills that drift across calendar months: `6 Dec → 5 Jan → 4 Feb → 6 Mar`), **Yearly**, and **One-time** bills.
- **Smart Month-End Clamping** — A monthly bill due on the 29th, 30th, or 31st automatically lands on the last day of shorter months (e.g., Feb 28/29), then returns to its original day the next month.
- **Multi-Currency Without Fake Conversion** — Track bills in `USD`, `IDR`, `EUR`, `GBP`, `SGD`, `MYR`, `AUD`, and `JPY` with live thousand/decimal formatting as you type. Totals stay separate per currency instead of guessing exchange rates.
- **Per-Occurrence Paid & Overdue Tracking** — Marking December as paid leaves January unpaid, is always undoable, and immediately cancels remaining reminders for that cycle. Unpaid past bills stay visibly **Overdue** rather than silently rolling over.
- **Native macOS Notifications** — Fires one day before and on the due day at your chosen time, even with the popover closed. Includes an interactive **Mark as paid** action right on the banner, and catches up once after sleep or restart without duplicates.
- **100% Local & Offline** — 38 bundled official brand SVGs, Phosphor category icons for utilities/rent, and a locally bundled **Mona Sans** font. Zero network calls, zero accounts, zero telemetry.
- **Light, Dark & Match Mac** — Full dark mode support, and calmer motion when macOS **Reduce motion** is on.

---

## Screenshots

| Month Dial (Light) | Month Dial (Dark) | Day Detail Card |
| :---: | :---: | :---: |
| <img src="docs/screenshots/dial-light.png" alt="Month dial in light mode" width="260" /> | <img src="docs/screenshots/dial-dark.png" alt="Month dial in dark mode" width="260" /> | <img src="docs/screenshots/day-light.png" alt="Day detail card with Mark as paid" width="260" /> |

| Every N Days + Live Price Formatting | Desk Calendar (Light) | Desk Calendar (Dark) |
| :---: | :---: | :---: |
| <img src="docs/screenshots/form-30-days.png" alt="New payment form with 30-day recurrence preview" width="260" /> | <img src="docs/screenshots/grid-light.png" alt="Desk calendar in light mode" width="260" /> | <img src="docs/screenshots/grid-dark.png" alt="Desk calendar in dark mode" width="260" /> |

---

## How to Set It Up

Tempo is a native macOS app built with Tauri 2 (Rust + React/TypeScript). Because it talks directly to macOS frameworks (`UNUserNotificationCenter`, `SMAppService`, and native popover window effects), there are a few interesting details worth knowing when building and running it from source.

### 1. Prerequisites

- **macOS 13 (Ventura) or newer**
- **Xcode Command Line Tools** (full Xcode is *not* required):
  ```sh
  xcode-select --install
  ```
- **Rust & Cargo** (Edition 2024 — install via [rustup.rs](https://rustup.rs))
- **Node.js 22+** and **pnpm** (`corepack enable` or `brew install pnpm`)

### 2. Clone & Build the `.app` Bundle

```sh
git clone https://github.com/andreedyson/tempo.git
cd tempo
pnpm install
pnpm app:build
```

This compiles the frontend and Rust backend and produces a self-contained, ad-hoc signed macOS app bundle at:

```text
src-tauri/target/release/bundle/macos/Tempo.app
```

### 3. Install to `/Applications` (Important for Notifications & Login!)

Move or copy the built app into `/Applications` **before** launching it:

```sh
cp -R src-tauri/target/release/bundle/macos/Tempo.app /Applications/
open /Applications/Tempo.app
```

> **Why this matters on macOS:**
> 1. **Notifications require a real `.app` bundle.** Running `pnpm app:dev` gives you live reload for UI work, but `UNUserNotificationCenter` will not deliver real banners unless launched from a built `.app` with a valid bundle identifier (`app.tempo.menubar`).
> 2. **Open at Login (`SMAppService`) pins the app's path.** Move `Tempo.app` to `/Applications` *first*, then enable **Settings → Open at login**. Since Tempo only delivers reminders while running in the menu bar, turning this on ensures you never miss a bill after a reboot.
> 3. **Ad-hoc signing (`signingIdentity: "-"`).** Local builds are ad-hoc signed for your own Mac. If you share the `.app` with another Mac without an Apple Developer certificate, macOS Gatekeeper will prompt to allow it in *System Settings → Privacy & Security*.

### 4. First-Run Checklist

1. Click the small calendar icon in the top-right macOS menu bar to open Tempo.
2. Click **+ Add** to pick from 38 built-in services (ChatGPT, Claude, Spotify, Netflix, iCloud+, PLN, IndiHome, etc.) or create a custom bill like Internet, Electricity, or Rent.
3. Open **Settings** (gear icon):
   - Set your preferred **Reminder time** (default `9:00 AM`).
   - Click **Send a test** to trigger macOS's notification permission prompt and verify banners appear.
   - Turn on **Open at login**.
   - Pick your **Appearance** (`Light`, `Dark`, or `Match Mac`).

### 5. Cool Developer & Power-User Tricks

#### Test with Throwaway Data (Without Touching Your Real Bills)
Tempo stores your real bills in a single local file:
```text
~/Library/Application Support/app.tempo.menubar/tempo.json
```
Want to experiment with schedules, notifications, or a fresh empty state without risking your real data? Point `TEMPO_DATA_DIR` at a temporary folder:

```sh
open --env TEMPO_DATA_DIR=/tmp/tempo-sandbox /Applications/Tempo.app
```

#### Rapid UI Iteration in Any Browser (No Rust Recompile!)
You can preview and tweak the entire popover UI in Chrome/Safari with mocked IPC and sample datasets (`full`, `one`, or `empty`) in both themes:

```sh
pnpm dev
```
Then open:
- Light mode (full sample data): `http://localhost:5183/preview.html?theme=light&data=full`
- Dark mode (single currency): `http://localhost:5183/preview.html?theme=dark&data=one`
- Empty first-run state: `http://localhost:5183/preview.html?theme=light&data=empty`

`preview.html` is strictly for development and is excluded from the built `.app`.

#### Automatic Backups & Safe Writes
Tempo writes `tempo.json` atomically and keeps a lock file alongside it. When upgrading from older v1 data files, it automatically migrates your bills and leaves the original intact as `tempo-v1-backup.json` in the same folder.

---

## Development & Testing

```sh
pnpm test        # Run all 43 tests (TypeScript amount formatting + Rust date/reminder/storage rules)
pnpm build:ui    # Type-check and build the React frontend
pnpm app:dev     # Run Tauri in dev mode with hot reload (UI work; notifications need app:build)
pnpm app:build   # Build the release macOS .app bundle
```

### Project Structure

| Path | Role |
| :--- | :--- |
| `src-tauri/src/schedule.rs` | Pure-function date math, recurrence rules, month-end clamping, and reminder eligibility |
| `src-tauri/src/reminders.rs` | Background scheduler loop that delivers due-tomorrow, due-today, and missed reminders once |
| `src-tauri/src/notify.rs` | Native macOS `UNUserNotificationCenter` bridge + interactive "Mark as paid" action |
| `src-tauri/src/popover.rs` | Native menu bar tray icon, countdown label, and popover positioning |
| `src-tauri/src/store.rs` | Single-file JSON persistence, atomic writes, and v1 → v2 migration |
| `src-tauri/src/money.rs` | Multi-currency integer formatting and per-currency totals |
| `src-tauri/src/login.rs` | macOS `SMAppService` Open-at-Login integration |
| `src-tauri/src/tests.rs` | 37 automated tests covering month ends, 30-day cycles, sleep/restart catch-up, and migrations |
| `src/Month.tsx` | The month: headline, pager, and either the dial or the desk calendar |
| `src/Pad.tsx` | The desk calendar and its turning page |
| `src/Dial.tsx` | The watch-face month dial |
| `src/calendar.ts` | Shared day states, the headline text, and the color of each month |
| `src/Form.tsx` & `src/amount.ts` | Add/edit payment form with live currency-aware price formatting and next-date preview |
| `src/Settings.tsx` | Appearance, reminder time, menu bar countdown, and login settings |
| `public/brands/` | 38 locally bundled official brand SVGs (see [docs/ICONS.md](docs/ICONS.md)) |

---

## Contributing

Contributions, bug reports, and ideas are welcome!

1. Fork the repository and create a branch for your change.
2. Run `pnpm test` and `pnpm build:ui` before opening a pull request.
3. If you're adding a brand icon, please use the official SVG mark and document its source in [docs/ICONS.md](docs/ICONS.md).

---

## Licenses & Attributions

- **Tempo** is released under the [MIT License](LICENSE).
- **Mona Sans** font is bundled under the SIL Open Font License ([licenses/Mona-Sans-OFL.txt](licenses/Mona-Sans-OFL.txt)).
- **Phosphor Icons** (category & UI glyphs) are licensed under MIT ([licenses/Phosphor-Icons-MIT.txt](licenses/Phosphor-Icons-MIT.txt)).
- **Brand SVGs** are sourced from Lobe Icons (MIT, [licenses/Lobe-Icons-MIT.txt](licenses/Lobe-Icons-MIT.txt)), Simple Icons (CC0), svgl.app, and Wikimedia Commons. See [docs/ICONS.md](docs/ICONS.md) for the complete list. All brand trademarks belong to their respective owners.
