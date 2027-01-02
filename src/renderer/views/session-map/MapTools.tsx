// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of the session map's head, with the export, the switch and the window, and its foot, with what the arrows mean.
import type { ReactElement, RefObject } from 'react';
import type { MapLayout } from '../../../../shared/src/session-map/layout';
import type { SeenMap } from '../../../../shared/src/session-map/filters';
import { present } from '../../../common/present';
import { EVERY_PROJECT, MAP_TAB } from '../../../common/session-map-window';
import { alertOnTarget } from '../../ui/overlay-target';
import { showContextMenu } from '../../ui/context-menu';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { WindowPin } from '../../ui/WindowPin';
import { MAP_FORMATS, exportMap } from './map-export';
import type { MapFormat } from './map-export';
import { closeBeside } from './map-open';
import { closeSessionMap, setMapPlace } from './map-place';
import type { MapMode } from './map-place';

interface ToolsProps {
  isOwn: boolean;
  isBeside: boolean;
  mode: MapMode;
  map: RefObject<HTMLElement | null>;
  shown: { seen: SeenMap; layout: MapLayout };
}

const MODES: readonly (readonly [MapMode, string, string])[] = [
  ['map', 'Map', 'A map with arrows'],
  ['tree', 'Tree', 'An indented list'],
];

function ExportButton({ map, shown }: Readonly<Pick<ToolsProps, 'map' | 'shown'>>): ReactElement {
  const save = (format: MapFormat): void => void exportMap(format, present(map.current, 'session map'), shown).catch((error: unknown) => alertOnTarget(error instanceof Error ? error.message : String(error)));
  return (
    <button
      type="button"
      className="smap-filter"
      aria-haspopup="menu"
      title="Save what is in sight as a file"
      disabled={shown.seen.roots.length === 0}
      onClick={(event) =>
        showContextMenu(
          MAP_FORMATS.map(([format, label, hint]) => ({ label, hint, onClick: () => save(format) })),
          { anchor: event.currentTarget },
        )
      }
    >
      Export
      <Icon svg={PICONS.chevronDown(10)} />
    </button>
  );
}

function OwnWindowButton(): ReactElement {
  return (
    <button
      type="button"
      className="smap-round"
      title="Open in a window of its own"
      aria-label="Open in a window of its own"
      onClick={() => {
        closeSessionMap();
        void window.api.openProjectWindow(EVERY_PROJECT, MAP_TAB);
      }}
    >
      <Icon svg={PICONS.popOut(13)} />
    </button>
  );
}

export function MapTools({ isOwn, isBeside, mode, map, shown }: Readonly<ToolsProps>): ReactElement {
  return (
    <div className="smap-tools">
      <ExportButton map={map} shown={shown} />
      <span className="smap-modes" role="group" aria-label="Show as">
        {MODES.map(([value, label, title]) => (
          <button key={value} type="button" title={title} aria-pressed={mode === value} onClick={() => setMapPlace({ mode: value })}>
            {label}
          </button>
        ))}
      </span>
      {isBeside ? (
        <button type="button" className="smap-filter" title="Close the page beside the map (Esc)" onClick={closeBeside}>
          Map only
        </button>
      ) : null}
      {isOwn ? (
        <WindowPin />
      ) : (
        <>
          <OwnWindowButton />
          <button type="button" className="smap-round" title="Close (Esc)" aria-label="Close the map" onClick={closeSessionMap}>
            <Icon svg={PICONS.x(14)} />
          </button>
        </>
      )}
    </div>
  );
}

/** What the filters leave out, in words. */
const leftOut = ({ dimmed, hidden }: SeenMap): string => [dimmed > 0 && `${dimmed} dimmed`, hidden > 0 && `${hidden} hidden`].filter(Boolean).join(', ');

export function MapFooter({ seen, isFailed }: Readonly<{ seen: SeenMap; isFailed: boolean }>): ReactElement {
  return (
    <footer className="smap-foot">
      <span className="smap-legend is-started">started</span>
      <span className="smap-legend is-asked">asked an agent</span>
      <span className="smap-legend is-made">made</span>
      <span className="smap-count" role="status">
        {leftOut(seen)}
      </span>
      {isFailed ? <span className="smap-failed">The questions, the files and the pages could not be read. Axiboard tries again in a moment.</span> : null}
    </footer>
  );
}
