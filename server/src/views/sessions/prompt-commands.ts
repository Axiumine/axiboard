// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Previous prompt" and "Next prompt" of the desktop, while a chat is on screen: what "," and "." do there.
import { useCommands } from '../../ui/command-registry';
import { titleOf, type CommandId } from '../../ui/commands';
import type { KeyBinding } from '../../ui/contract';

const STEPS: readonly (readonly [CommandId, string])[] = [
  ['previous-prompt', ','],
  ['next-prompt', '.'],
];

/** `keys`: those of the prompts (chat-select.ts), none while Settings has them off. */
export function usePromptCommands(keys: readonly KeyBinding[]): void {
  const offered = STEPS.flatMap(([id, key]) => keys.filter((one) => one.key === key).map(({ run }) => ({ id, label: titleOf(id), group: 'Chat', run })));
  useCommands(offered);
}
