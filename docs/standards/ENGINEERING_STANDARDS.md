# Megalo Maker — Engineering Standards & Industry Best Practices

> **Living Project Rulebook**: This document lives permanently at `docs/standards/ENGINEERING_STANDARDS.md` and is enforced across every feature, test suite, and lint check throughout development.

---

## 1. Modern Web Standards (`docs/standards/`)

### 1.1 Semantic HTML5
- Every page uses proper document landmarks: `<header>`, `<nav aria-label="...">`, `<main id="main-content">`, `<aside>`, `<section>`, `<article>`, and `<footer>`.
- Include a keyboard-accessible **Skip to main content** link as the first focusable element on every route.
- Enforce a strict heading hierarchy: **one `<h1>` per page**, with no skipped heading levels (`h1 → h2 → h3`).
- Use native interactive elements (`<button type="button">`, `<a href>`, `<input>`, `<select>`, `<dialog>`, `<output>`) instead of clickable `<div>`/`<span>` elements.

### 1.2 WCAG 2.2 Level AA Accessibility
- **Color Contrast (1.4.3 & 1.4.11):**
  - Body text: **≥ 4.5:1** contrast ratio; large text (`≥ 18pt` / `14pt bold`) & UI boundaries/icons/sliders: **≥ 3:1** contrast ratio.
  - **Glassmorphism Guardrail (Dreamy Cloud Theme):** Never rely on bare `backdrop-filter: blur(...)` over bright clouds. Always layer a calibrated high-opacity frosted scrim (`rgba(...)`) plus crisp `1px` borders and solid fallback backgrounds so contrast stays **≥ 4.5:1** everywhere.
- **Target Size Minimum (2.5.8):** All interactive controls (buttons, timeline handles, toggle pills, calendar cells) must be at least **24 × 24 CSS px** (target **40–44 px** for primary controls).
- **Focus Appearance & Focus Not Obscured (2.4.11 & 2.4.13):**
  - Always style `:focus-visible` with a high-contrast ring (`>= 2px` outline, `>= 3:1` contrast, `outline-offset: 2px`).
  - Sticky headers, sidebars, and floating timelines must never obscure a focused element (`scroll-margin-block`).
- **Keyboard Operability (2.1.1) & Media Accessibility:**
  - Full keyboard control over media transport (`Space`, `J`/`K`/`L`), timeline scrubber (`ArrowLeft`/`ArrowRight`, `Home`, `End`, `aria-valuetext`), transcript word toggles, and modal dialogs (Escape to close + focus trap + return focus).
  - Live progress updates (transcription, AI clip scanning, NVENC export) announced via polite ARIA live regions (`role="status" aria-live="polite"`).
  - Automated accessibility assertions (`vitest-axe`) required in component tests.

### 1.3 Modern CSS Architecture
- **Explicit Cascade Layers:** Every stylesheet declares and respects:
  ```css
  @layer reset, tokens, base, components, utilities;
  ```
- **Design Tokens:** All colors, radii, elevation, typography, spacing, and blur intensities live in semantic CSS custom properties (`--color-surface-glass`, `--color-text-primary`, `--color-accent`, `--radius-card`, etc.) switched via `data-theme="dreamy"` and `data-theme="dark"`.
- **Container Queries (`@container`):** Modular studio panels (preview player, clip cards, timeline, inspector drawers, calendar grid) use `container-type: inline-size` and `@container` rules so they adapt cleanly to panel resizing.
- **CSS Logical Properties:** Use `inline-size`, `block-size`, `padding-inline`, `padding-block`, `margin-inline`, `margin-block`, `inset-inline-start`, and `border-inline-end` instead of physical left/right/top/bottom properties.
- **Reduced Motion (`prefers-reduced-motion`):** Wrap all ambient cloud drift, glass shimmer, hover lifts, and spring animations in `@media (prefers-reduced-motion: no-preference)` or neutralize them under `@media (prefers-reduced-motion: reduce)`.

---

## 2. Fast First Load & Media Efficiency

- **Asset Pipeline Separation:**
  - Uncompressed source artwork, icons, and backdrops live strictly in `brand-assets/` (never shipped directly to the browser).
  - Optimized runtime assets live in `site/assets/` as compressed **AVIF** (primary), **WebP** (fallback), and **minified SVG** (icons/vectors), generated via `scripts/optimize-assets.mjs`.
- **Zero Layout Shift (CLS `< 0.05`):**
  - Every `<img>`, `<picture>`, `<svg>`, and `<video>` container declares explicit `width` and `height` (or explicit `aspect-ratio` matching its intrinsic geometry).
- **Priority & Lazy Loading:**
  - Largest Contentful Paint (LCP) hero artwork/posters use `fetchpriority="high"` and eager loading.
  - All below-the-fold thumbnails, footage library grids, carousel strips, and clip cards use `loading="lazy"` and `decoding="async"`.
- **Core Web Vitals Targets:** `LCP < 2.0s`, `INP < 100ms`, `CLS < 0.05`.
- **Proxy Media for Instant Scrubbing:** Large 4K/60fps local source videos automatically generate lightweight `720p` H.264 scrubbing proxies + WebP sprite/keyframe thumbnails so browser memory stays low, while final MP4 export always relinks to the original full-resolution master.

---

## 3. Content Studio & NLE Video Engineering Best Practices

- **Non-Destructive Edit Decision List (EDL):**
  - Original user videos are **never modified or overwritten**. All cuts, captions, reframes, hook cards, and SFX cues are stored as serializable JSON EDLs using **integer millisecond timecodes** (avoiding floating-point drift).
  - Support exporting standard **SRT captions** and **EDL / FCPXML** alongside rendered MP4s so projects can migrate into DaVinci Resolve or Premiere Pro anytime.
- **Undo / Redo Command Stack & Autosave:**
  - Timeline/transcript edits flow through an explicit Command Pattern history stack (`Ctrl+Z` / `Ctrl+Shift+Z`) with debounced crash-safe autosave to SQLite.
- **Audio Loudness Compliance (`-14 LUFS`):**
  - Apply FFmpeg EBU R128 loudness normalization (`loudnorm=I=-14:TP=-1.0:LRA=11`) on export so videos match YouTube/TikTok/Reels loudness standards without clipping, while ducking SFX tracks cleanly beneath voice dialogue.
- **Variable Frame Rate (VFR) Protection:**
  - Detect VFR phone/OBS recordings via `ffprobe` and normalize to Constant Frame Rate (CFR) during proxy/export steps to prevent audio-video desync on jump cuts.
- **Social Platform Safe-Zone Overlays:**
  - Provide toggleable `9:16` safe-zone guides in the preview player marking **TikTok**, **Instagram Reels**, and **YouTube Shorts** UI overlays (right-side buttons, bottom captions/usernames, top status bar) so text and hook cards never get covered.
- **Standard NLE Keyboard Shortcuts:**
  - `Space` (Play/Pause), `J`/`K`/`L` (Shuttle Back/Pause/Forward), `←`/`→` (Step), `I`/`O` (Mark In/Out), `X` (Toggle Cut), `Ctrl+Z` / `Ctrl+Shift+Z` (Undo/Redo), `?` (Shortcuts Help Modal).

---

## 4. Test-Driven Development (TDD), Linting & Coverage Gates

- **Strict Red → Green → Refactor Workflow:**
  1. Write practical failing unit/integration/a11y tests **first** specifying behavior and edge cases.
  2. Implement the minimal clean code required to make tests pass.
  3. Refactor while keeping all tests green.
- **Mandatory Coverage Gate: ≥ 95% Across All Four Metrics:**
  - **TypeScript / React (`Vitest` + `@vitest/coverage-v8`):** Hard fail threshold of **≥ 95%** for **statements, branches, functions, and lines**.
  - **Python Media Worker (`pytest` + `pytest-cov`):** Hard fail threshold of **`--cov-fail-under=95`** with branch coverage enabled.
- **Strict Static Analysis (Zero Warnings Policy):**
  - **TypeScript:** `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`, `tsc --noEmit` must pass cleanly.
  - **ESLint:** Strict TypeScript rules + `eslint-plugin-jsx-a11y` (strict) + Next.js core web vitals rules.
  - **CSS Lint (`Stylelint`):** Enforces `@layer` usage, logical properties, valid token references, and reduced-motion discipline.
  - **Python:** `ruff check`, `ruff format --check`, and `mypy --strict`.

---

## 5. Security & Secrets Hygiene

- **Zero Secrets in Repository:**
  - Never commit passwords, API keys, OAuth tokens, `.env*` files, private certificates, SQLite databases containing personal data, or user video files.
  - `.gitignore` explicitly blocks `.env*`, `*.key`, `*.pem`, `data/*.db*`, `media/`, `exports/`, and OS credential artifacts.
  - Optional user API keys (e.g., Gemini API fallback) are stored strictly outside the repository in `%LOCALAPPDATA%\MegaloMaker\secrets.json` (protected via Windows DPAPI encryption) or ignored `.env.local`, and are **never** exposed to client-side JavaScript bundles.
  - An automated secret-scan check runs in the test/verify suite to ensure no accidental credential patterns enter tracked files.
- **Localhost Server Hardening:**
  - **Loopback-Only Binding:** Both Next.js (`127.0.0.1:3000`) and the Python GPU worker (`127.0.0.1:8001`) bind strictly to `127.0.0.1` — never `0.0.0.0`.
  - **Origin / CSRF Protection:** All mutating API routes (`POST`, `PUT`, `PATCH`, `DELETE`) verify the `Origin` / `Referer` header matches `http://localhost:3000` or `http://127.0.0.1:3000`.
  - **Subprocess Injection Prevention:** Every call to `ffmpeg`, `ffprobe`, `agy`, and `yt-dlp` uses `shell: false` with explicit argument arrays and strict parameter whitelisting — never shell string interpolation.
  - **Path Traversal Defense:** All local file reads/writes canonicalize paths via `path.resolve()` and verify `resolved.startsWith(allowedBaseDir)` using UUID-generated internal storage filenames.
  - **HTTP Security Headers:** Enforce strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
