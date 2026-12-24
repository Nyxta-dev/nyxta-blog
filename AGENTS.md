# AGENTS.md — nyxta-blog

Minimal Swiss-editorial blog, knowledge library, and Markdown CMS for `nyxta.dev` (SvelteKit 5 + TypeScript + PostgreSQL or local JSON fallback).

## Related Repositories

The `nyxta.dev` platform spans three repositories under `Nyxta-dev`:

- **`Nyxta-dev/nyxta-blog`** *(public, this repo)* — SvelteKit 5 web application, editorial frontend, Markdown CMS (`/cms`), two-way Git-Sync engine, and agent/Markdown endpoints (`/llms.txt`, `*.md`).
- **`Nyxta-dev/nyxta-blog-content`** *(private)* — Source-of-truth Markdown content archive (`posts/`, `drafts/`, `topics.json`, `downloads/`, `rules/`) synced with `/cms` via `GIT_SYNC_REPO` (see `docs/adr/0003-content-model-and-git-source-of-truth.md` and `docs/notfallplan.md`).
- **`Nyxta-dev/nyxta-blog-geruest`** *(private)* — Editorial planning and curriculum repository (`CONTEXT.md`, `docs/themenplan.md`, `docs/lernpfade.md`, `docs/strategie-und-issues.md`, bullet-point scaffolds in `plan/`, templates, and editorial agent rules). Consult it when accessible for planned content waves, learning paths, and editorial conventions.

## Stack & Key Files

- **Design system:** `DESIGN.md` and `src/app.css` (Montserrat + IBM Plex Mono via `@fontsource`, Swiss ultramarine `#0040C1`).
- **Domain docs:** `GLOSSARY.md` (Ubiquitous Language), `docs/adr/` (architecture decision records), and `docs/notfallplan.md` (disaster recovery runbook).
- **Content model (`src/lib/contentModel.ts`):** Six content types (`beitrag`, `glossar`, `use-case`, `regel`, `vorlage`, `leitfaden`) with shared required fields (`title`, `type`, `topic`, `folder`, `author`, `status` in `draft|review|published`, `reviewed_at`, `review_interval`, `license`) and type-specific metadata (`meta` JSONB), plus optional `tags`, `related`, `sources`, and `ai_assist` (`keine|review|rohfassung`). Legacy items without `type` default to `beitrag`.
- **Update Drafts (`draft_revision` JSONB on `posts`):** Editing a published item in `/cms` saves revisions into `draft_revision` (autosave and manual save via `PATCH /api/posts/[id]` with `draft_action: 'save'`) without altering the live published version. Editors can preview revisions at `/<bereich>/<slug>?preview=draft` (authenticated only), discard them (`draft_action: 'discard'`), or publish them live (`draft_action: 'publish'`). In Git sync, an active update draft maps to `drafts/<folder>/<slug>.md` alongside the untouched live `posts/<folder>/<slug>.md`.
- **Section routes & search:** `/posts`, `/glossar`, `/use-cases`, `/regeln`, `/vorlagen`, `/leitfaden`, their detail routes `/<bereich>/<slug>`, and combined search/filter at `/suche` (URL-backed, works without JS). Legacy `/posts/<slug>` URLs redirect (`301`) to the canonical section URL for non-`beitrag` types.
- **Linking & Glossary (`src/lib/server/linking.ts`):** Resolves `related` links, computes backlinks ("Wird erwähnt in"), resolves ordered published `leitfaden` steps, and auto-links published glossary terms (`title`, `aliases`, `en_term`) once per page outside headings/code/links.
- **Draw integration (`src/lib/server/draw.ts`):** Optional Nyxcalidraw (`draw.nyxta.dev`) integration when `DRAW_PUBLIC_URL` and `DRAW_INTERNAL_SECRET` (plus optional `DRAW_INTERNAL_URL`) are set. Imports/creates **Drawings** via embedded `/embed/draw/$id` modal and freezes them as immutable SVG **Drawing-Snapshots** in `uploads` (ADR-0001, ADR-0002).
- **Storage (`src/lib/server/db.ts`):** Uses PostgreSQL when `DATABASE_URL` is set; falls back to `./data/store.json` when unset. Tables: `spelling_words`, `topics` (seeded with `SOC`, `Detection Engineering`, `Netzwerk`, `Incident Response`, `Compliance und Governance`), `section_settings`, `cms_templates`, `folders`, `posts`, `uploads`, `repo_assets`, `sessions`, `api_tokens`, `post_comments`.
- **Git Sync & Rebuild (`src/lib/server/gitSync.ts`, `src/lib/server/gitMarkdown.ts`):** Two-way sync (`CMS <-> GitHub`) via native `fetch` when `GIT_SYNC_REPO` and `GIT_SYNC_TOKEN` (`GIT_SYNC_BRANCH` defaults to `main`) are set. Maps content to `posts/<folder>/<slug>.md` and `drafts/<folder>/<slug>.md`, topics to `topics.json`, section visibility to `sections.json`, CMS authoring templates to `cms-templates/<slug>.md`, and downloadable templates/rules to `downloads/` and `rules/`. Validates every pulled file per field (invalid files report clear errors and do not block valid files). Supports full disaster-recovery rebuild from Git via `POST /api/git-sync` with `{ direction: "rebuild" }`.
- **CMS File Explorer, Blueprints & Section Visibility (`src/routes/cms/+page.svelte`):** Unified file-explorer sidebar (`CmsExplorerTree.svelte`) showing nested folders and entries together with type badges and drag & drop for both entries and folders; editable CMS authoring templates (`CmsTemplatesModal.svelte`, `CmsNewPostModal.svelte`) for Use Cases, Rules, and other types; per-section visibility toggles (`CmsSectionsModal.svelte`) hiding disabled sections from navbar, frontpage, search, sitemap, RSS, and `/llms*.txt` (returning 404 to public visitors while remaining previewable for signed-in editors).
- **Auth (`src/lib/server/auth.ts`):** Nyxta OIDC + PKCE S256 (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ALLOWED_GROUPS`), no local password login.
- **MCP connector (`src/routes/mcp/+server.ts`, `src/lib/server/mcp.ts`, `src/lib/server/mcpTaxonomy.ts`):** Stateless Streamable HTTP endpoint for editorial comments and, with token scope `content`, glossary terms, related links, topics, and tags. Post changes go through `savePostChanges` (`src/lib/server/postSave.ts`), shared with `PATCH /api/posts/[id]`, so published posts only get an update draft. It accepts only personal access tokens (`Authorization: Bearer`, 90 days, stored as hash in `api_tokens`, managed via `/api/tokens` and `CmsTokensModal.svelte`), never the CMS session; tokens grant nothing outside `/mcp`. Quotes are checked against the editor's plain text and must match exactly once. `add_comment` and `reply_to_comment` can carry a `suggestion`, checked by `src/lib/server/commentQuotes.ts` exactly like suggestions editors make in the CMS; the comment stays `kind: 'comment'`, a reply's suggestion becomes the current one (`replaced_suggestion` keeps the earlier wording), and only an editor's click on „Vorschlag übernehmen“ changes the text.
- **Legal pages (`src/lib/server/legal.ts`):** `/impressum`, `/datenschutz`, and `/partnerhinweise` read operator details from `IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL`, and optional `IMPRINT_PHONE` so personal details stay out of the public repo.
- **AI-Agent / Markdown Endpoints:**
  - `GET /llms.txt` — Markdown index of all published content across all six types, grouped by type, with license per entry (`draft` and `review` excluded)
  - `GET /llms-full.txt` — Full Markdown export of all published content across all six types
  - `GET /posts/<slug>.md` — Canonical Markdown for blog posts. Public entries from other sections redirect to their own section (301, preserving the suffix and query). Both explicit and negotiated Markdown point to the public HTML URL via an HTTP canonical link.
  - `GET /social/<slug>.png` — In-memory social preview of the current local SVG cover of a published entry in a visible section. Never write derivatives to uploads or fetch remote covers.
  - `GET /glossar/<slug>.md`, `/use-cases/<slug>.md`, `/regeln/<slug>.md`, `/vorlagen/<slug>.md`, `/leitfaden/<slug>.md` — Canonical section Markdown endpoints with full frontmatter (including `type`, `reviewed_at`, `review_interval`, `license`, and type-specific fields)
  - `GET /`, `/suche`, `/<bereich>`, and `/<bereich>/<slug>` with `Accept: text/markdown` — Content-negotiated Markdown response for all types and section overviews
- **Analytics & CMS Dashboard (`src/lib/server/analytics.ts`, `src/lib/server/analyticsDashboard.ts`):** Optional cookieless self-hosted Umami tracking via first-party proxy (`/stats/script.js`, `/stats/api/send`) when `UMAMI_INTERNAL_URL` and `UMAMI_WEBSITE_ID` are set. Authenticated editors get a native Swiss-editorial analytics dashboard at `/cms/analytics` (backed by `GET /api/analytics`, ranges `24h|7d|30d|90d|12m|all`) when `UMAMI_API_TOKEN` (or `UMAMI_USERNAME` + `UMAMI_PASSWORD`) is configured, including a complete sortable per-article performance table (all-time views, last 7 days, week-over-week trend, including 0-view articles), section/topic/referrer/device breakdowns, and direct editor links (`/cms?id=<id>`). Inside `/cms`, `GET /api/analytics/articles` (60s server cache) asynchronously surfaces per-article total & 7-day stats in the sidebar explorer, document meta bar, and `CmsDetailsInspector`.
- **Spell check while typing (`src/lib/spelling.ts`, `SpellingMenu.svelte`, `src/lib/server/languageTool.ts`, `POST /api/spelling`, `POST /api/spelling/dictionary`):** Optional, via a self-hosted LanguageTool (`LANGUAGETOOL_URL`; the public API is refused). Marks are ProseMirror decorations only, never Markdown or Yjs. Inline code, code blocks, and URLs are blanked out before sending. One context menu serves typing errors and AI findings. The shared dictionary is `DEFAULT_WORDS` plus table `spelling_words`. If the service is missing or fails, the browser's spell check stays on.
- **AI Spelling & Grammar Check (`src/lib/server/spellcheck.ts`, `POST /api/posts/[id]/spellcheck`):** Optional on-demand German spelling, grammar, and punctuation review in the CMS via OpenRouter (`OPENROUTER_API_KEY`, optional `OPENROUTER_MODEL` defaulting to `google/gemini-2.5-flash`, `OPENROUTER_BASE_URL`, `OPENROUTER_TIMEOUT_MS`). Ignores code blocks, URLs, and IT/security terms; stores verified inline comments (`kind: 'spellcheck'`, `category`, `suggestion`) in `post_comments` with one-click „Vorschlag übernehmen“ replacement in `NotionEditor` and live Yjs/SSE broadcast.
- **Ask Claude in comments (`src/lib/server/commentAssistant.ts`, `POST /api/posts/[id]/comments/[commentId]/claude`):** Optional, same `OPENROUTER_API_KEY`, own model via `OPENROUTER_CLAUDE_MODEL` (default `anthropic/claude-sonnet-5.6`). CMS session only. Saves the editor's reply, sends only the quote, nearby text, current suggestion, and thread, and stores the answer as a reply with `ai: true`. A fitting new wording becomes the comment's `suggestion`; the server never changes post text. One request per comment at a time, 30 per person and hour (in memory).
- **Downloads & Backups:**
  - `GET /downloads/<path>` and `GET /rules/<path>` — Serves repo-synced template/rule files
  - `GET /api/backup/uploads` and `POST /api/backup/uploads` — Authenticated backup/restore of binary uploads and Drawing-Snapshots
  - `GET/POST /api/topics`, `PATCH/DELETE /api/topics/[id]`, `PUT /api/topics/reorder` — Configurable topics management

## Commands

```bash
npm install
npm run check   # svelte-kit sync + svelte-check
npm test        # Vitest unit tests
npm run build   # Production @sveltejs/adapter-node build
```

## Deployment

Pushing to `main` triggers `.github/workflows/docker.yml`, which verifies, builds `ghcr.io/nyxta-dev/nyxta-blog`, and updates the `deploy` branch with an immutable `@sha256` digest consumed automatically by Flux.

## CMDB & Documentation Policy

- **CMDB manifest:** Any PR that adds, changes, or removes a public endpoint, integration, or deployable service metadata MUST update `.nyxta/cmdb.yaml` in the same PR. Private cluster, DNS, and auth bindings live exclusively in private `c3dn/nyxta-cloud` (`services.yaml`).
- **Keep docs current:** Operational or user-facing changes MUST update `README.md`, `AGENTS.md`, or `docs/` (such as `docs/notfallplan.md` and `docs/adr/`) in the same PR, and—when applicable—internal operator/user documentation in private `c3dn/nyxta-cloud`.
- **Public-repo guardrail:** This repository is **public**. NEVER commit private IP addresses, internal or home-network hostnames, internal-only URLs, personal email addresses, or identity-provider realm internals in `AGENTS.md`, `.nyxta/cmdb.yaml`, or documentation.
