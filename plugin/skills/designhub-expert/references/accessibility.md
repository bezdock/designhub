# Accessibility reference (WCAG 2.2 AA)

- Contrast: 4.5:1 normal text, 3:1 large text (24 px, or 18.66 px bold) and essential UI parts (borders of inputs, focus rings, icons that carry meaning). Check both themes and text over imagery.
- Targets: at least 24 x 24 CSS px (2.5.8); design to 44 px (iOS) and 48 dp (Android) on touch.
- Focus: visible, not hidden by sticky headers or sheets (2.4.11), in a logical order that follows reading order.
- Names: every control has an accessible name; icon-only buttons get a label. Images get alt text that says what matters, decorative ones are hidden.
- Structure: one h1 per screen, headings in order, landmarks (header, nav, main), lists as lists.
- Motion: respect reduced motion (swap movement for fades, stop loops). Nothing flashes more than 3 times a second.
- Gestures and dragging have single-pointer alternatives (2.5.7). Swipe actions have a visible button.
- Forms: labels tied to fields, errors announced and described in text, input kept after an error, no time limits without a way to extend.
- Text resize: layouts survive 200 percent zoom on web and the largest Dynamic Type on iOS without clipping.
- Help and authentication: consistent help location (3.2.6); no puzzles or memory tests to sign in (3.3.8); do not ask for the same information twice (3.3.7).
- Color is never the only signal.
