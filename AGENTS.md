# AGENTS.md — nyxta-blog

Minimal Swiss-editorial blog and Markdown CMS for `nyxta.dev` (SvelteKit 5 + TypeScript + PostgreSQL or local JSON fallback).

## Stack & Key Files

- **Design system:** `DESIGN.md` and `src/app.css` (Archivo, Source Serif 4, IBM Plex Mono via `@fontsource`, Swiss ultramarine `#0040C1`).
- **Domain docs:** `GLOSSARY.md` (Ubiquitous Language) and `docs/adr/` (architecture decision records).
- **Draw integration (`src/lib/server/draw.ts`):** Optional Nyxcalidraw (`draw.nyxta.dev`) integration when `DRAW_PUBLIC_URL` and `DRAW_INTERNAL_SECRET` (plus optional `DRAW_INTERNAL_URL`) are set. Imports/creates **Drawings** via embedded `/embed/draw/$id` modal and freezes them as immutable SVG **Drawing-Snapshots** in `uploads` (ADR-0001, ADR-0002).
- **Storage (`src/lib/server/db.ts`):** Uses PostgreSQL when `DATABASE_URL` is set; falls back to `./data/store.json` when unset. Schema (including hierarchical `folders` and `posts.folder_id`) and initial seed post (`src/lib/server/seed.ts`) initialize automatically on boot.
- **Git Sync (`src/lib/server/gitSync.ts`, `src/lib/server/gitMarkdown.ts`):** Optional two-way sync (`CMS <-> GitHub`) via native `fetch` when `GIT_SYNC_REPO` and `GIT_SYNC_TOKEN` (`GIT_SYNC_BRANCH` defaults to `main`) are set. Maps posts to `posts/<folder>/<slug>.md` and `drafts/<folder>/<slug>.md`. Pulls from GitHub via manual `Pull` (`POST /api/git-sync` with `{ direction: "pull" }`) or signed GitHub `push` webhook (`POST /api/git-sync/webhook`, `HMAC-SHA256` with `GIT_SYNC_WEBHOOK_SECRET`; ignores `cms:` commits to prevent loops).
- **Auth (`src/lib/server/auth.ts`):** Nyxta OIDC + PKCE S256 (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ALLOWED_GROUPS`), no local password login.
- **Legal pages (`src/lib/server/legal.ts`):** `/impressum` and `/datenschutz` read operator details from `IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL`, and optional `IMPRINT_PHONE` so personal details stay out of the public repo.
- **Analytics (`src/lib/server/analytics.ts`, `/stats/script.js`, `/stats/api/send`):** Optional self-hosted, cookieless Umami integration when `UMAMI_INTERNAL_URL` and `UMAMI_WEBSITE_ID` (UUID) are set. Proxied first-party through `nyxta.dev`, respects `DNT: 1` and `Sec-GPC: 1` server- and client-side, excludes `/cms` and authenticated editors, strips query strings/hashes, and exposes an Art. 21 DSGVO opt-out toggle (`umami.disabled`) on `/datenschutz`.
- **AI Spelling & Grammar Check (`src/lib/server/spellcheck.ts`, `POST /api/posts/[id]/spellcheck`):** Optional on-demand German spelling, grammar, and punctuation review in the CMS via OpenRouter (`OPENROUTER_API_KEY`, optional `OPENROUTER_MODEL` defaulting to `google/gemini-2.5-flash`, `OPENROUTER_BASE_URL`, `OPENROUTER_TIMEOUT_MS`). Ignores code blocks, URLs, and IT/security terms; stores verified inline comments (`kind: 'spellcheck'`, `category`, `suggestion`) in `post_comments` with one-click „Vorschlag übernehmen“ replacement in `NotionEditor` and live Yjs/SSE broadcast.
- **AI-Agent / Markdown Endpoints:**
  - `GET /llms.txt` — Markdown index of all published posts
  - `GET /llms-full.txt` — Full Markdown export of all published posts
  - `GET /posts/<slug>.md` — Raw Markdown + YAML frontmatter for one post
  - `GET /` and `GET /posts/<slug>` with `Accept: text/markdown` — Content-negotiated Markdown response

## Commands

```bash
npm install
npm run check   # svelte-kit sync + svelte-check
npm test        # Vitest unit tests
npm run build   # Production @sveltejs/adapter-node build
```

## Deployment

Pushing to `main` triggers `.github/workflows/docker.yml`, which verifies, builds `ghcr.io/nyxta-dev/nyxta-blog`, and updates the `deploy` branch with an immutable `@sha256` digest consumed automatically by Flux.
