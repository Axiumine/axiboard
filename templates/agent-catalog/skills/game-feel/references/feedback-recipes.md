# Feedback recipes

Contents:
1. The trauma model and tuning ranges
2. Easing cheat sheet
3. The rest of the feedback menu (flash, knockback, number pop, particles, freeze)
4. Accessibility toggles

## 1. The trauma model (why shake feels good)

Track a single `trauma` value in `[0, 1]`. Events **add** trauma; it **decays** linearly each
frame. The actual shake amount is `trauma^2` (or `trauma^3`) so:

- small/frequent events barely nudge the screen (low trauma, squared → tiny),
- big events punch hard (high trauma, squared → near full),
- shake **always ends** on its own because trauma decays to 0.

Offset and rotation are `max_* * shake * noise(t)`. Sample a noise function or summed sines
across time — never a fresh `rand()` per frame, which produces a harsh buzz instead of a shake.

```ts
// 1D noise-like sampler without a library: layered sines at incommensurate rates, in [-1, 1].
const shakeAxis = (seed: number, t: number): number =>
  0.6 * Math.sin(t * 11 + seed) + 0.4 * Math.sin(t * 23 + seed * 2);
```

Tunable starting points: `max_offset = (8..16, 6..10) px`, `max_roll = 0.05..0.12 rad`,
`decay = 1.0..1.5` trauma/sec, per-hit trauma `0.15` (light) → `0.8` (heavy).

## 2. Easing cheat sheet — which curve for which job

| Goal | Ease | Notes |
|------|------|-------|
| UI/element "pop" in | back, out | shoots past target, settles back |
| Bouncy, lively land | elastic or bounce, out | use sparingly; reads as cartoonish |
| Settle / decelerate | cubic or quad, out | the default for "comes to rest" |
| Anticipation / wind-up | cubic, in | slow start before a fast action |
| Smooth A→B both ends | sine, in-out | camera moves, menu slides |

Use the tweens of the library the project already has; otherwise a few easing functions like
`backOut` in SKILL.md are enough. Keep the *curve choice* the same regardless of tool.

## 3. The rest of the feedback menu

- **Flash:** turn the sprite white for 1–3 frames on hit, then restore. A multiplicative tint
  cannot whiten. On Canvas 2D, draw the sprite to a spare canvas, set
  `globalCompositeOperation = 'source-atop'` and fill it white, then draw that canvas. In a
  shader, mix the colour toward white by a per-sprite uniform. Phaser and PixiJS have their
  own tint or filter options: check the installed version.
- **Knockback:** apply an impulse away from the hit normal, clamped and short; keep
  the physics step stable. Pair with brief control lockout, not a long one.
- **Number/text pop:** spawn a damage number that rises, fades, and eases out; randomize the
  horizontal drift so stacked hits fan out.
- **Particles:** a short burst at the contact point (sparks, dust, debris). Consider pooling if
  profiling shows frame spikes during bursts.
- **Freeze frame:** the hit-stop in the body; scale duration to importance (0.04 s light →
  0.15 s heavy). Optionally freeze only the attacker+target, not the whole world.
- **Anticipation & follow-through:** a tiny wind-up before a big action and a settle after read
  as weight; this is animation work more than code.
- **Chromatic/vignette/zoom punch:** post-process nudges for big moments; keep brief.

## 4. Accessibility (ship these toggles)

- **Reduce screen shake** (scale trauma output by a 0–100% setting, default ~60–80%).
- **Reduce/disable flashing** (photosensitivity) — replace white flashes with a static tint.
  Even with flashing on, keep any large-area flash at or under three flashes in any one-second
  window ([WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)
  general flash threshold; [Xbox Accessibility Guideline 118](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/118),
  Photosensitivity).
- **Reduce camera motion** — cut shake roll and zoom punches.

Put these in the settings menu. `matchMedia('(prefers-reduced-motion: reduce)')` is a good
default for the motion options.

_Changed from the original: see LICENSE.txt._
