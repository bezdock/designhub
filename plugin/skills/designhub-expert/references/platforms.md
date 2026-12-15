# Platform reference

Design each platform in its own idiom; share tokens, content and flows, not chrome.

## iOS (Human Interface Guidelines)
- Targets 44 x 44 pt. Body 17 pt; support Dynamic Type to the largest accessibility size (layouts reflow, nothing truncates silently).
- Navigation: tab bar for 3 to 5 top destinations, navigation stack with large titles that collapse on scroll, swipe from the left edge to go back (never override it).
- Sheets for focused tasks, with detents (medium, large) and a grabber; dismiss by swipe down. Action sheets for choices about the current object.
- Respect safe areas (notch, home indicator). Primary actions in reach of the thumb.
- System behaviors users expect: pull to refresh, swipe actions on list rows (with a visible alternative), haptics for success and errors, SF Symbols style icons.

## Android (Material 3)
- Targets 48 x 48 dp. Navigation bar for 3 to 5 destinations on phones, navigation rail on medium widths, drawer on large.
- Top app bar (small, center, medium, large). Predictive back: system back gesture always works and previews the destination.
- Floating action button only for the screen's single primary creative action.
- Bottom sheets, snackbars for brief feedback with an optional single action, dialogs for blocking decisions.
- Edge to edge with insets handled; dynamic color is optional and only when the brief allows it.

## Web
- Mobile first: design at 390 px, then 768 and 1280 as overrides. Nothing scrolls sideways at 320 px.
- Pointer and keyboard both: visible focus, hover never the only way to reveal content, every gesture has a button.
- Real links for navigation (open in new tab works), buttons for actions. Back button restores state and scroll.
- Performance is design: content visible quickly, images sized, no layout shift when fonts and images load.

## Cross-platform rule
Same goals, IA and content; each platform's own navigation, sheets, back behavior, type and targets. DesignHub screens use `platform=` and `@ios` / `@android` overrides for these differences.
