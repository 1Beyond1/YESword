<p align="center">
  <img src="docs/screenshots/logo.png" alt="YESword Logo" width="84" />
</p>

# YESword

[简体中文](README.md) | English

[![CI](https://github.com/1Beyond1/YESword/actions/workflows/ci.yml/badge.svg)](https://github.com/1Beyond1/YESword/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Calm contextual vocabulary learning. **YESword** is a self-hosted, minimalist editorial vocabulary Web & PWA application powered by FSRS-5 spaced repetition and authentic bilingual contexts.

Author & Maintainer: [1Beyond1](https://github.com/1Beyond1) · [Repository](https://github.com/1Beyond1/YESword) · [Changelog](CHANGELOG.md)

**Current Version: v0.4.0** — Crafted for desktop, tablet, and mobile browsers (with PWA home-screen support), bundling **18,308 authentic words** across 5 open-source exam decks (CET-4, CET-6, KaoYan, IELTS, TOEFL) plus a **private custom wordbook**, with FSRS-5 scheduling, bilingual context cards, a **DIY Wallpaper & Component Customization Studio** (local IndexedDB photo uploads, 5 ambient presets, 5 editorial accent palettes, word typography, card surfaces, and 3 FSRS rating-bar styles), global `Cmd/Ctrl + K` lookup, one-click master & server-side undo, personal notes, **Spelling / Listening / Hands-Free Audio Loop** drills, study rhythm insights, friend leaderboards with daily cheers, CSV/JSON exports, high-DPI check-in posters, timezone-safe (`APP_TIMEZONE`) rollovers, and Docker Compose + Caddy deployment.

## Interface Preview

### Warm Parchment (Light Mode) · Contextual Study Card

Editorial serif word typography on warm parchment with highlighted bilingual context sentences. Reveal definitions, etymology/mnemonics, derivatives, and synonym nuances progressively with `Space`, paired with a sticky FSRS 4-level rating bar showing real-time review intervals.

![Warm Parchment Study Card](docs/screenshots/study-light.png)

### Roasted Charcoal (Dark Mode) · Night Immersion

One-click warm dark charcoal theme designed for focused evening reviews with restrained terracotta accents and balanced contrast.

![Roasted Charcoal Dark Mode](docs/screenshots/study-dark.png)

## Key Features

### 1. FSRS-5 Spaced Repetition & Contextual Memory

- **Adaptive Scheduling (`ts-fsrs`)**: Shared FSRS-5 scheduler across frontend and backend dynamically updates Stability and Difficulty from four grades (`Again / Hard / Good / Easy`). Cards marked `Again` re-queue 2–3 cards later; supports **One-Click Master (`K`)** and **true transactional server-side Undo (`Z`)**.
- **Authentic Contexts, Deep Breakdown & Personal Notes**: Every card opens with bilingual example sentences (stem-aware highlighting, subtle blurred translation peek, and sentence read-aloud), expanding into Chinese/English definitions, etymology/mnemonics, word derivatives, synonym distinctions, and cloud-synced **personal word notes**.
- **Global Quick Lookup (`Cmd/Ctrl + K`) & Zero-Latency Cross-Region UX**: Press `Cmd/Ctrl + K` anywhere to search across all 18,308 words instantaneously; batch session prefetching, 0ms optimistic transitions, background retry sync, and concurrency-safe disk audio caching keep overseas VPS deployments feeling local.

### 2. Multi-Mode Drills & 18,308 Open-Source Words

- **5 Curated Open-Source Decks**: Bundled via [sync-dicts.mjs](apps/api/scripts/sync-dicts.mjs) from `kajweb/dict` (CET-4: 3,739 · CET-6: 2,345 · KaoYan: 4,533 · IELTS: 3,427 · TOEFL: 4,264 — **18,308 words total**). The importer also supports `KyleBing/english-vocabulary` JSONL and simplified JSON formats for effortless deck expansion.
- **Multi-Source Spelling & Listening Drills**: Practice from **Active Deck**, **Favorites**, or **Mistakes**; dedicated spelling drills with masked context sentences, letter-by-letter diff slots, and `Tab` hints, plus audio-first listening quizzes with same-deck distractors — all feeding back into FSRS.
- **Indexed Search & Favorites**: SQL-indexed search, status filters (`New / Learning / Mastered / Favorite`), pagination, and cross-deck favorite wordbook.

### 3. Account Security, Analytics, Data Export & Share Posters

- **Account Security & Optional Invite Gate**: Username/email auth (`JWT` + `scrypt` salted hashes), in-app password updates, sliding-window IP rate limiting on auth routes, and optional `INVITE_CODE` protection.
- **Analytics, Leaderboards & Exports**: 16-week terracotta study heatmap, 7-day FSRS due forecast chart, mastery breakdown, 4-period friend leaderboards, and one-click export to **UTF-8 CSV (Anki/Excel ready)** or full **JSON backups**.
- **Minimalist Check-In Poster**: Client-side HTML5 Canvas exports `1080×1440` editorial PNG check-in posters in both light parchment and dark charcoal themes.

### 4. Responsive Across Desktop, Tablet & Mobile (PWA)

- **Device-Native Layouts**: Collapsible editorial sidebar + full keyboard shortcuts on desktop (`Space` / `Enter` / `1-4` / `R` / `S` / `?`), a compact `74px` icon rail on tablet portrait (`768px`), and a thumb-friendly 5-tab bottom bar on phones with touch-adapted prompts.
- **PWA Ready**: Ships with multi-size PNG icons (`180px` Apple Touch, `192px`, `512px` maskable), `manifest.webmanifest`, and a Service Worker for app shell and audio caching — ready for home-screen installation and future Capacitor native packaging.

## Local Setup & Development

Requires **Node.js 24.11+ (24.x)** with `npm` workspaces and `package-lock.json` (uses Node 24's built-in `node:sqlite`, requiring zero external database servers or native C++ build toolchains):

```sh
npm ci
npm run build -w @yesword/shared
npm run typecheck
npm test
npm run build
npm start
```

Open [http://localhost:3001](http://localhost:3001). On first boot, the server initializes SQLite, imports all 18,308 words inside a single transaction (~0.85s), and seeds a ready-to-use demo account (`demo` / `yesword123`) plus sample companion records. Runtime data is stored under the git-ignored `/data/` directory.

Common development scripts:

```sh
npm run dev          # Run web (5173) and API (3001) concurrently with hot reload
npm run dev:api      # Run backend dev server only (Hono + tsx watch)
npm run dev:web      # Run Vite frontend dev server only (/api proxied to 3001)
npm run typecheck    # TypeScript check across shared, api, and web
npm test             # Run open-source dictionary importer & API integration tests
npm run build        # Build shared, api, and production web bundle
npm run dicts:sync   # Refresh the 5 open-source kajweb/dict decks in apps/api/data/dicts/
npm start            # Start production server serving both API and built web SPA
```

## VPS Deployment & Environment Variables

Deploy with automatic HTTPS via Docker Compose + Caddy (HTTPS is required for PWA installation):

```sh
cp .env.example .env
# Edit .env with your YESWORD_DOMAIN and a strong random JWT_SECRET
docker compose up -d --build
```

Key environment variables (see [.env.example](.env.example)):

| Variable | Default | Description |
| --- | --- | --- |
| `YESWORD_DOMAIN` | `:80` | Domain for Caddy auto-HTTPS (defaults to HTTP port 80 if omitted) |
| `APP_TIMEZONE` | `Asia/Shanghai` | Timezone for check-in dates, streaks, and daily rollovers (ideal when hosting on a US VPS for users in China) |
| `PORT` | `3001` | Internal HTTP server port |
| `NODE_ENV` | `development` | Runtime mode (`production` inside Docker) |
| `JWT_SECRET` | dev fallback | Secret key for signing JWTs (**must be replaced with a ≥32-char random string in production**) |
| `INVITE_CODE` | empty | Optional invite code required for new registrations; leave blank for open sign-up |
| `DB_PATH` | `./data/yesword.db` | SQLite (WAL mode) database file path |
| `AUDIO_CACHE_DIR` | `./data/audio-cache` | Local disk cache directory for pronunciation MP3 files |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed CORS origin for separated dev servers |
| `WEB_DIST_DIR` | auto-detected `apps/web/dist` | Directory of built SPA static assets served by the API in production |

> Operations note: Never run `docker compose down -v` if you want to preserve user data in the `yesword_data` volume; back up `yesword.db` regularly. Placing Cloudflare in front of your VPS domain further accelerates `/assets/*` and `/api/audio/*` caching for cross-region learners.

## Architecture & Directory Layout

Monorepo sharing TypeScript contracts and FSRS scheduling logic via `@yesword/shared`:

```text
packages/shared/   Shared TypeScript DTOs, Zod schemas, and ts-fsrs scheduler wrapper
apps/api/          Hono + Node 24 native SQLite API, dict importer, audio cache proxy, and tests
  ├── data/dicts/  5 bundled kajweb/dict gzipped wordbooks (.jsonl.gz, 18,308 words)
  └── scripts/     Open-source dictionary sync script (sync-dicts.mjs)
apps/web/          React 19 + Vite + Tailwind CSS v4 + Framer Motion frontend & PWA assets
docs/screenshots/  App logo and README interface preview screenshots
```

- [Changelog](CHANGELOG.md) · [License](LICENSE)

## Vocabulary Attribution & License

- Bundled vocabulary decks are sourced from the open-source [kajweb/dict](https://github.com/kajweb/dict) project, and the importer also supports [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary) formats. Vocabulary datasets remain subject to their upstream terms.
- Original YESword source code is licensed under the [MIT License](LICENSE), Copyright (c) 2026 1Beyond1. Third-party dependencies retain their respective licenses.
