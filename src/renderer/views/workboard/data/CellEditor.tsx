// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing a value where it is shown: a line of text for most, a list to choose from for the choices.
import { useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import type { Property, Value } from '../../../../../shared/src/workboard/data/model';
import { fromText, toText } from '../../../../../shared/src/workboard/data/text';
import { Tag } from './CellValue';
import { withOption, type Commit } from './editing';
import { Ico } from './icons';
import { Menu, MenuItem } from './Menu';

/** Where to go once a value is written: the key that ended it. */
export type Step = 'stay' | 'down' | 'right' | 'left';

export interface EditorProps {
  property: Property;
  value: Value | undefined;
  /** What was typed to begin writing; it takes the place of the value. */
  typed?: string | undefined;
  onCommit: (commit: Commit, step: Step) => void;
  onCancel: () => void;
}

export const isChoice = (property: Property): boolean => property.type === 'select' || property.type === 'status' || property.type === 'multi_select';

const stepOf = (event: KeyboardEvent): Step | null => {
  if (event.key === 'Enter') return 'down';
  if (event.key !== 'Tab') return null;
  return event.shiftKey ? 'left' : 'right';
};

function TextEditor({ property, value, typed, onCommit, onCancel }: Readonly<EditorProps>): ReactElement {
  const [text, setText] = useState(typed ?? toText(property, value));
  const [wrong, setWrong] = useState<string | null>(null);
  const isOver = useRef(false);
  const write = (step: Step, isLeaving = false): void => {
    if (isOver.current) return;
    const read = fromText(property, text);
    if ('error' in read) {
      // Leaving the cell gives up what cannot be read; Enter says why.
      if (isLeaving) onCancel();
      else setWrong(read.error);
      return;
    }
    isOver.current = true;
    onCommit({ value: read.value }, step);
  };
  return (
    <span className="wbd-write">
      <input
        autoFocus
        aria-label={property.name}
        aria-invalid={wrong !== null}
        value={text}
        placeholder={property.type === 'date' ? '2027-01-14' : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setWrong(null);
        }}
        onBlur={() => write('stay', true)}
        onKeyDown={(event) => {
          event.stopPropagation();
          const step = stepOf(event);
          if (step) {
            event.preventDefault();
            write(step);
          } else if (event.key === 'Escape') {
            isOver.current = true;
            onCancel();
          }
        }}
      />
      {wrong && (
        <span className="wbd-wrong" role="alert">
          {wrong}
        </span>
      )}
    </span>
  );
}

const chosenIds = (value: Value | undefined): string[] => {
  if (Array.isArray(value)) return value as string[];
  return typeof value === 'string' ? [value] : [];
};

function ChoiceList({ property, value, typed, onCommit, onCancel, anchor }: Readonly<EditorProps & { anchor: Element }>): ReactElement {
  const [text, setText] = useState(typed ?? '');
  const many = property.type === 'multi_select';
  const chosen = chosenIds(value);
  const wanted = text.trim().toLowerCase();
  const options = (property.options ?? []).filter((option) => option.name.toLowerCase().includes(wanted));
  const isNew = wanted !== '' && !(property.options ?? []).some((option) => option.name.toLowerCase() === wanted);
  const pick = (id: string, changed?: Property): void => {
    const toggled = chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id];
    const next = many ? toggled : id;
    onCommit({ value: next, ...(changed && { property: changed }) }, 'stay');
  };
  const create = (): void => {
    const made = withOption(property, text.trim());
    pick(made.option.id, made.property);
  };
  const first = (): void => {
    const [option] = options;
    if (option && !isNew) pick(option.id);
    else if (isNew) create();
  };
  return (
    <Menu anchor={anchor} label={property.name} onClose={onCancel}>
      <input
        className="wbd-input"
        aria-label={`Find an option of ${property.name}`}
        placeholder="Find or create"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') first();
        }}
      />
      {options.map((option) => (
        <MenuItem key={option.id} isOn={chosen.includes(option.id)} onClick={() => pick(option.id)}>
          <Tag option={option} id={option.id} />
          {chosen.includes(option.id) && <Ico name="check" size={12} />}
        </MenuItem>
      ))}
      {isNew && (
        <MenuItem icon="+" onClick={create}>
          Create “{text.trim()}”
        </MenuItem>
      )}
      {!many && chosen.length > 0 && <MenuItem onClick={() => onCommit({ value: null }, 'stay')}>Clear</MenuItem>}
    </Menu>
  );
}

function ChoiceEditor(props: Readonly<EditorProps>): ReactElement {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  return (
    <span className="wbd-write" ref={setAnchor}>
      {chosenIds(props.value).map((id) => (
        <Tag key={id} id={id} option={props.property.options?.find((option) => option.id === id)} />
      ))}
      {anchor && <ChoiceList {...props} anchor={anchor} />}
    </span>
  );
}

export function CellEditor(props: Readonly<EditorProps>): ReactElement {
  return isChoice(props.property) ? <ChoiceEditor {...props} /> : <TextEditor {...props} />;
}
