# UI reference

## Layout and rhythm
- 4 px base grid; spacing from the token scale only. Related items closer than unrelated ones (proximity carries grouping, not boxes).
- Phone side margins 16 to 24 px. Content width 560 to 720 px for reading, up to 1120 to 1280 px for marketing and dashboards.
- Section rhythm on marketing pages: 64 to 128 px between sections on desktop, 48 to 80 px on phones. Product screens are denser.
- Alignment: one strong left edge per section. Center only short, symmetric content (a closing call to action).

## Type
- One family is enough; two at most (display plus text, or text plus mono for figures). Pairing must have a reason in brand.md.
- Scale from one ratio (1.2 product, 1.25 to 1.333 marketing). Display sizes may skip steps.
- Body 16 px minimum on phones (17 pt iOS). Line length 45 to 75 characters. Line height 1.4 to 1.6 body, 1.0 to 1.15 display.
- Display type gets negative tracking (about -2% to -5% of size); small caps and labels get slight positive tracking.
- Figures: tabular for amounts that line up, proportional in prose.

## Color
- Neutrals carry the interface; one accent carries action and state. Semantic tokens (text, surface, border, action, status), never raw primitives in screens.
- Contrast: 4.5:1 body, 3:1 large text and UI parts, in both themes. Dark theme is designed, not inverted: raise surfaces with lighter fills, reduce saturation, avoid pure black behind long text.
- Status colors never alone: pair with an icon or word.

## Hierarchy
- Three levels per screen. Size and weight first, then color, then position. Muted text for meta, never for the thing users came for.
- One primary action per view; secondary actions quieter (outline or text), tertiary as links.

## Imagery and composition (modern marketing)
- Show the real product. A layered hero (product UI over a photograph, texture or tinted gradient) beats abstract shapes.
- Layers need a reason: a balance card over a scene, a toast showing a live event, a cursor showing collaboration. Each layer tells part of the story.
- Glass (backdrop blur) only over imagery, with contrast checked against the pixels behind it.
- Pill calls to action, a short promo bar, a marquee of categories or customer logos, and editorial numbered sections are current and fine when the content supports them.
- Images: purposeful, consistent treatment (same crop ratio, grade and grain), alt text that says what the image shows.

## Components
- Built from contracts; every state (hover, focus-visible, active, disabled, loading) designed. Targets 44 px on touch.
- Cards only for grouped, repeated, tappable content. Never a card inside a card.
- Icons from one set, one stroke weight, sized to the text they sit beside.
