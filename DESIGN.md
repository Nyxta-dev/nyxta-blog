# DESIGN.md — nyxta.dev (Schweizer Redaktions-Raster)

Design contract locked to Figma file [`nyxta.dev — Blog & Minimal CMS`](https://www.figma.com/design/ejlrGBHZioqPgYXujy9Pd2). Every public page and CMS view shares this single system. The page grid, the type scale, and the layout of public pages below are newer than the Figma file (December 2026); where they differ, this document wins.

## Direction

- **Product:** Public technical blog on `nyxta.dev` written by Cedric & Tom, paired with a minimal built-in Notion-style Markdown CMS at `/cms` (Nyxta OIDC only).
- **Character:** Factual, typographic, crisp-as-print.
- **World:** Swiss technical journals and specification sheets — pure white paper, deep print ink, hairline rules, and one cobalt/ultramarine press accent.
- **Signature:** Chronological issue numbers (`#01`, `#02`, …) set in a dedicated left gutter + a single `2px` ultramarine signature rule (`#0040C1`) at the masthead top, active navigation indicator, active entry in contents and topic lists, reading progress bar, and active CMS rail.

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

- **Primary Family (UI, Display & Editorial Prose):** `Montserrat` (`400`, `400-italic`, `500`, `600`, `700`) — tight negative tracking (`-0.025em`) on page titles (`text-wrap: balance`), `17px / 1.7` long-form prose (`680px` measure, `text-wrap: pretty`, hyphenated on public pages but never in the editor), and `tabular-nums` for metadata, dates, and counters.
- **Code Only:** `IBM Plex Mono` (`400`, `500`) — exclusively inside `<pre>`, `<code>` blocks, and the raw Markdown editor textarea.
- **Reading rhythm:** A heading belongs to the text below it. Space above / below: `h2` `64 / 12px` (`48 / 12px` on phones), `h3` `40 / 12px`, `h4` `32 / 8px`; `24px` between paragraphs.

Public pages use only these steps (`--text-*` in `src/app.css`):

| Token | Size | Use |
|---|---|---|
| `--text-xs` | `12px` | Tags, captions, field labels, notes in the gutter |
| `--text-sm` | `13px` | Navigation, facts, buttons, text in the right column |
| `--text-md` | `15px` | Excerpts, page decks, headings in the right column |
| `--text-lg` | `17px` | Prose, `h4`, glossary terms |
| `--text-xl` | `20px` | Titles in lists, headings on the axis, article deck, `h3`, quotes |
| `--text-2xl` | `24px` | `h2` in prose, glossary letters |
| `--text-3xl` | `24–32px` | First post on the frontpage |
| `--text-4xl` | `28–44px` | Page title (`h1`) |

## Page Grid

- `1280px` page. An `88px` left gutter holds numbers, labels, and counts. Every title and text starts on one axis behind it, `112px` from the page edge. A right column takes a third of the page.
- Below `961px` the right column moves under the text and keeps the axis. Below `721px` the gutter folds into one line above the title. An article keeps its right column down to `1081px`.
- Global classes in `src/app.css`: `.axis-page`, `.axis-split` (main and right column), `.axis-row` with `.axis-gutter` and `.axis-body`, `.axis-aside`.
- Targets are at least `24px` high and `36–44px` on touch. Links in running text are exempt.
- An active entry carries the `2px` accent rule, never color alone: in dark mode the accent is close to the ink.

## Components

- **Masthead & Footer (`src/lib/components/Masthead.svelte`, `src/lib/components/Footer.svelte`):** `2px` ultramarine top rule, Nyxta wordmark, public library nav (`Beiträge`, `Use Cases`, `Regeln`, `Vorlagen`, `Leitfäden`, `Glossar`, `Suche`, `Über`), theme toggle, and signed-in-only `Redaktion` shortcut. The footer repeats the page grid with three groups: Bibliothek (`Suche`, `RSS-Feed`, `llms.txt`), Projekt (`Über nyxta.dev`, `Kontakt`, `GitHub`, `Nyxta Portal`, `Redaktion`), and Rechtliches (`Impressum`, `Datenschutz`, `Partnerhinweise`).
- **Page Head (`src/lib/components/PageHead.svelte`):** Title on the axis, deck in the right column, strong rule below. Used by frontpage, sections, glossary, search, and contact.
- **Entry Row (`src/lib/components/EntryRow.svelte`, texts and links from `src/lib/entries.ts`):** The shared list element of public pages, from the frontpage to guide steps and related content; only the glossary index has its own. Issue number or label in the gutter, title, excerpt, one quiet line of facts (topic, folder, fields of the type, author, date, reading time). Tags and techniques are the only boxed elements. The whole row opens the entry. `wide` moves the facts into the right column, `lead` sets the first post of the frontpage larger, with its cover.
- **Filter Bar (`src/lib/components/FilterBar.svelte`, `src/lib/filters.ts`):** URL-backed form that works without JS. Keyword and main filters stay visible, the others stand behind „Weitere Filter“, the count stands in the gutter, and each active filter is a tag that removes itself.
- **Editorial Frontpage & Library Sections (`src/routes/+page.svelte`, `src/lib/components/SectionOverview.svelte`, `src/routes/suche/+page.svelte`):** Page head, then one stream of entry rows, newest first. The frontpage keeps sections (when several are visible), topics, tags, RSS, and Markdown access in the right column. Filters for Topic, Folder, Tag, Type, and MITRE ATT&CK, and clean empty states.
- **Glossary Index (`src/lib/components/GlossaryOverview.svelte`):** Letter in the left gutter, term and English name beside the short definition, stacked below `721px`. The sticky letter bar is one `52px` row that scrolls sideways when it does not fit. Letters without entries are lighter, not underlined, and not links.
- **Content Detail (`src/lib/components/ContentDetail.svelte`):** Section and issue number in the gutter, title, deck, one line of facts (including "Zuletzt geprüft am"), tags, and the Compliance "keine Rechtsberatung" callout, then `680px` prose on the axis. The right column holds the type-specific spec sheet (`SpecSheet.svelte`, `Eigenschaften`), the contents (`Inhalt`), which stay visible while reading, and the copy buttons. Below `1081px` the contents become a bar at the top edge that names the current heading and opens as an overlay (`TocBar.svelte`; it only sticks once JavaScript can close it). After the text: sources, "Verwandte Inhalte", "Wird erwähnt in", the newer and older entry with title and excerpt, license, and optional `ai_assist` transparency note. Guided `leitfaden` step view with accessible progress bar, glossary auto-links.
- **Drawings (`src/lib/components/CoverImage.svelte`, `.prose-figure--drawing`):** Stand on the paper without a CSS frame, because a drawing made on an Excalidraw frame brings its own outline. Only thumbnails in the CMS inspector keep a box.
- **Text Page (`src/lib/components/TextPage.svelte`):** Title and prose on the axis for `/about`, `/impressum`, `/datenschutz`, and `/partnerhinweise`.
- **Glossary Card (`src/lib/components/GlossaryCard.svelte`):** Opens at a glossary auto-link (body ink, dotted accent underline). At most `320px` wide, hairline border, `--radius-md`, `--shadow-popover`: term, English name, short definition, and `Zum Glossar`. Sits below the link or flips above it, keeps `16px` to the viewport edge, and never prints.
- **Minimal CMS (`src/routes/cms/+page.svelte`, `src/routes/cms/login/+page.svelte`):** Nyxta OIDC-only login card (`420px`), `304px` hierarchical folder + post sidebar (off-canvas drawer `<960px`) with Git-Sync status, Tiptap Notion-style block editor + raw Markdown + `680px` live preview, unsaved-changes guard + `localStorage` draft recovery, and two-step destructive confirmations inside `Details`.

## Spacing & Radii

- Strict `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Crisp radii: `2px` (`--radius-xs`) for tags/tabs, `4px` (`--radius-sm`) for buttons/inputs/code, `6px` (`--radius-md`) for figures/panels.
- Sentence case everywhere. No decorative eyebrows, no arrows stapled to CTAs, no shadows-on-every-card, no gradients or glows.
