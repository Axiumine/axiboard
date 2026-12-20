// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The combobox of the four levels of autonomy: each option says what it does, on hover and in the list that opens.
import { useId, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import type { FactoryAutonomy } from '../../../common/factory/types';
import { Popover } from '../../ui/Popover';
import { AUTONOMY_LEVELS, autonomyInfo, autonomyLabel } from '../../../../shared/src/factory-labels';

interface SelectProps {
  value: FactoryAutonomy;
  /** Why L3 cannot be chosen yet (the merged jobs it waits for), or null once it can. */
  mergeLock: string | null;
  onPick: (level: FactoryAutonomy) => void;
}

const VALUES: readonly FactoryAutonomy[] = AUTONOMY_LEVELS.map(level => level.value);

/** The level the arrow keys reach from `from`, over the levels that can be chosen; `from` itself at an end. */
function stepFrom(from: FactoryAutonomy, delta: -1 | 1, isLocked: (level: FactoryAutonomy) => boolean): FactoryAutonomy {
  const choices = VALUES.filter(level => level === from || !isLocked(level));
  const target = choices.indexOf(from) + delta;
  return choices.find((_, index) => index === target) ?? from;
}

interface ListProps {
  id: string;
  value: FactoryAutonomy;
  active: FactoryAutonomy;
  mergeLock: string | null;
  isLocked: (level: FactoryAutonomy) => boolean;
  onActive: (level: FactoryAutonomy) => void;
  onChoose: (level: FactoryAutonomy) => void;
}

function Options({ id, value, active, mergeLock, isLocked, onActive, onChoose }: Readonly<ListProps>): ReactElement {
  return (
    <ul id={`${id}-list`} role="listbox" aria-label="Autonomy" className="fx-autonomy-list">
      {AUTONOMY_LEVELS.map((level) => {
        const locked = isLocked(level.value);
        return (
          <li
            key={level.value} id={`${id}-${level.value}`} role="option" aria-selected={level.value === value} aria-disabled={locked}
            className={level.value === active ? 'fx-autonomy-option active' : 'fx-autonomy-option'} title={locked ? `${level.description} ${mergeLock}` : level.description}
            onMouseEnter={() => { if (!locked) onActive(level.value); }} onClick={() => { if (!locked) onChoose(level.value); }}
          >
            <strong>{autonomyLabel(level.value)}</strong>
            <span>{level.description}</span>
            {locked ? <em>{mergeLock}</em> : null}
          </li>
        );
      })}
    </ul>
  );
}

export function AutonomySelect({ value, mergeLock, onPick }: Readonly<SelectProps>): ReactElement {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const isLocked = (level: FactoryAutonomy): boolean => level === 'merge' && mergeLock !== null;

  const show = (): void => { setActive(value); setOpen(true); };
  const choose = (level: FactoryAutonomy): void => { setOpen(false); onPick(level); };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) show();
      else setActive(stepFrom(active, event.key === 'ArrowDown' ? 1 : -1, isLocked));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape' && open) {
      // Handled: Escape closes one layer, so the drawer beside the list stays open (it checks defaultPrevented).
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={setAnchor} type="button" className="settings-select fx-autonomy" role="combobox" aria-label="Autonomy" aria-haspopup="listbox"
        aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${active}` : undefined}
        title={autonomyInfo(value).description} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown}
      >
        {autonomyLabel(value)}
      </button>
      {open ? (
        <Popover className="fx-autonomy-popover" anchor={anchor as HTMLButtonElement} closeOnEscape onClose={() => setOpen(false)}>
          <Options id={id} value={value} active={active} mergeLock={mergeLock} isLocked={isLocked} onActive={setActive} onChoose={choose} />
        </Popover>
      ) : null}
    </>
  );
}
