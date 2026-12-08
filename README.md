# Mergi-vyo

**One SVG template + one CSV = a ZIP of cut-ready SVGs.**

Mergi-vyo is a variable-data batch generator for laser cutters, CNC operators, and Etsy makers. Drop in an SVG template with `{{placeholders}}`, drop in an Etsy/Shopify order CSV, and get back a ZIP of personalized, cut-ready SVG files — with **automatic text-to-path font outlining** that solves the missing-font failures that plague LightBurn, Glowforge, and xTool.

Everything runs in the browser. No server, no uploads, no signup to try.

---

## Why it exists

There are **zero** active SaaS competitors doing SVG template mail-merge. The "CSV to SVG" tools that exist (Convertio, Aspose, GroupDocs) turn CSVs into *table graphics* — not personalized cut files. The only prior attempts were an abandoned 2020 r/Inkscape hobby script and a tiny Tiny Tool Town utility.

Mergi-vyo is the first proper product for the workflow every personalized-gift Etsy seller already does by hand.

## The killer feature

LightBurn, Glowforge, and xTool render `<text>` using the fonts on **their** machine. Send a customer an SVG with Pacifico or Bebas Neue, and they get a missing-font warning, a silent fallback, or — worst case — a ruined cut.

Mergi-vyo converts every `<text>` element to outlined `<path>` glyphs **before zipping**, using 13 bundled SIL Open Font License fonts. The output has zero font dependencies and opens identically on every machine, every OS, every laser.

```
input:  <text font-family="Pacifico" font-size="28">{{Name}}</text>
output: <path d="M87 41 C91 38 96 38 ..." fill="#000"/>  <!-- no <text> left -->
```

## Features

- **Text → path font outlining** (13 bundled laser-friendly fonts, OFL-licensed)
- **CSV-aware filename patterns** — `{OrderID}_{Name}.svg` or any combination
- **Live row-by-row preview** before you commit
- **100% in-browser** — SVGs and CSVs never leave the device (GDPR/CCPA-friendly)
- **DXF export** (Pro) — flattened-polyline R12 DXF for older CNC controllers
- **Handles 1,000+ rows** per batch with flat memory + progress feedback
- **Freemium gate** — free up to 20 rows/export, Pro unlocks unlimited + DXF

## Pricing

| Plan | Price | Rows/export | DXF | Font outlining |
| --- | --- | --- | --- | --- |
| Free | $0 | 20 | ✕ | ✓ |
| Pro | $12/mo | unlimited | ✓ | ✓ |
| Lifetime | $109 once | unlimited | ✓ | ✓ |

> Checkout is simulated in this build (no card charged). Wire it to Stripe / Lemon Squeezy in production.

## Tech stack

Pure static site — no build step, no framework, no backend.

- **Vanilla JS** engine (`js/engine.js`) — placeholder parsing, text-to-path outlining via [opentype.js](https://opentype.js.org/), DXF generation, ZIP packaging via [JSZip](https://stuk.github.io/jszip/)
- **PapaParse** for CSV
- **Inter + JetBrains Mono** via Google Fonts (non-blocking preload)
- Single CSS file, hedra-inspired dark/type-forward aesthetic
- `vercel.json` for cache headers + security headers; deploys as-is

## Project structure

```
mergi-vyo/
├── index.html              # Landing page (SEO content, how-it-works, features, FAQ, pricing)
├── app.html                # The tool (upload, preview, generate, download)
├── css/styles.css          # All styles, responsive 375px → desktop
├── js/
│   ├── engine.js           # Core: placeholders, outlining, DXF, batch, freemium gate
│   ├── app.js              # Tool UI controller
│   └── landing.js          # FAQ accordion, mobile menu, scroll-spy
├── vendor/                 # opentype.js, JSZip, PapaParse (vendored, no CDN dep)
├── fonts/                  # 13 OFL-licensed TTFs for text-to-path
├── samples/                # name-tag-template.svg + etsy-orders-sample.csv + example outputs
├── test/
│   └── run-tests.js        # 56-assertion end-to-end engine test (jsdom)
├── vercel.json             # Cache + security headers
├── robots.txt
├── sitemap.xml
└── .gitignore
```

## Run locally

No build step. Any static server works:

```bash
# Option A: Python
python3 -m http.server 8000

# Option B: Vercel CLI
vercel dev

# Then open:
#   http://localhost:8000/        (landing)
#   http://localhost:8000/app.html (tool)
```

## Run the tests

The test harness loads the **unmodified** `js/engine.js` into jsdom and exercises every feature with real fonts and real ZIP packaging:

```bash
npm install jsdom jszip   # dev dependencies (already in package.json)
node test/run-tests.js
```

Expected output: `Passed: 56 Failed: 0 ✅ All tests passed.`

Test coverage:
1. Placeholder detection (whitespace, dedup, case-insensitivity)
2. CSV row lookup + placeholder replacement + XML escaping
3. Filename pattern resolution, sanitization, dedup
4. **Text → path outlining** (plain text, tspans, unknown-font fallback, fill/anchor preservation)
5. DXF export (R12, LWPOLYLINE, rect/circle/line/path → polyline)
6. Batch generation + ZIP structure
7. Freemium row-limit gate (free caps at 20, Pro unlimited)
8. Pro unlock + DXF in ZIP

## Deploy to Vercel

This repo is a static site — Vercel auto-detects it.

### Option 1: Dashboard (recommended)

1. Push this repo to GitHub (see below).
2. Go to [vercel.com/new](https://vercel.com/new) → import the repo.
3. Framework preset: **Other** (or leave blank).
4. Build command: *(none)* · Output directory: *(root)* · Install command: *(none)*
5. Click **Deploy**. Done in ~20s.

### Option 2: Vercel CLI

```bash
npm i -g vercel
vercel          # preview deploy
vercel --prod   # production
```

`vercel.json` is already configured with cache headers for `/fonts/`, `/vendor/`, `/css/`, `/js/` and security headers (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy).

## Push to GitHub

The `gh` CLI isn't available in this sandbox, so create the repo and push from your machine:

### 1. Create the repo on GitHub
- Go to [github.com/new](https://github.com/new)
- Name: `mergi-vyo` (or your choice)
- Public or private — either works for Vercel
- **Do not** initialize with README/license/gitignore (this repo has them)

### 2. Push from your machine

```bash
# Unzip/clone this project, then in its root:
git init
git add .
git commit -m "Initial commit: Mergi-vyo — SVG template + CSV batch generator"
git branch -M main
git remote add origin https://github.com/<your-username>/mergi-vyo.git
git push -u origin main
```

### 3. Connect Vercel
- [vercel.com/new](https://vercel.com/new) → import `mergi-vyo` → Deploy.

## Productionizing (next steps)

This is a fully-working v1. To take it to paid SaaS:

1. **Payments** — swap the simulated upgrade for Stripe Checkout or Lemon Squeezy. The `?upgrade=pro` / `?upgrade=lifetime` query param in `app.html` is the hook point; replace `applyUpgradeFlag()` in `js/app.js` with a real license check (e.g. verify a JWT from your payment webhook in a tiny serverless function).
2. **License persistence** — store the unlocked plan in `localStorage` keyed to a signed license token so it survives reloads.
3. **Custom font upload** — let Pro users upload their own `.ttf`/`.otf`; `opentype.parse()` already accepts an ArrayBuffer, so this is a ~30-line addition to `loadFont()`.
4. **Analytics** — add Plausible/PostHog (privacy-friendly, no cookies).
5. **Email capture** on the landing page for the waitlist / newsletter.

## Licensing

- **Code**: MIT (see `LICENSE`) — do what you want, including commercial use.
- **Fonts**: SIL Open Font License 1.1 (see each font's upstream license). OFL allows commercial use and bundling.
- **Vendor libs**: opentype.js (MIT), JSZip (MIT), PapaParse (MIT).

## Credits

Built as a product-led-growth SaaS concept for the laser-cutting / CNC / Etsy-maker niche. The hedra.com design language (dark, type-forward, eyebrow labels, numbered items, data-as-hero) inspired the visual direction.
