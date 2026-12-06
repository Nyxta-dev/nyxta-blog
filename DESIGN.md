# DESIGN.md — nyxta.dev (Schweizer Redaktions-Raster)

Design contract locked to Figma file [`nyxta.dev — Blog & Minimal CMS`](https://www.figma.com/design/ejlrGBHZioqPgYXujy9Pd2). Every public page and CMS view shares this single system.

## Direction

- **Product:** Public technical journal on `nyxta.dev` written by two developers, paired with a minimal built-in Markdown CMS at `/cms`.
- **Character:** Factual, typographic, crisp-as-print.
- **World:** Swiss technical journals and specification sheets — pure white paper, deep print ink, hairline rules, and one cobalt/ultramarine press accent.
- **Signature:** Chronological issue numbers (`#01`, `#02`, …) set in a dedicated left gutter + a single `2px` ultramarine signature rule (`#0040C1`) at the masthead top, active navigation indicator, reading progress bar, and active CMS rail.

## Color Tokens

### Light (Primary)

| Token | Value | Role |
|---|---|---|
| `--bg-page` | `#FFFFFF` | Primary print canvas |
| `--bg-subtle` | `#F4F5F7` | Code blocks, figure frames, CMS sidebar |
| `--bg-raised` | `#ECEEF2` | Segmented control tracks, hover tint |
| `--ink-primary` | `#101216` | Headlines, body ink (18.7:1 on white) |
| `--ink-secondary` | `#3E434D` | Lead decks, excerpts, nav links (9.9:1) |
| `--ink-muted` | `#5C6370` | Dates, reading time, captions (6.1:1, AA+) |
| `--line-hairline` | `#E2E5EB` | Quiet `1px` dividers |
| `--line-strong` | `#101216` | Major section divider / secondary button border |
| `--accent` | `#0040C1` | Swiss print ultramarine (8.6:1 on white) |
| `--accent-hover` | `#003196` | Primary button hover |
| `--accent-soft` | `#EBF1FF` | Active topic tint |
| `--on-accent` | `#FFFFFF` | Text on ultramarine fill |
| `--status-live` | `#157347` | Published status dot and label |
| `--status-draft` | `#9A5B13` | Draft status dot and label |
| `--status-danger` | `#B91C1C` | Destructive action border and label |

### Dark (Optional Reader Toggle)

| Token | Value | Role |
|---|---|---|
| `--bg-page` | `#101216` | Print ink dark ground |
| `--bg-subtle` | `#171A21` | Code blocks, CMS sidebar |
| `--bg-raised` | `#20242D` | Elevated controls |
| `--ink-primary` | `#F2F4F8` | Primary text |
| `--ink-secondary` | `#C8CDD8` | Secondary text |
| `--ink-muted` | `#9AA2B1` | Meta and captions |
| `--line-hairline` | `#2E3340` | Quiet hairlines |
| `--line-strong` | `#9AA2B1` | Strong dividers |
| `--accent` | `#5A8EFF` | High-contrast ultramarine on dark |
| `--accent-soft` | `#122245` | Active selection tint |

## Typography

All three families are self-hosted via `@fontsource` (zero external font requests):

- **Display & UI Sans:** `Archivo` (`400`, `500`, `600`) — tight negative tracking (`-0.025em`) on `>= 28px` headings only.
- **Editorial Reading Serif:** `Source Serif 4` (`400`, `500`, `600`) — long-form prose (`18px / 30px`, `680px` measure) and lead decks.
- **Technical Monospace:** `IBM Plex Mono` (`400`, `500`) — strictly for issue numbers, slugs, code blocks, dates, and the Markdown editor.

## Spacing & Radii

- Strict `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Crisp radii: `2px` (`--radius-xs`) for tags/tabs, `4px` (`--radius-sm`) for buttons/inputs/code, `6px` (`--radius-md`) for figures/panels.
- Sentence case everywhere. No decorative eyebrows, no arrows stapled to CTAs, no shadows-on-every-card, no gradients or glows.
