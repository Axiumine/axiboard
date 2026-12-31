// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What frames the Commands palette's list (CommandPalette.tsx draws the rest): the search with the CLIs of
// a shell and the tools above it, the foot and the catalog's notes under it.
import * as React from 'react';
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import type { CommandCatalog } from '../../../../shared/src/command-catalog-model';
import { maybe } from '../../../common/maybe';
import { ICONS } from '../../ui/icons';
import { setupWindowPin } from '../../ui/tool-window';
import type { CommandPaletteController, Palette, Snapshot } from './controller';

const model = (): typeof CatalogModel => CatalogModel;
type Icons = { pin(size: number): string; popOut(size: number): string };
const icons = (): Icons => ICONS;

const CLOSE_ICON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d="M3 3l6 6M9 3l-6 6" />
  </svg>
);

function formatCatalogDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The pin that keeps a tool window above the others (tool-window.js), set up once on its button. */
function OnTopTool() {
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    setupWindowPin(ref.current);
  }, []);
  return <button type="button" className="cmdp-tool" data-tool="on-top" aria-pressed="false" ref={ref}></button>;
}

function Tools({ palette, controller }: Readonly<{ palette: Palette; controller: CommandPaletteController }>) {
  const close = (
    <button type="button" className="cmdp-tool" data-tool="close" title="Close" aria-label="Close" onClick={() => controller.closeTool()}>
      {CLOSE_ICON}
    </button>
  );
  if (palette.window)
    return (
      <div className="cmdp-tools">
        <OnTopTool />
        {close}
      </div>
    );
  const pinTitle = palette.pinned ? 'Pinned: stays open. Click to let a click outside close it' : 'Pin: keep it open in the page';
  return (
    <div className="cmdp-tools">
      <button type="button" className={`cmdp-tool${palette.pinned ? ' on' : ''}`} data-tool="pin" title={pinTitle} aria-label={pinTitle} aria-pressed={palette.pinned} onClick={() => controller.togglePin()} dangerouslySetInnerHTML={{ __html: icons().pin(14) }}></button>
      <button type="button" className="cmdp-tool" data-tool="window" title="Open in a window of its own" aria-label="Open in a window of its own" onClick={() => controller.openInWindow()} dangerouslySetInnerHTML={{ __html: icons().popOut(14) }}></button>
      {close}
    </div>
  );
}

/** The search, the CLIs of a shell and the tools. */
export function PaletteHead({ catalog, palette, snap, controller }: Readonly<{ catalog: CommandCatalog; palette: Palette; snap: Snapshot; controller: CommandPaletteController }>) {
  const M = model();
  const placeholder = controller.onInstallers() ? 'Search installers' : `Search ${M.cliLabel(catalog.cli)} commands`;
  return (
    <div className="cmdp-head">
      <input className="cmdp-search" type="search" placeholder={placeholder} aria-label="Search commands" spellCheck={false} onChange={(event) => controller.setQuery(event.currentTarget.value)} onKeyDown={(event) => controller.key(event.nativeEvent)} />
      {catalog.target === 'terminal' && snap.clis.length > 1 ? (
        <div className="kn-seg cmdp-clis" role="tablist" aria-label="CLI">
          {snap.clis.map((c) => (
            <button key={c} type="button" className={`kn-seg-btn${c === catalog.cli ? ' active' : ''}`} data-cli={c} onClick={() => controller.pickCli(c)}>
              {M.cliLabel(c)}
            </button>
          ))}
        </div>
      ) : null}
      <Tools palette={palette} controller={controller} />
    </div>
  );
}

/** The left of the foot: the CLI with its version, and the date of the docs. */
function footerText(catalog: CommandCatalog, version: string | undefined): string {
  const label = model().cliLabel(catalog.cli);
  const docs = maybe(catalog.docs);
  const dated = docs && docs.generatedAt ? `docs of ${formatCatalogDate(docs.refreshedAt || docs.generatedAt)}` : '';
  return [version ? `${label} ${version}` : label, dated].filter(Boolean).join(' · ');
}

/** The foot: what the catalog is of, and what the keys do. */
export function PaletteFoot({ catalog, version, palette, isMac }: Readonly<{ catalog: CommandCatalog; version: string | undefined; palette: Palette; isMac: boolean }>) {
  return (
    <div className="cmdp-foot">
      <span>{footerText(catalog, version)}</span>
      <span>{`↑↓ choose · ↵ ${catalog.target === 'agent' ? 'insert' : 'insert or copy'} · ${isMac ? '⌘↵' : 'Ctrl+↵'} run · Tab next tab · Esc ${palette.window ? 'clear' : 'close'}`}</span>
    </div>
  );
}

/** The notes of the catalog, under the foot. */
export function PaletteNotes({ notes }: Readonly<{ notes: string[] | undefined }>) {
  if (!notes || !notes.length) return null;
  return (
    <div className="cmdp-notes">
      {notes.map((note, i) => (
        <React.Fragment key={i}>
          {i ? <br /> : null}
          {note}
        </React.Fragment>
      ))}
    </div>
  );
}
