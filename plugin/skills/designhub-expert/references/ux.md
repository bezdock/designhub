# UX reference

## Journeys
- Start from the user's goal and context (brief.md), not from screens. One journey per goal: trigger, steps, success, failure paths.
- Count taps for the key task and cut them. A frequent task should take 3 steps or fewer from launch.
- Design the failure paths with the same care: wrong input, no network, permission denied, partial success, timeout.
- Defaults decide most outcomes: pick the right default (currency, date, split) so most users never change it.

## Information architecture
- 3 to 5 top destinations. On phones: tab bar (iOS) or navigation bar (Android). Larger widths: sidebar or rail.
- Name destinations by what users do or find there, in their words. No "Hub", "Center", "Explore" unless content really is exploratory.
- Depth: push for drill-down, sheets for short focused tasks that return, dialogs only for decisions that block.
- Search when there are more than about 30 items of a kind or users arrive with a name in mind.

## Screens and states
- Every screen states its job in the first screenful. Primary action visible without scrolling on phones.
- States: loading (skeleton matching layout, never a lone spinner for content), empty (why it is empty plus the action that fills it), error (what happened, what to do, keep user input), partial, offline, long text, zero and huge numbers, right-to-left if the brief lists those languages.
- Lists: most important info on the left or first line, secondary as meta, numbers right-aligned in tabular figures. Rows are tappable as a whole.
- Destructive actions: undo beats confirm. Confirm only what cannot be undone, and name the object ("Delete Lisbon trip").

## Forms
- One column. Labels above fields, always visible. Placeholder is an example, never the label.
- Ask only what is needed now. Smart defaults, autofill tokens, the right keyboard (numeric, email).
- Validate on blur or submit, not on every keystroke. Errors next to the field, in words that say how to fix it.
- Primary button names the outcome ("Add expense"), disabled only while it cannot work and with a reason nearby.

## Onboarding
- Let people do the task first; ask for sign-up when there is something to save.
- Permissions in context, right before the feature that needs them, with the benefit stated.
- No carousels of feature promises. One clear first action.

## Heuristics (Nielsen, still right)
Visibility of status; match the user's words; user control and undo; consistency with platform; error prevention; recognition over recall; shortcuts for experts; minimal design; clear error recovery; help in context.
