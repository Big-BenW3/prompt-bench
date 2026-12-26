# DESIGN.md — prompt-bench web UI

_Last updated: 2026-12-26_

## Aesthetic direction

Refined utilitarian dark dev-tool. One saturated accent (emerald) on tinted zinc neutrals.
No gradients, no glassmorphism, no marketing chrome — this is an instrument panel for
comparing models, built to be scanned fast and trusted.

## Tokens

| Token | Value | Use |
|---|---|---|
| Background | `#0a0a0b` (zinc-950 tinted) | App shell |
| Panel | `zinc-900/60` on `zinc-800` border | Cards, tables |
| Accent | emerald-500/600 | Primary actions, pass states, focus rings |
| Danger | red-500/400 | Failures, errors |
| Text primary | zinc-50 / zinc-100 | Headings, values |
| Text secondary | zinc-400 / zinc-500 | Labels, meta (never below zinc-500 for body copy) |

## Typography (max 2 families + mono)

- **Display:** Space Grotesk 500/600/700 — page titles, stat numbers (`font-display`, tracking tight)
- **Body:** IBM Plex Sans 400/500/600 — UI copy (`font-sans`, `leading-relaxed`)
- **Mono:** IBM Plex Mono 400/500/600 — model ids, case ids, metrics (`font-mono`, `tabular-nums` for numbers)

Loaded via `next/font/google` in `app/layout.tsx` as CSS variables `--font-sans/-display/-mono`,
mapped in `tailwind.config.js`. Note: Google Fonts are fetched at build time — Docker/CI builds
need network access once.

## Layout rules

- Container `max-w-6xl`, sticky header, `min-h-[100dvh]` shell (never `h-screen`).
- Data surfaces use `divide-y` rows inside one bordered panel — no cards inside cards.
- Dashboard stats use a single divided strip, not a row of equal feature cards.
- Unconfigured providers collapse behind one muted row (`ModelPicker`) — the UI only
  foregrounds what the user can actually run.
- Failure lists group by model + cause signature; identical errors collapse to one row.

## Motion & interaction

- Transitions only (no perpetual animation): hover state changes, `scaleX` pass-rate bars.
- `:focus-visible` emerald outline globally. Native `<details>` for disclosures (keyboard-safe).
- Every interactive element is a real button/label/input — no div-buttons.

## State coverage (required per surface)

- **Loading:** live badge + streamed-result counts on run page; disabled submit while starting.
- **Empty:** "No runs yet…" dashboard state; "Waiting for the first result…" run state.
- **Error:** inline red panel with the provider/validator message verbatim; form errors above the submit button.
- **Success:** finished badge, pass-rate/cost/TTFT summary cards, export actions.

## Content rules

- Concrete copy only ("Clone. Add keys. Test your models against ours.").
- No filler verbs (elevate/seamless/unleash), no emojis in UI chrome (✓/✗/● status glyphs are functional indicators, paired with text labels).
- Numbers always real: computed from stored runs, never placeholder metrics.
