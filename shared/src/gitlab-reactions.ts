// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reactions (award emoji) GitLab's menu offers on an issue and its notes. Pure.

const REACTIONS: readonly (readonly [name: string, emoji: string, words: string])[] = [
  ['thumbsup', '👍', '+1'],
  ['thumbsdown', '👎', '-1'],
  ['smile', '😄', 'Smile'],
  ['tada', '🎉', 'Tada'],
  ['confused', '😕', 'Confused'],
  ['heart', '❤️', 'Heart'],
  ['rocket', '🚀', 'Rocket'],
  ['eyes', '👀', 'Eyes'],
];

/** The emoji of an award, or its name between colons when it is not one of the menu's. */
const emojiOf = (name: string): string => REACTIONS.find(([known]) => known === name)?.[1] ?? `:${name}:`;

export { REACTIONS, emojiOf };
