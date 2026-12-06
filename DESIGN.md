# DESIGN.md — nyxta.dev (Schweizer Redaktions-Raster)

Design contract locked to Figma file [`nyxta.dev — Blog & Minimal CMS`](https://www.figma.com/design/ejlrGBHZioqPgYXujy9Pd2). Every public page and CMS view shares this single system.

## Direction

- **Product:** Public technical blog on `nyxta.dev` written by Cedric & Tom, paired with a minimal built-in Notion-style Markdown CMS at `/cms` (Nyxta OIDC only).
- **Character:** Factual, typographic, crisp-as-print.
- **World:** Swiss technical journals and specification sheets — pure white paper, deep print ink, hairline rules, and one cobalt/ultramarine press accent.
- **Signature:** Chronological issue numbers (`#01`, `#02`, …) set in a dedicated left gutter + a single `2px` ultramarine signature rule (`#0040C1`) at the masthead top, active navigation indicator, reading progress bar, and active CMS rail.

## Colors

### Light (Primary)

| Token | Value | Role |
|---|---|---|
| `--bg-page` | `#FFFFFF` | Primary print canvas |
| `--bg-subtle` | `#F4F5F7` | Code blocks, figure frames, CMS sidebar |
| `--bg-raised` | `#ECEEF2` | Segmented control tracks, hover tint |
| `--ink-primary` | `#101216` | Headlines, body ink (18.75:1 on white) |
| `--ink-secondary` | `#3E434D` | Lead decks, excerpts, nav links (9.93:1) |
| `--ink-muted` | `#5C6370` | Dates, reading time, captions (6.05:1, AA+) |
| `--line-hairline` | `#E2E5EB` | Quiet `1px` structural dividers |
| `--line-control` | `#7D8592` | Interactive form/button borders (3.74:1 on white, WCAG 1.4.11) |
| `--line-strong` | `#101216` | Major section divider / secondary button border |
| `--accent` | `#0040C1` | Swiss print ultramarine (8.39:1 on white, AAA) |
| `--accent-hover` | `#003196` | Primary button hover (11.17:1) |
| `--accent-soft` | `#EBF1FF` | Active topic tint |
| `--on-accent` | `#FFFFFF` | Text on ultramarine fill |
| `--status-live` | `#157347` | Published status dot & code string accent (5.87:1) |
| `--status-draft` | `#9A5B13` | Draft status dot & code number accent (5.41:1) |
| `--status-danger` | `#B91C1C` | Destructive action border and label (6.47:1) |

### Dark (Optional Reader Toggle)

| Token | Value | Role |
|---|---|---|
| `--bg-page` | `#101216` | Print ink dark ground |
| `--bg-subtle` | `#171A21` | Code blocks, CMS sidebar |
| `--bg-raised` | `#20242D` | Elevated controls |
| `--ink-primary` | `#F2F4F8` | Primary text (17.03:1) |
| `--ink-secondary` | `#C8CDD8` | Secondary text (11.77:1) |
| `--ink-muted` | `#9AA2B1` | Meta and captions (7.30:1, AAA) |
| `--line-hairline` | `#2E3340` | Quiet structural hairlines |
| `--line-control` | `#6E7380` | Interactive form/button borders (3.99:1, WCAG 1.4.11) |
| `--line-strong` | `#9AA2B1` | Strong dividers |
| `--accent` | `#5A8EFF` | High-contrast ultramarine on dark (6.02:1) |
| `--accent-hover` | `#7AA4FF` | Primary hover on dark (7.66:1) |
| `--accent-soft` | `#122245` | Active selection tint |
| `--on-accent` | `#101216` | Text on ultramarine fill |
| `--status-live` | `#3DA36E` | Published status dot & code string accent (5.94:1) |
| `--status-draft` | `#D99B3C` | Draft status dot & code number accent (7.76:1) |
| `--status-danger` | `#E56B6B` | Destructive action border and label (5.93:1) |

## Typography

All three families are self-hosted via `@fontsource` (`latin` + `latin-ext` subsets only, zero external font requests):

- **Display & UI Sans:** `Archivo` (`400`, `500`, `600`) — tight negative tracking (`-0.025em`) on `>= 28px` headings, `text-wrap: balance`.
- **Editorial Reading Serif:** `Source Serif 4` (`400`, `400-italic`, `600`) — long-form prose (`18px / 30px`, `680px` measure, `text-wrap: pretty`) and lead decks.
- **Technical Monospace:** `IBM Plex Mono` (`400`, `500`) — issue numbers, slugs, code blocks, dates, and raw Markdown editor.

## Components

- **Masthead & Footer (`src/lib/components/Masthead.svelte`, `src/lib/components/Footer.svelte`):** `2px` ultramarine top rule, Nyxta wordmark, public nav (`Beiträge`, `Themen`, `Über`, `RSS`), theme toggle, and signed-in-only `Redaktion` shortcut (`Redaktion` always remains discreetly in the 7-link footer).
- **Editorial Frontpage (`src/routes/+page.svelte`):** Two-column Swiss opening band (aligned to the `8:4` editorial axis) explaining what `nyxta.dev` is and what topics are covered, followed by a unified issue-gutter stream (featured latest issue + archive `#01`, `#02`, …), mobile topic chips, archive search, topic rail, RSS copy card, and Markdown endpoints.
- **Long-Form Article (`src/routes/posts/[slug]/+page.svelte`):** Left-aligned `680px` editorial axis paired with a sticky right-margin TOC (`Inhalt`) on desktop (`>=1080px`) and collapsible mobile `<details>` TOC, `#` heading permalinks, restrained 4-token server-side syntax highlighting, scrollable tables, `2px` GPU-composited reading progress bar, link/Markdown copy controls, symmetric older/newer pagination, and print stylesheet.
- **Minimal CMS (`src/routes/cms/+page.svelte`, `src/routes/cms/login/+page.svelte`):** Nyxta OIDC-only login card (`420px`), `304px` hierarchical folder + post sidebar (off-canvas drawer `<960px`) with Git-Sync status, Tiptap Notion-style block editor + raw Markdown + `680px` live preview, unsaved-changes guard + `localStorage` draft recovery, and two-step destructive confirmations inside `Details`.

## Spacing & Radii

- Strict `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Crisp radii: `2px` (`--radius-xs`) for tags/tabs, `4px` (`--radius-sm`) for buttons/inputs/code, `6px` (`--radius-md`) for figures/panels.
- Sentence case everywhere. No decorative eyebrows, no arrows stapled to CTAs, no shadows-on-every-card, no gradients or glows.
