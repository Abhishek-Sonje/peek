# Peek Design System (Apple-Inspired Minimalism)

## 1. Visual Theme & Atmosphere

Peek’s design system adapts Apple’s benchmark for premium digital minimalism into a high-contrast, monochrome **“Live Stage”** experience. Pure white, soft off-white, and obsidian black carry the entire interface, while a razor-thin accent of **Signal Vermilion** (`#FF4D1A`)—drawn directly from the Peek Eyes icon—signals live voice tracking, webcam alignment, and active states.

Rather than explaining features with walls of text, the UI steps back so interactive product stages (webcam-aligned teleprompter, draggable invisibility curtain, voice-sync ribbon) prove what Peek does immediately.

**Key Characteristics:**
- Monochromatic `#FAFAFA` / `#FFFFFF` and `#0A0A0A` surfaces with `< 5%` orange accent usage
- Clean neo-grotesque display typography paired with crisp monospace telemetry readouts
- Interactive product stages instead of static marketing illustrations
- Aggressive whitespace, hairline `1px` borders, and tactile micro-interactions

---

## 2. Color Palette & Roles

### Primary (Interactive & Brand)
- **Obsidian Ink** (`#0A0A0A`): Primary CTA buttons (`Download for Windows`), primary headings, dark monolith CTA card, floating teleprompter pill
- **Obsidian Hover** (`#1F1F23`): Hover state for dark primary buttons

### Signal Accent (< 5% of Viewport)
- **Signal Vermilion** (`#FF4D1A`): Active spoken-word highlight, live mic/status dot, split-screen invisibility slider handle, Peek Eyes icon outline, and subtle hover indicators
- **Vermilion Deep** (`#E6410E`): Active/pressed accent state and gradient stop for the Peek icon

### Neutral Scale
- **Text Primary** (`#0A0A0A`): Headlines, active teleprompter words, primary UI labels
- **Text Secondary** (`#6B6B70`): Subheadlines, body copy, captions, inactive nav links
- **Text Tertiary** (`#A1A1A6`): Unspoken/upcoming teleprompter text, footnotes, disabled states

### Surface & Borders
- **Canvas Light** (`#FAFAFA`): Primary page background (softer than pure white)
- **Surface Pure** (`#FFFFFF`): Elevated bento cards, interactive stage frames, inverted CTA buttons on dark sections
- **Surface Subtle** (`#F5F5F7`): Secondary pill buttons, inactive toggles, eyebrow badges
- **Hairline Border** (`#E5E5E7`): Crisp `1px` structural dividers (replaces heavy drop shadows)
- **Dark Monolith BG** (`#0A0A0A`): Final CTA card and floating Peek teleprompter overlay

### Semantic / Status
- **Live / Active** (`#FF4D1A`): Live voice sync, active capture-exclusion indicator
- **Offline / Local** (`#0A0A0A` on `#F5F5F7`): Local-only AI badge (`0 KB Sent`)

---

## 3. Typography Rules

### Font Family
- **Display & UI:** `Inter` or `Geist Sans` (Fallback: `-apple-system, BlinkMacSystemFont, sans-serif`)
- **Telemetry / Specs:** `JetBrains Mono` or `Geist Mono` (Fallback: `ui-monospace, SFMono-Regular, monospace`)

### Hierarchy
| Role | Font | Size | Weight | Line Height | Letter Spacing | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero** | Inter / Geist Sans | `64px–76px` | `700` | `1.04` | `-0.035em` | Tight, high-impact hero (`Never break eye contact.`) |
| **H1 (Section)** | Inter / Geist Sans | `44px–52px` | `600` | `1.1` | `-0.025em` | Section headlines (`You see it. They don't.`) |
| **H2 (Sub)** | Inter / Geist Sans | `28px–32px` | `600` | `1.2` | `-0.02em` | Monolith CTA & feature titles |
| **H3 (Card)** | Inter / Geist Sans | `18px–20px` | `600` | `1.3` | `-0.01em` | Bento card titles |
| **Body** | Inter / Geist Sans | `16px–17px` | `400` | `1.6` | `0` | Concise 1–2 line descriptions |
| **Eyebrow / Spec** | JetBrains Mono | `11px–12px` | `500` | `1.4` | `0.06em` | Uppercase telemetry (`142 WPM`, `0 KB SENT`, `WIN 10 & 11`) |
| **Footer Display** | Inter / Geist Sans | `clamp(80px, 18vw, 240px)` | `900` | `0.85` | `-0.05em` | Full-width `PEEK` curtain-drop wordmark |

### Principles
- Keep copy ruthlessly brief—headlines under 6 words, subheadlines under 2 lines.
- Use monospace strictly for verifiable technical specs and live demo telemetry.

---

## 4. Component Stylings

### Buttons
- **Primary (Light Surface):** bg `#0A0A0A`, text `#FFFFFF`, padding `12px 24px`, radius `9999px` (pill), font `15px / 500`, includes subtle Windows icon.
- **Primary (Dark Monolith):** bg `#FFFFFF`, text `#0A0A0A`, padding `14px 28px`, radius `9999px`, subtle `#FF4D1A` dot or icon accent on hover.
- **Secondary / Ghost:** bg `#FFFFFF` or `#F5F5F7`, text `#0A0A0A`, border `1px solid #E5E5E7`, padding `12px 22px`, radius `9999px`.
- **Tactility:** All buttons scale subtly on press (`active:scale-[0.98]`).

### Navigation Bar
- Sticky floating frosted-glass bar (`rgba(250, 250, 250, 0.82)`, `backdrop-filter: blur(14px)`), `1px solid #E5E5E7` bottom hairline, height `56px`.
- **Left:** Peek Eyes SVG icon + lowercase `peek` wordmark.
- **Center:** Quiet links (`How it works`, `Features`, `Privacy`, `FAQ`).
- **Right:** Solid `#0A0A0A` pill `Download for Windows` + muted monospace `v1.0`.

### Bento Grid Cards
- bg `#FFFFFF` on `#FAFAFA` page canvas, border `1px solid #E5E5E7`, radius `20px`, padding `32px`.
- **Hover:** Border transitions smoothly from `#E5E5E7` to `#0A0A0A` (no heavy drop shadows).
- **Content:** Minimalist interactive micro-demos (e.g., `Offline Mode` toggle, webcam sightline vector diagram, `Land Where You Left` cursor bookmark, `< 2% CPU` native Windows readout).

### Signature Interactive Components
1. **Hero Live Stage:** Minimalist Windows desktop frame with the dark translucent **Peek Teleprompter Pill** docked directly below the top-center webcam bezel. Active words highlight in `#FF4D1A` with a live waveform and monospace WPM readout.
2. **Split-Screen Invisibility Curtain:** Full-width interactive comparison (`YOUR SCREEN` vs. `THEIR VIEW`) divided by a vertical `#FF4D1A` handle. Dragging across the Peek overlay makes it vanish completely on the broadcast side.
3. **Voice-Sync Ribbon:** Horizontal live-tracking script bar demonstrating pause detection (`Pause detected · Holding line · Snaps back when you speak`) with `#FF4D1A` active word focus.
4. **Obsidian Monolith CTA:** Full-width rounded dark container (`#0A0A0A`, `radius: 32px`) with centered Peek Eyes icon, pure white headline (`Say it like you mean it.`), inverted white pill CTA, and muted monospace system specs.
5. **Curtain Drop Footer:** Massive full-width `PEEK` wordmark with the Peek Eyes icon integrated into the `EE` (pupils subtly track the mouse cursor), paired with a bottom-right `Simulate Screen Share` toggle easter egg.

---

## 5. Layout Principles

### Spacing System
- **8px** — Icon-to-label gaps, tight telemetry groups
- **16px** — Compact card internals, pill padding
- **24px** — Grid gutters, element stacks
- **32px** — Bento card padding
- **64px** — Sub-section spacing
- **96px–120px** — Major section separation (Hero → Split Curtain → Voice Sync → Bento → Monolith)

### Grid & Container
- **Max Width:** `1040px` for primary content and interactive stages (`1120px` max for the 4-column Bento Grid).
- **Bento Grid:** 4-column desktop grid (or asymmetric 2-col / 1-col / 1-col / 2-col), `20px` gutters.

### Border Radius Scale
- **Sm (`10px`):** Inputs, small UI mockups, toggles
- **Md (`20px`):** Bento cards, split-screen frame
- **Lg (`32px`):** Obsidian Monolith CTA container
- **Full (`9999px`):** All CTA buttons, eyebrow badges, floating Peek teleprompter pill

---

## 6. Depth, Elevation & Motion

| Level | Treatment | Use |
| :--- | :--- | :--- |
| **Flat** | `none` | `#FAFAFA` page canvas |
| **Card** | `1px solid #E5E5E7` | Bento cards, stage containers |
| **Nav** | `backdrop-filter: blur(14px)` | Sticky top navigation |
| **Teleprompter Pill** | `0 20px 50px rgba(0, 0, 0, 0.25)` | Floating Peek overlay inside desktop mockups |

### Motion Guidelines
- **Easing:** Precision Apple-style curve `cubic-bezier(0.16, 1, 0.3, 1)` for entrances and fades.
- **Physics:** Taut spring physics for the split-screen invisibility slider and voice-sync word snapping. Avoid bouncy or playful cartoon animations.

---

## 7. Do's and Don'ts

### Do
- Keep Signal Vermilion (`#FF4D1A`) strictly under 5% of the viewport so every orange pixel draws immediate focus.
- Use crisp `1px solid #E5E5E7` borders and `#FAFAFA` / `#FFFFFF` surface contrast instead of heavy blurred shadows.
- Let interactive demos prove webcam alignment, local AI, and capture exclusion.

### Don't
- Don't use generic SaaS gradients, purple/blue AI glows, or floating 3D illustrations.
- Don't use `#0071E3` (Apple Blue)—Peek’s interactive language is strictly Obsidian Black (`#0A0A0A`) and Signal Vermilion (`#FF4D1A`).
- Don't clutter cards with long paragraphs; pair a sharp 4-word title with a visual micro-interaction.

---

## 8. Responsive Behavior

| Breakpoint | Width | Key Changes |
| :--- | :--- | :--- |
| **Mobile** | `0–767px` | Single-column stack, touch-draggable invisibility slider, `44px` minimum tap targets |
| **Tablet** | `768–1023px` | 2-column Bento grid, scaled hero typography via `clamp()` |
| **Desktop** | `1024px+` | Full 4-column Bento grid, full interactive desktop stage, cursor-tracking footer eyes |

---

## 9. Agent Prompt Guide

### Quick Color Reference
- **Canvas:** `#FAFAFA`
- **Card Surface:** `#FFFFFF`
- **Border:** `#E5E5E7`
- **Primary / Dark BG / Primary CTA:** `#0A0A0A`
- **Secondary Text:** `#6B6B70`
- **Signal Accent (< 5%):** `#FF4D1A`

### Implementation Checklist
1. All primary buttons are pill-shaped (`rounded-full`), `#0A0A0A` on light surfaces and `#FFFFFF` on dark surfaces.
2. Orange (`#FF4D1A`) is reserved strictly for active spoken words, live status dots, the split-screen handle, and the Peek Eyes icon.
3. Use `Inter` / `Geist Sans` with tight negative tracking for headlines, and `JetBrains Mono` for all technical specs (`142 WPM`, `0 KB Sent`, `Win32 Display Capture Exclusion`).
4. Include the 5 core sections: **Live Hero Stage**, **Split-Screen Invisibility Curtain**, **Voice-Sync Ribbon**, **Local/Native Bento Grid**, **Obsidian Monolith CTA**, and **Cursor-Tracking `PEEK` Footer**.