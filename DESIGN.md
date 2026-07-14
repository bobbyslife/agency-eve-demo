# Agency Design System

## 1. Atmosphere & Identity

Agency feels like a warm, creative producer who lives inside Slack — approachable enough to chat with, sharp enough to run procurement. The signature is **playful structure**: generous rounded corners, a creamy paper background, cheerful accent patches of green/lavender/orange/yellow, and tight, heavy typography that reads confident without being corporate. Everything looks slightly tactile, as if the interface were built from cardstock, sticky notes, and a few well-placed stickers.

## 2. Color

### Palette

| Role | Token | Light | Usage |
|------|-------|-------|-------|
| Surface/primary | `--paper` | `#fbf8ef` | Main page background |
| Surface/secondary | `--paper-2` | `#f2eee4` | Panels, FAQ background, footer links |
| Surface/soft | `--soft` | `#e9e2d6` | Soft separators, secondary buttons |
| Text/primary | `--ink` | `#171612` | Headlines, body, primary text |
| Text/secondary | `--muted` | `#5d584d` | Captions, hints, secondary copy |
| Border/subtle | `--soft` | `#e9e2d6` | Card borders, dividers |
| Accent/primary | `--green` | `#cce69d` | Primary CTA buttons, success highlights |
| Accent/secondary | `--blue` | `#329dff` | User/message accents, links |
| Accent/tertiary | `--orange` | `#dd7a28` | Decorative dots, energetic accents |
| Accent/quaternary | `--lav` | `#c8b0de` | Card backgrounds, decorative accents |
| Accent/highlight | `--yellow` | `#f6d665` | Brand mark, highlights |
| Status/error | `--red` | `#d94f4d` | Error states, footer brand block |
| Status/success | `--green` | `#cce69d` | Success states, confirmations |

### Rules

- Backgrounds are warm paper tones. Avoid cool greys.
- Accent colors are used both functionally (green CTA) and decoratively (lavender/orange/yellow cards, dots, marks).
- Heavy black ink (`--ink`) is the only text color for primary content; `--muted` is for secondary text only.
- No pure white unless it is an intentional card lift; even cards use `--paper-2` or a pastel accent.

## 3. Typography

### Scale

| Level | Size | Weight | Line Height | Tracking | Usage |
|-------|------|--------|-------------|----------|-------|
| Display | `clamp(52px, 7.6vw, 108px)` | 900 | 0.9 | -0.075em | Hero headline |
| H1 | `clamp(42px, 5vw, 76px)` | 900 | 0.92 | -0.075em | Section titles |
| H2 | `48px` / `3rem` | 900 | 1.0 | -0.07em | FAQ/panel titles |
| H3 | `46px` / `2.875rem` | 900 | 0.9 | -0.08em | Large card titles |
| Subtitle | `clamp(20px, 2.3vw, 31px)` | 800 | 1.18 | -0.04em | Lead paragraphs |
| Body/lg | `22px` / `1.375rem` | 750 | 1.25 | -0.035em | Section copy |
| Body | `18px` / `1.125rem` | 800 | 1.2 | 0 | Buttons, nav links |
| Body/sm | `15px` / `0.9375rem` | 700 | 1.6 | 0 | Card body, hints |
| Caption | `13px` / `0.8125rem` | 900 | 1.3 | 0.05em | Eyebrows, labels, uppercase |

### Font Stack

- Primary: `"Inter", system-ui, -apple-system, "Segoe UI", sans-serif`
- Weights loaded: 500, 600, 700, 800, 900

### Rules

- Use heavy weights (800–900) for headlines, eyebrows, and CTAs.
- Negative tracking on all display and headline type.
- Body text never goes below 13px.
- No serif fonts.

## 4. Spacing & Layout

### Base Unit

All spacing derives from a base of **4px**.

| Token | Value | Usage |
|-------|-------|-------|
| `--space-1` | 4px | Icon-to-label gaps |
| `--space-2` | 8px | Inline gaps, eyebrow padding |
| `--space-3` | 12px | Card inner gaps |
| `--space-4` | 16px | Standard padding |
| `--space-5` | 20px | Card padding, section inner spacing |
| `--space-6` | 24px | Panel padding |
| `--space-8` | 32px | Page outer padding (mobile) |
| `--space-10` | 40px | Card padding (desktop) |
| `--space-12` | 48px | Decorative gaps |
| `--space-16` | 64px | Major section breaks |
| `--space-20` | 80px | Hero spacing |
| `--space-24` | 96px | Section vertical padding (desktop) |

### Grid

- Max content width: `1160px`
- Page horizontal padding: `clamp(18px, 5vw, 76px)`
- Breakpoints: mobile `850px` (primary), desktop `1160px` max-content

### Rules

- No magic numbers. Spacing values map to the 4px scale.
- Generous section padding (`95px` top/bottom on desktop, `68px` on mobile).
- Asymmetric decorative placement is intentional.

## 5. Components

### Pill Button

- **Structure**: inline-flex, gap 8px, align center, rounded 999px, heavy font-weight (900 for primary, 800 for secondary).
- **Variants**:
  - Primary: background `--green`, ink text, shadow `0 10px 20px rgba(112,137,64,.18), var(--inset)`.
  - Secondary: background `--soft`, ink text, shadow `var(--inset)`.
- **Spacing**: padding `17px 27px` for primary, `13px 20px` for secondary.
- **States**: hover lifts slightly (`transform: translateY(-1px)`), opacity transition.
- **Accessibility**: focus outline via browser default or explicit ring.

### Card

- **Structure**: rounded rectangle, heavy shadow, optional colored background.
- **Variants**:
  - Large panel: `border-radius: 46px`, padding `24px`, background `--paper-2`, shadow `var(--inset)`.
  - Feature card: `border-radius: 38px`, padding `28px`, background pastel accent (`--lav`, `--orange`, `--brown`), shadow `var(--shadow)`.
  - Compact card: `border-radius: 28px`, padding `18px`, white background, shadow `var(--inset)`.
- **Spacing**: internal gaps of 12–14px.

### Wordmark

- **Structure**: inline-flex, gap 10px, align center.
- **Mark**: 34px circle, background `--yellow`, with an ink SVG icon or glyph.
- **Text**: "Agency", font-weight 900, letter-spacing -0.05em, size 24px.

### Eyebrow

- **Structure**: inline-flex, gap 8px, align center, rounded 999px.
- **Style**: background `rgba(255,255,255,0.7)`, border `1px solid rgba(0,0,0,0.06)`, padding `8px 14px`, font-size 13px, font-weight 900, color `--muted`.

## 6. Motion & Interaction

### Timing

| Type | Duration | Easing | Usage |
|------|----------|--------|-------|
| Micro | 120ms | ease-out | Button press, hover lift |
| Standard | 200ms | ease-in-out | Panel/card transitions |
| Decorative | 7s | ease-in-out | Floating sparkles/dots |

### Rules

- Only animate `transform` and `opacity`.
- Every button has a hover state.
- Decorative floating elements use slow, looping transforms.
- Respect `prefers-reduced-motion`: disable decorative floating animation when set.

## 7. Depth & Surface

### Strategy: Mixed

Use tonal shifts for backgrounds, soft borders for cards, and layered shadows for floating elements.

### Shadows

| Level | Value | Usage |
|-------|-------|-------|
| Prominent | `0 18px 45px rgba(43,35,21,.13), 0 3px 10px rgba(43,35,21,.1)` | Floating cards, phone mockup |
| Inset | `inset 0 1px 0 rgba(255,255,255,.6), 0 2px 6px rgba(39,30,12,.14)` | Buttons, panels, soft cards |

### Borders

- Default: `1px solid rgba(0,0,0,0.06)` for eyebrows and subtle cards.
- Dashed: `1px dashed #debd58` for highlighted brief blocks.

### Surface treatment

- Backgrounds are warm paper tones (`--paper`, `--paper-2`).
- Elevated cards use pastel accent fills or `--paper-2` with inset shadow.
- Floating decorative elements use prominent shadow.
