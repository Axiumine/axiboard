// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the session map: what is chosen stays lit, and the others are dimmed or hidden.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { SEARCH_OPTIONS } from '../../../../shared/src/list-search';
import { FILTER_KEYS, FILTER_WORDS, NO_FILTERS, filterChoices, isFiltering } from '../../../../shared/src/session-map/filters';
import type { FilterChoice, FilterKey, Leaves, MapFilters as Filters } from '../../../../shared/src/session-map/filters';
import { isAlone } from '../../../../shared/src/session-map/tree';
import type { MapRoot } from '../../../../shared/src/session-map/tree';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { Popover } from '../../ui/Popover';
import { FIND_OPTION_ICONS } from '../../ui/find/find-icons';
import { MAP_WORDS } from './map-words';

interface FiltersProps {
  filters: Filters;
  onChange: (filters: Filters) => void;
}

const flipped = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((one) => one !== value) : [...list, value]);

/** The CLIs have their own names here; the rest is named by what is in the map. */
const nameOf = (key: FilterKey, { value, name }: FilterChoice): string => (key === 'cli' ? MAP_WORDS.cli(value) : name);

/** Dim the others, or hide them. */
function OthersChoice({ leaves, filters, onChange }: Readonly<FiltersProps & { leaves: Leaves }>): ReactElement {
  return (
    <label className="smap-others">
      <input type="checkbox" checked={filters.hides.includes(leaves)} onChange={() => onChange({ ...filters, hides: flipped(filters.hides, leaves) })} />
      <span>
        Hide the others
        <small>Otherwise they are dimmed</small>
      </span>
    </label>
  );
}

function FilterButton({ filterKey: key, choices, filters, onChange }: Readonly<FiltersProps & { filterKey: FilterKey; choices: readonly FilterChoice[] }>): ReactElement {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const mine = filters.chosen[key];
  const [only] = choices.filter(({ value }) => mine.includes(value));
  const says = mine.length === 1 && only ? nameOf(key, only) : String(mine.length);
  return (
    <>
      <button type="button" className={`smap-filter${mine.length ? ' is-on' : ''}`} aria-haspopup="true" aria-expanded={anchor !== null} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        {FILTER_WORDS[key]} {mine.length ? <b>{says}</b> : null}
        <Icon svg={PICONS.chevronDown(10)} />
      </button>
      {anchor ? (
        <Popover anchor={anchor} className="smap-popover" onClose={() => setAnchor(null)} closeOnEscape>
          <div className="smap-choices" role="group" aria-label={FILTER_WORDS[key]}>
            {choices.map((choice) => (
              <label key={choice.value}>
                <input type="checkbox" checked={mine.includes(choice.value)} onChange={() => onChange({ ...filters, chosen: { ...filters.chosen, [key]: flipped(mine, choice.value) } })} />
                <span className="smap-cut">{nameOf(key, choice)}</span>
              </label>
            ))}
          </div>
          <OthersChoice leaves={key} filters={filters} onChange={onChange} />
        </Popover>
      ) : null}
    </>
  );
}

/** The search of the map, with the buttons of the lists' own; of the cards the titles are all there is, so there is no "titles only". */
function SearchField({ filters, onChange, error }: Readonly<FiltersProps & { error: string | null }>): ReactElement {
  const { options, query, hides } = filters;
  const isHiding = hides.includes('query');
  const label = isHiding ? 'The others are hidden. Click to dim them' : 'The others are dimmed. Click to hide them';
  return (
    <div className={`smap-search${error ? ' is-wrong' : ''}`}>
      <Icon svg={PICONS.search(13)} />
      <input type="text" value={query} placeholder="Find" aria-label="Find in the map" aria-invalid={error !== null} title={error ?? undefined} spellCheck={false} onChange={(event) => onChange({ ...filters, query: event.target.value })} />
      {SEARCH_OPTIONS.map(([option, title]) =>
        option === 'titlesOnly' ? null : (
          <button key={option} type="button" className="smap-option" title={title} aria-label={title} aria-pressed={options[option]} onClick={() => onChange({ ...filters, options: { ...options, [option]: !options[option] } })}>
            <Icon svg={FIND_OPTION_ICONS[option]} />
          </button>
        ),
      )}
      <button type="button" className="smap-option" title={label} aria-label="Hide the others" aria-pressed={isHiding} onClick={() => onChange({ ...filters, hides: flipped(hides, 'query') })}>
        {isHiding ? 'Hide' : 'Dim'}
      </button>
    </div>
  );
}

export function MapFilters({ roots, filters, onChange, error }: Readonly<FiltersProps & { roots: readonly MapRoot[]; error: string | null }>): ReactElement {
  const choices = filterChoices(roots);
  const alone = roots.filter(isAlone).length;
  return (
    <>
      <SearchField filters={filters} onChange={onChange} error={error} />
      <div className="smap-filters">
        {FILTER_KEYS.map((key) => (
          <FilterButton key={key} filterKey={key} choices={choices[key]} filters={filters} onChange={onChange} />
        ))}
        {isFiltering(filters) ? (
          <button type="button" className="smap-clear" onClick={() => onChange({ ...filters, chosen: NO_FILTERS.chosen, query: '' })}>
            Clear
          </button>
        ) : null}
      </div>
      <label className="smap-alone" title="Sessions that started no other, came from none and asked no agent">
        <input type="checkbox" checked={filters.showsAlone} onChange={() => onChange({ ...filters, showsAlone: !filters.showsAlone })} />
        Sessions with no links <b>{alone}</b>
      </label>
    </>
  );
}
