// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text to write: Enter sends one line, ctrl+s sends many. With a draft, leaving the dialog keeps what was written.
import { useState, type ReactNode } from 'react';
import { DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useDraft } from './drafts';
import { useKeys } from './hooks';
import { TextField } from './text-field';
import { useTheme } from './theme';

type Prompt = Extract<Asked, { kind: 'prompt' }>;

interface FieldProps {
  readonly asked: Prompt;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

function Field({ asked, value, onChange }: FieldProps): ReactNode {
  const theme = useTheme();
  const send = (): void => asked.answer(value);
  useKeys(true, [
    { key: asked.multiline ? 'ctrl+s' : 'return', label: 'send', run: send },
    { key: 'escape', label: 'cancel', run: () => asked.answer(null) },
  ]);
  return (
    <DialogBox title={asked.title}>
      {asked.label ? <text fg={theme.muted}>{asked.label}</text> : null}
      <box flexDirection="row" flexShrink={0}>
        <TextField value={value} onChange={onChange} focused secret={asked.secret} multiline={asked.multiline} />
      </box>
      <text fg={theme.muted}>{asked.multiline ? 'ctrl+s sends · esc cancels' : 'enter sends · esc cancels'}</text>
    </DialogBox>
  );
}

function Plain({ asked }: Readonly<{ asked: Prompt }>): ReactNode {
  const [value, setValue] = useState(asked.initial);
  return <Field asked={asked} value={value} onChange={setValue} />;
}

function Drafted({ asked, draft }: Readonly<{ asked: Prompt; draft: string }>): ReactNode {
  const [value, write] = useDraft(draft);
  return <Field asked={asked} value={value} onChange={write} />;
}

export function PromptDialog({ asked }: Readonly<{ asked: Prompt }>): ReactNode {
  return asked.draft === undefined ? <Plain asked={asked} /> : <Drafted asked={asked} draft={asked.draft} />;
}
