// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The categories of the Installers tab: a button that says which ones the list
// shows, and under it a box for each. Inside the palette, not a Popover: a click
// in one, outside the palette, would close the palette too.
import * as React from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { nodeOf } from '../../ui/event-target';

function labelOf(chosen: readonly string[] | null): string {
  if (!chosen) return 'All categories';
  return chosen.length === 1 ? chosen.join('') : `${chosen.length} categories`;
}

type CategoryFilterProps = Readonly<{ categories: readonly string[]; chosen: readonly string[] | null; onToggle: (category: string | null) => void }>;

/** A box for all of them, and one for each. */
function CategoryMenu({ categories, chosen, onToggle }: CategoryFilterProps): React.ReactElement {
  return (
    <div className="cmdp-filter-menu" role="group" aria-label="Categories">
      <label>
        <input
          type="checkbox"
          checked={!chosen}
          onChange={() => {
            onToggle(null);
          }}
        />
        All categories
      </label>
      {categories.map((category) => (
        <label key={category}>
          <input
            type="checkbox"
            checked={!!chosen?.includes(category)}
            onChange={() => {
              onToggle(category);
            }}
          />
          {category}
        </label>
      ))}
    </div>
  );
}

export function CategoryFilter({ categories, chosen, onToggle }: CategoryFilterProps): React.ReactElement {
  const [isOpen, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!isOpen) return undefined;
    const doc = ref.current?.ownerDocument;
    const onDown = (event: Event): void => {
      if (!ref.current?.contains(nodeOf(event.target))) setOpen(false);
    };
    doc?.addEventListener('mousedown', onDown);
    return () => {
      doc?.removeEventListener('mousedown', onDown);
    };
  }, [isOpen]);
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key !== 'Escape' || !isOpen) return;
    event.stopPropagation();
    setOpen(false);
  };
  return (
    <div className="cmdp-filter" ref={ref} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="cmdp-btn cmdp-filter-btn"
        aria-expanded={isOpen}
        title="Which categories the list shows"
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        <span>{labelOf(chosen)}</span>
        <Icon svg={PICONS.chevronDown(10)} />
      </button>
      {isOpen ? <CategoryMenu categories={categories} chosen={chosen} onToggle={onToggle} /> : null}
    </div>
  );
}
