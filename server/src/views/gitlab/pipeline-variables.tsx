// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The variables a pipeline ran with: their names, and their values once they are asked for. A value may be longer than
// its row: enter reads it whole.
import { useState, type ReactNode } from 'react';
import type { PipelineAnswer } from '@axiboard/shared/remote/dto-gitlab';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { List, Message, plainText, type ListRow } from '../../ui/kit';
import { Scroll } from '../../ui/scroll';
import { useTheme } from '../../ui/theme';
import { joined, oneLine } from '../forges/text';

type Variable = NonNullable<Extract<PipelineAnswer, { ok: true }>['variables']>[number];

const MASKED = '••••••';
const WITHHELD = 'hidden: the project keeps it secret';

function rowOf({ key, type, value }: Variable, shown: boolean): ListRow {
  const kind = type === 'file' ? 'file' : 'variable';
  return { title: plainText(key), detail: joined(kind, shown ? oneLine(value ?? WITHHELD) : MASKED) };
}

interface ValueProps {
  readonly name: string;
  readonly text: string;
  readonly focused: boolean;
  readonly onClose: () => void;
}

/** A value read to its end. */
function Value({ name, text, focused, onClose }: ValueProps): ReactNode {
  const theme = useTheme();
  useHoldsEscape(focused);
  useKeys(focused, [{ key: 'escape', label: 'back', run: onClose }]);
  return (
    <>
      <Message text={plainText(name)} tone="text" />
      <Scroll focused={focused} wrap>
        <text fg={theme.text} flexShrink={0}>
          {plainText(text)}
        </text>
      </Scroll>
    </>
  );
}

export function PipelineVariables({ variables, focused }: Readonly<{ variables: readonly Variable[]; focused: boolean }>): ReactNode {
  const [shown, setShown] = useState(false);
  // The chosen one is kept here: the list goes away while a value is read.
  const [chosen, setChosen] = useState<string | null>(null);
  const [reading, setReading] = useState<{ name: string; text: string } | null>(null);
  const flip = (): void => {
    setShown(!shown);
    setReading(null);
  };
  useKeys(focused, [{ key: 'v', label: shown ? 'hide values' : 'show values', run: flip }]);
  if (reading) return <Value name={reading.name} text={reading.text} focused={focused} onClose={() => setReading(null)} />;
  const read = ({ key, value }: Variable): void => {
    if (shown && value !== null) setReading({ name: key, text: value });
  };
  return <List items={variables} keyOf={(one) => one.key} row={(one) => rowOf(one, shown)} selected={chosen} onSelect={(one) => setChosen(one.key)} onOpen={read} focused={focused} />;
}
