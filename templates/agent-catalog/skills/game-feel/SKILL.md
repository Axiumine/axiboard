---
name: game-feel
description: "Adds juice to a working mechanic in a browser game: trauma-based screen shake, hit-stop, eased tweens, squash and stretch, and knockback, in TypeScript. Use when the game feels flat, weightless or not punchy, or hits and jumps should feel satisfying. Not for coyote time, input buffering, camera follow or HUD layout."
---

# Game feel (juice)

Make a working action feel as good as it plays. A footfall sound, a moment of stillness
or a small puff of dust can tell the player exactly when they landed. Keep visual changes
off collision bodies. Hit-stop changes simulation time, so test input and timers too.

## When to use

- A hit, jump, landing, dash, pickup, death or button press works but feels weak.
- Adding or tuning shake, hit-stop, easing, squash and stretch, flash, knockback, number pops.
- Deciding how much juice is enough, and adding reduce-shake and reduce-flash options.

**Not this skill:** jump controller math, generic input buffering and rebinding, camera
follow, deadzones and look-ahead (which own the camera position; this skill only adds an
offset), audio mixing, shader effects, and a library's full tween and particle APIs.

## Workflow

1. **Find the event.** Try the interaction with effects off. Does the input register
   on time? Can the player tell whether it worked? Hook a real state change such as `hit`,
   `landed` or `picked_up`. If the mechanic emits none, add an event or callback first
   instead of polling. If prediction or rollback replays it, suppress duplicate cues.
2. **Give each event a tier** (table below) and fire that tier's bundle from one
   `feedback(tier, pos)` call, so the whole game stays proportional. Start with 2-3
   channels and add one at a time until the event reads. A tiny change in pose can do more
   for a jump than a camera shake. Save hit-stop and strong shake for the medium and large tiers.
3. **Ease everything that moves.** Overshoot (`back`) for pops, ease-out for settling,
   ease-in only for anticipation. Keep direct control responsive. During a freeze, shake
   decay and UI tweens run on real time. The frozen pose does not.
4. **Ship accessibility toggles**: shake strength 0-100 %, reduce flashing and reduce camera
   motion ([recipes](references/feedback-recipes.md)). With all three reduced, and with
   sound muted, the outcome must still read.
5. **Verify with a test, then by eye.** Fire the event twice 30 ms apart. Assert that time
   scale is back to its pre-hit value (1.0 in normal play) once the longer stop ends,
   trauma reaches 0 within `1 / decay` real seconds even at time scale 0, and every scale
   tween ends at its rest value. Keep these effects in functions that take time as an
   argument, so the test does not need a canvas. Change scenes mid-effect and check the same values. Then
   ask the user to play and report whether the hit reads, whether anything feels nauseating
   and whether a late input during the freeze registers when play resumes.

## Tiers

| Tier | Trauma | Hit-stop | Particles | Extra | Example events |
|------|:------:|:--------:|:---------:|-------|----------------|
| small | 0.10-0.20 | none | 0-4 | tick SFX | footstep, coin, UI hover |
| medium | 0.30-0.50 | 0.04-0.06 s | 6-12 | flash | normal hit, landing, pickup |
| large | 0.70-1.00 | 0.10-0.15 s | 20-40 | flash, zoom, number | crit, boss hit, death, explosion |

## Patterns

TypeScript with no library, to plug into the game's own loop. Times are in seconds. `realDt`
is the real time of the frame; the simulation gets `realDt * timeScale`. If the framework has
its own time scale, camera shake or tweens, use those and keep the rules below.

### 1. Screen shake from decaying trauma

```ts
export class Shake {
  trauma = 0;
  private t = 0;
  strength = 0.7;           // the player's setting, 0..1
  decay = 1.2;              // trauma lost per second
  maxX = 12;
  maxY = 8;
  maxRoll = 0.06;           // radians

  add(amount: number): void {
    this.trauma = Math.min(this.trauma + Math.max(0, amount), 1);
  }

  // Call once per drawn frame with REAL time, so it settles during hit-stop too.
  update(realDt: number): { x: number; y: number; roll: number } {
    this.trauma = Math.max(this.trauma - this.decay * realDt, 0);
    const s = this.trauma * this.trauma * this.strength;
    this.t += realDt * 30;
    return {
      x: this.maxX * s * Math.sin(this.t * 1.7),
      y: this.maxY * s * Math.sin(this.t * 2.3),
      roll: this.maxRoll * s * Math.sin(this.t * 1.1),
    };
  }
}
```

Add the result to the camera transform when drawing (`ctx.save()`, `translate`, `rotate`,
draw the world, `ctx.restore()`), after camera follow. Never write it into positions the
simulation reads.

### 2. Hit-stop that survives overlapping hits

Use **one owner** for game speed. If a pause or slow-motion system already manages it, add the
effect there. A hit during slow motion should never speed the game up. For multiplayer,
consider local visual feedback instead of slowing the simulation.

```ts
export class GameSpeed {
  base = 1;                 // pause (0) and slow motion are set here
  private left = 0;
  private slow = 1;

  hitStop(duration = 0.08, slow = 0.05): void {
    if (duration <= 0) return;
    this.slow = this.left > 0 ? Math.min(this.slow, slow) : slow;
    this.left = Math.max(this.left, duration);
  }

  // Returns the time scale of this frame, then consumes real time.
  update(realDt: number): number {
    const scale = this.left > 0 ? Math.min(this.base, this.slow) : this.base;
    this.left = Math.max(0, this.left - realDt);
    return scale;
  }
}
```

With a fixed-step loop, multiply the time added to the accumulator by the returned scale.
Reset on scene change (`new GameSpeed()`).

### 3. Squash, stretch and overshoot

```ts
export const backOut = (p: number): number => {
  const m = p - 1;
  return 1 + 2.70158 * m * m * m + 1.70158 * m * m;
};

// Drawing scale after a pop: starts squashed, overshoots, rests at exactly 1.
export function popScale(age: number, duration = 0.18): { x: number; y: number } {
  if (age >= duration) return { x: 1, y: 1 };
  const k = backOut(Math.max(0, age) / duration);
  return { x: 1.25 - 0.25 * k, y: 0.8 + 0.2 * k };
}
```

Apply it to the drawn sprite only, so collision stays unchanged, and restart `age` at 0 on a
new pop instead of stacking scales.

## Gotchas

- **Shaking the body instead of the camera** desyncs collision and aim. Shake the camera offset
  or a visual-only pivot.
- **Random offset every frame** buzzes like static. Use noise or summed sines under a decaying
  trauma value.
- **Hit-stop never ends** when its countdown runs on scaled game time, which does not advance
  at time scale 0, and barely at 0.05. Count real time.
- **Overlapping hit-stops** (two hits 30 ms apart) let the first timer restore time during the
  second freeze. Share one deadline and restore the speed that was active before the first hit.
- **Shake freezes off-centre during hit-stop** when it decays with scaled delta. Decay with real
  time.
- **UI and menu tweens crawl during hit-stop.** Drive them with real time.
- **A game time scale does not slow audio**, so a long freeze plays the impact sound over a
  frozen picture. Keep stops short.
- **A scene restart** must cancel pending tweens and timers and reset streaks or combo
  counters, or the previous run's effects and sounds play over the next one.
- **A hidden tab** gives one huge frame delta on return: clamp `realDt` (for example 0.25 s).
- **Hit-stop on every frame of a held or multi-hit attack** locks the game. One per impact, and
  skip it on hits that land during an active stop.
- **Juice that never returns to rest** (scale drift, shake that does not decay) stops reading as
  feedback. Snap to the rest value at the end of every effect.
- **Over-juicing routine actions** causes nausea and hides real impacts. Footsteps get the small
  tier or nothing.
- **Feedback that blocks input.** Long freezes and uncancellable animations feel like lag; keep
  freezes under about 0.15 s and buffer input through them.
- **Flashing past the photosensitivity limit.** Large bright flashes must stay at or under three
  per second (WCAG 2.3.1), and a reduce-flashing option should replace them with a tint.

## References

- `references/feedback-recipes.md`: read when you need the easing cheat sheet, or flash,
  knockback, number-pop and particle recipes.

## Version notes

- WCAG 2.2 success criterion 2.3.1, three flashes or below threshold
  (https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html).
- Trauma-based shake follows Squirrel Eiserloh's GDC 2016 talk "Math for Game Programmers:
  Juicing Your Cameras With Math".

_Changed from the original: see LICENSE.txt._
