// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choices of a resolution by hand: for a conflict, the target's lines, the request's, both, or a typed text; for a
// file that is taken whole, one side's.
import { useId } from 'react';
import type { ReactElement } from 'react';
import type { BlockChoice, ConflictBlock, ConflictFile } from '../../../common/pull-conflicts';

/** The choices made so far, and how to make one. */
export interface Hand {
  drafts: ReadonlyMap<string, BlockChoice>;
  choose: (key: string, choice: BlockChoice) => void;
}

type RadioProps = Readonly<{ name: string; value: string; label: string; checked: boolean; disabled?: boolean; onPick: () => void }>;

function Radio({ name, value, label, checked, disabled, onPick }: RadioProps): ReactElement {
  return (
    <label>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onPick} />
      {` ${label}`}
    </label>
  );
}

type BlockProps = Readonly<{ id: string; block: ConflictBlock; base: string; editable: boolean; hand: Hand }>;

const rowsFor = (text: string): number => Math.min(20, text.split('\n').length + 1);

export function BlockChoices({ id, block, base, editable, hand }: BlockProps): ReactElement {
  const name = useId();
  const chosen = hand.drafts.get(id);
  const typed = typeof chosen === 'object' ? chosen.text : null;
  const sides: [string, 'ours' | 'theirs' | 'both'][] = [
    [base, 'ours'],
    ['This branch', 'theirs'],
    ['Both', 'both'],
  ];
  return (
    <div className="pr-conflict-choices" role="radiogroup" aria-label={`Conflict at line ${block.line}`}>
      {sides.map(([label, value]) => (
        <Radio key={value} name={name} value={value} label={label} checked={chosen === value} onPick={() => hand.choose(id, value)} />
      ))}
      <Radio name={name} value="text" label="Edit" checked={typed !== null} disabled={!editable} onPick={() => hand.choose(id, { text: [...block.ours, ...block.theirs].join('\n') })} />
      {typed === null ? null : <textarea className="pr-conflict-edit mono" aria-label={`Text for the conflict at line ${block.line}`} value={typed} rows={rowsFor(typed)} spellCheck={false} onChange={(event) => hand.choose(id, { text: event.target.value })} />}
    </div>
  );
}

export function SideChoices({ file, base, hand }: Readonly<{ file: ConflictFile; base: string; hand: Hand }>): ReactElement {
  const name = useId();
  const chosen = hand.drafts.get(file.path);
  const sides: ['ours' | 'theirs', string][] = [
    ['ours', file.gone === 'ours' ? `Delete the file, as ${base} does` : `The file as in ${base}`],
    ['theirs', file.gone === 'theirs' ? 'Delete the file, as this branch does' : 'The file as in this branch'],
  ];
  return (
    <div className="pr-conflict-choices" role="radiogroup" aria-label={`Choice for ${file.path}`}>
      {sides.map(([value, label]) => (
        <Radio key={value} name={name} value={value} label={label} checked={chosen === value} onPick={() => hand.choose(file.path, value)} />
      ))}
    </div>
  );
}
