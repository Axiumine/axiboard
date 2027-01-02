// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text to write: Enter takes one line, ctrl+s many. The keys say the act: "enter creates".
import { useState, type ReactNode } from 'react';
import { DialogBox } from './dialog-box';
import type { PromptVerb } from './contract';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { TextField } from './text-field';
import { useTheme } from './theme';

type Prompt = Extract<Asked, { kind: 'prompt' }>;

/** "creates", but "attaches": how the act of the key is said. */
const saysOf = (verb: PromptVerb): string => (verb === 'attach' ? 'attaches' : `${verb}s`);

export function PromptDialog({ asked }: Readonly<{ asked: Prompt }>): ReactNode {
  const theme = useTheme();
  const [value, setValue] = useState(asked.initial);
  const send = (): void => asked.answer(value);
  useKeys(true, [
    { key: asked.multiline ? 'ctrl+s' : 'return', label: asked.verb, run: send },
    { key: 'escape', label: 'cancel', run: () => asked.answer(null) },
  ]);
  return (
    <DialogBox title={asked.title}>
      {asked.label ? <text fg={theme.muted}>{asked.label}</text> : null}
      <box flexDirection="row" flexShrink={0}>
        <TextField value={value} onChange={setValue} focused secret={asked.secret} multiline={asked.multiline} />
      </box>
      <text fg={theme.muted}>{`${asked.multiline ? 'ctrl+s' : 'enter'} ${saysOf(asked.verb)} · esc cancels`}</text>
    </DialogBox>
  );
}
