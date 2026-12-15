# Motion reference

Motion explains change: where something came from, where it went, what caused it. If it explains nothing, cut it.

- Durations: 100 to 150 ms for small state changes, 200 to 300 ms for screen and sheet transitions, 400 to 600 ms for a first-view entrance. Exits about 20 to 30 percent faster than entrances.
- Easing: decelerate (ease-out, emphasized curves) for things arriving, accelerate for things leaving, standard for moves within the screen. No linear easing except continuous loops (marquee, progress).
- Entrances: animate a group once (the hero, a card stack), not every item. Stagger at most 3 or 4 items, 40 to 60 ms apart.
- Navigation: push and pop along the reading direction, sheets rise from the bottom, dialogs scale and fade from the center. Match the platform's own transitions on native.
- Feedback: pressed states within 100 ms; success and error confirmations brief and accompanied by text (and haptics on native).
- Loops: a marquee or ambient motion is decoration; keep it slow, pause it for reduced motion, and never put content users must read in it alone.
- Reduced motion: replace movement with opacity changes; keep meaning.
- Performance: animate transform and opacity; avoid animating layout, blur radius or large shadows.
- In DesignHub, motion is tokens: `motion.transition.*` with a preset and a reduced-motion fallback. `enter=` uses a transition token.
