// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// kill-group.ts: one kill for things that run side by side (the reviewers of a round, the spec and the checks of the base branch).

/** The kill functions of a group, which register as they start: one that registers after the group was killed is killed at once. */
function killGroup(): { add: (kill: () => void) => void; killAll: () => void; killed: () => boolean } {
  const kills: (() => void)[] = [];
  let killed = false;
  return {
    add: (kill) => {
      if (killed) kill();
      else kills.push(kill);
    },
    killAll: () => {
      killed = true;
      for (const kill of kills) kill();
    },
    killed: () => killed,
  };
}

export { killGroup };
