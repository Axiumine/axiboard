// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The combobox of the four levels of autonomy: each option says what it does, on hover and in the list that opens.
import { useId, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import type { FactoryAutonomy } from '../../../common/factory/types';
import { Popover } from '../../ui/Popover';
import { AUTONOMY_LEVELS, autonomyInfo, autonomyLabel } from '../../../../shared/src/factory-labels';
import { present } from '../../../common/present';

interface SelectProps {
  value: FactoryAutonomy;
  onPick: (level: FactoryAutonomy) => void;
}

const VALUES: readonly FactoryAutonomy[] = AUTONOMY_LEVELS.map((level) => level.value);

/** The level the arrow keys reach from `from`; `from` itself at an end. */
function stepFrom(from: FactoryAutonomy, delta: -1 | 1): FactoryAutonomy {
  return VALUES[VALUES.indexOf(from) + delta] ?? from;
}

interface ListProps {
  id: string;
  value: FactoryAutonomy;
  active: FactoryAutonomy;
  onActive: (level: FactoryAutonomy) => void;
  onChoose: (level: FactoryAutonomy) => void;
}

function Options({ id, value, active, onActive, onChoose }: Readonly<ListProps>): ReactElement {
  return (
    <ul id={`${id}-list`} role="listbox" aria-label="Autonomy" className="fx-autonomy-list">
      {AUTONOMY_LEVELS.map((level) => (
        <li key={level.value} id={`${id}-${level.value}`} role="option" aria-selected={level.value === value} className={level.value === active ? 'fx-autonomy-option active' : 'fx-autonomy-option'} title={level.description} onMouseEnter={() => onActive(level.value)} onClick={() => onChoose(level.value)}>
          <strong>{autonomyLabel(level.value)}</strong>
          <span>{level.description}</span>
        </li>
      ))}
    </ul>
  );
}

interface ComboState {
  open: boolean;
  active: FactoryAutonomy;
  show: () => void;
  choose: (level: FactoryAutonomy) => void;
  setActive: (level: FactoryAutonomy) => void;
  close: () => void;
}

/** The keys of the closed and of the open combobox. */
function onComboKey(event: KeyboardEvent, { open, active, show, choose, setActive, close }: Readonly<ComboState>): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!open) show();
    else setActive(stepFrom(active, event.key === 'ArrowDown' ? 1 : -1));
  } else if (event.key === 'Enter' && open) {
    event.preventDefault();
    choose(active);
  } else if (event.key === 'Escape' && open) {
    // Handled: Escape closes one layer, so the drawer beside the list stays open (it checks defaultPrevented).
    event.preventDefault();
    close();
  } else if (event.key === 'Tab') {
    close();
  }
}

export function AutonomySelect({ value, onPick }: Readonly<SelectProps>): ReactElement {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);

  const show = (): void => {
    setActive(value);
    setOpen(true);
  };
  const choose = (level: FactoryAutonomy): void => {
    setOpen(false);
    onPick(level);
  };
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="settings-select fx-autonomy"
        role="combobox"
        aria-label="Autonomy"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        title={autonomyInfo(value).description}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(event) => onComboKey(event, { open, active, show, choose, setActive, close: () => setOpen(false) })}
      >
        {autonomyLabel(value)}
      </button>
      {open ? (
        <Popover className="fx-autonomy-popover" anchor={present(anchor, 'autonomy button')} closeOnEscape onClose={() => setOpen(false)}>
          <Options id={id} value={value} active={active} onActive={setActive} onChoose={choose} />
        </Popover>
      ) : null}
    </>
  );
}
