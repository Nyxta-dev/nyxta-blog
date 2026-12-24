# DESIGN.md — nyxta.dev (Schweizer Redaktions-Raster)

Design contract locked to Figma file [`nyxta.dev — Blog & Minimal CMS`](https://www.figma.com/design/ejlrGBHZioqPgYXujy9Pd2). Every public page and CMS view shares this single system.

## Direction

- **Product:** Public technical blog on `nyxta.dev` written by Cedric & Tom, paired with a minimal built-in Notion-style Markdown CMS at `/cms` (Nyxta OIDC only).
- **Character:** Factual, typographic, crisp-as-print.
- **World:** Swiss technical journals and specification sheets — pure white paper, deep print ink, hairline rules, and one cobalt/ultramarine press accent.
- **Signature:** Chronological issue numbers (`#01`, `#02`, …) set in a dedicated left gutter + a single `2px` ultramarine signature rule (`#0040C1`) at the masthead top, active navigation indicator, reading progress bar, and active CMS rail.

## Colors

Without a saved choice the site follows `prefers-color-scheme`; the theme toggle saves a choice that takes precedence. Print always uses the light palette.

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

### Dark (System Setting or Reader Toggle — Editorial Graphite)

| Token | Value | Role |
|---|---|---|
| `--bg-page` | `#121214` | Soft graphite dark ground |
| `--bg-subtle` | `#1A1A1D` | Code blocks, CMS sidebar |
| `--bg-raised` | `#242428` | Elevated controls |
| `--ink-primary` | `#EAEAEF` | Primary text (15.60:1) |
| `--ink-secondary` | `#B9B9C4` | Secondary text (9.62:1) |
| `--ink-muted` | `#8F8F9C` | Meta and captions (5.86:1, AA+) |
| `--line-hairline` | `#2A2A30` | Quiet structural hairlines |
| `--line-control` | `#656572` | Interactive form/button borders (3.26:1, WCAG 1.4.11) |
| `--line-strong` | `#9B9BA8` | Strong dividers |
| `--accent` | `#D4D4DF` | Soft platinum monochrome accent (12.73:1 on page, 10.76:1 on soft) |
| `--accent-hover` | `#EAEAF2` | Primary hover on dark (15.64:1) |
| `--accent-soft` | `#222228` | Active selection tint |
| `--on-accent` | `#121214` | Text on platinum fill (12.73:1) |
| `--status-live` | `#58B584` | Published status dot & code string accent (7.45:1) |
| `--status-draft` | `#DAA550` | Draft status dot & code number accent (8.45:1) |
| `--status-danger` | `#E57074` | Destructive action border and label (6.15:1) |

## Typography

Self-hosted via `@fontsource` (`latin` + `latin-ext` subsets only, zero external font requests):

- **Primary Family (UI, Display & Editorial Prose):** `Montserrat` (`400`, `400-italic`, `500`, `600`, `700`) — tight negative tracking (`-0.025em`) on `>= 28px` headings (`text-wrap: balance`), `16.5px / 1.72` long-form prose (`680px` measure, `text-wrap: pretty`), and `tabular-nums` for metadata, dates, and counters.
- **Code Only:** `IBM Plex Mono` (`400`, `500`) — exclusively inside `<pre>`, `<code>` blocks, and the raw Markdown editor textarea.

## Components

- **Masthead & Footer (`src/lib/components/Masthead.svelte`, `src/lib/components/Footer.svelte`):** `2px` ultramarine top rule, Nyxta wordmark, public library nav (`Beiträge`, `Use Cases`, `Regeln`, `Vorlagen`, `Leitfäden`, `Glossar`, `Suche`, `Über`), theme toggle, and signed-in-only `Redaktion` shortcut (`Kontakt`, `RSS-Feed`, `Partnerhinweise`, `Impressum`, `Datenschutz` remain in the footer).
- **Editorial Frontpage & Library Sections (`src/routes/+page.svelte`, `src/lib/components/SectionOverview.svelte`, `src/routes/suche/+page.svelte`):** Two-column Swiss opening band with section directory (`/posts`, `/glossar`, `/use-cases`, `/regeln`, `/vorlagen`, `/leitfaden`), unified issue-gutter stream, URL-backed filter forms (working without JS) for Topic, Folder, Tag, Type, and MITRE ATT&CK, and clean empty states.
- **Glossary Index (`src/lib/components/GlossaryOverview.svelte`):** Letter in the `92px` left gutter, term and English name beside the short definition, stacked below `720px`. The sticky letter bar is one `52px` row that scrolls sideways when it does not fit. Letters without entries are lighter, not underlined, and not links.
- **Content Detail (`src/lib/components/ContentDetail.svelte`):** Left-aligned `680px` editorial axis paired with sticky right-margin TOC (`Inhalt`), type-specific spec sheet, "Zuletzt geprüft am" date, Compliance "keine Rechtsberatung" callout, guided `leitfaden` step view with accessible progress bar, glossary auto-links, "Verwandte Inhalte" & "Wird erwähnt in" backlinks, license footer, and optional `ai_assist` transparency note.
- **Glossary Card (`src/lib/components/GlossaryCard.svelte`):** Opens at a glossary auto-link (body ink, dotted accent underline). At most `320px` wide, hairline border, `--radius-md`, `--shadow-popover`: term, English name, short definition, and `Zum Glossar`. Sits below the link or flips above it, keeps `16px` to the viewport edge, and never prints.
- **Minimal CMS (`src/routes/cms/+page.svelte`, `src/routes/cms/login/+page.svelte`):** Nyxta OIDC-only login card (`420px`), `304px` hierarchical folder + post sidebar (off-canvas drawer `<960px`) with Git-Sync status, Tiptap Notion-style block editor + raw Markdown + `680px` live preview, unsaved-changes guard + `localStorage` draft recovery, and two-step destructive confirmations inside `Details`.

## Spacing & Radii

- Strict `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Crisp radii: `2px` (`--radius-xs`) for tags/tabs, `4px` (`--radius-sm`) for buttons/inputs/code, `6px` (`--radius-md`) for figures/panels.
- Sentence case everywhere. No decorative eyebrows, no arrows stapled to CTAs, no shadows-on-every-card, no gradients or glows.
