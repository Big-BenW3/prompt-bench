# DESIGN.md — prompt-bench web UI

_Last updated: 2026-12-26_

## Aesthetic direction

Light, refined utilitarian. The landing hero sets the pattern and every app screen
follows it: white dot-grid field, white cards with soft tinted shadows, one violet
accent. Dark surfaces survive only where they earn it — code/output blocks.

## Tokens

| Token | Value | Use |
|---|---|---|
| Background | white / zinc-50 + dot grid (`#e9e9ee` dots, 22px) | Landing + app shell |
| Panel | white, `zinc-200` border, soft shadow `rgba(17,17,19,0.12)` | Cards, tables, windows |
| Accent | violet-600 (hover violet-500) | Primary actions, links, focus rings |
| Pass | emerald-600 on emerald-50 | Passing states only |
| Fail | red-600 on red-50 | Failures, errors |
| Text primary | zinc-900 | Headings, values |
| Text secondary | zinc-500 / zinc-600 | Labels, meta |
| Code | zinc-950 bg, zinc-200 text | Output blocks only |

## Typography (max 2 families + mono)

- **Display:** Space Grotesk 500/600/700 — page titles, stat numbers (`font-display`)
- **Body:** IBM Plex Sans 400/500/600 — UI copy (`font-sans`, `leading-relaxed`)
- **Mono:** IBM Plex Mono 400/500/600 — model ids, case ids, metrics (`tabular-nums`)

Loaded via `next/font/google` in `app/layout.tsx` as CSS variables, mapped in
`tailwind.config.js`. Google Fonts are fetched at build time (Docker/CI need network once).

## Layout rules

- Landing (`/`): full-viewport light hero — center logo tile, dotted constellation
  canvas, floating tilted cards at the edges (desktop only), provider tiles below.
- App routes: `max-w-6xl` column on dot-grid zinc-50, white header/footer, divided rows
  inside single panels — no cards inside cards.
- Unconfigured providers collapse behind one muted row (`ModelPicker`).
- Failures group by model + cause; identical errors collapse to one row.

## Motion (Emil Kowalski principles)

- Press feedback: `.press` — `scale(0.97)` on `:active`, 160ms `cubic-bezier(0.23,1,0.32,1)`.
- Entrances: ease-out only, never ease-in; UI motion stays under 300ms (page-enter 300ms).
- Hero elements stagger 90–110ms apart; floating cards drift on a 7s ease-in-out loop (decorative only).
- Only `transform`/`opacity` animate. `prefers-reduced-motion` disables movement, keeps fades.
- Every interactive element is a real button/link/input with a visible `:focus-visible` ring.

## State coverage (required per surface)

- **Loading:** live badge + streamed counts on run page; disabled submit while starting.
- **Empty:** "No runs yet…" dashboard state; "Waiting for the first result…" run state.
- **Error:** inline red panel with the provider/validator message verbatim.
- **Success:** finished badge, pass-rate/cost/TTFT summary cards, export actions.
