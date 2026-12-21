# Design derivation

```text
Aesthetic signal: Instrument. Precision audio hardware with quiet, tonal software surfaces.
Reference medium: matte graphite faceplate, one backlit LCD window, one ceramic rotary control.
Chrome font: IBM Plex Mono, self-hosted under OFL; 11–13px uppercase labels, short tracking.
Body font: Source Serif 4, self-hosted under OFL; 17px reading text, 28px Spanish target, line-height 1.5.
Display: text numerals in the mono face; no third font or decorative typeface.
Ground: graphite #0F1012 and warm bone #ECE9E2. Neither theme uses pure black or white.
Accents: amber action, cyan Spanish/correctness, plum register, vermilion critical state.
Shape: 10 / 16 / 24px radii; circles are reserved for the recording dial.
Elevation: tonal surface steps, hairline borders, one restrained shadow; no blur or glow.
Motion: one ease curve; only opacity and transform move; reduced-motion collapses durations.
Ornament: text controls and a single family of hand-drawn 1.5px line marks; no emoji.
Hue-separation note: critical states also use an icon and text, never color alone.
Slop check: no gradient, glass, stock illustration, shimmer, confetti, logo imitation, or stacked shadow.
Seed presets: Amber, Cobalt, Sage, Rose are explicit token palettes checked in both themes.
```

The four presets are authored as CSS token overrides and checked by the same contrast gate. This keeps runtime color generation out of the app and makes every shipped value reviewable.

The standalone install icon keeps the dark graphite and amber palette fixed so
its contrast does not depend on an app theme or accent preference. Its two
colors match the default theme tokens; the source token gate intentionally
checks rendered app styles rather than this independent manifest asset.
