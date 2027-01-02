// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Look…, at an agent or a squad of a repository: every text it brings, beside the one that is here, and then the import
// of what was shown. An agent it brings or changes waits for the user's approval on its page.
import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { importedAgentsText } from '../../../../shared/src/agents-squads-text';
import type { RepositoryAgents, RepositoryItem, RepositoryLook, RepositoryLookItem } from '../../../common/ipc/agents-repository-api';
import { present } from '../../../common/present';
import { FormDialog } from '../../ui/FormDialog';
import { openInBody } from '../dialogs/open-in-body';
import { openAgentPage } from './agents-page';
import { loadAgents } from './agents-store';
import { FileChanges } from './FileChanges';
import { PackageLines } from './package-parts';
import { loadRepositories } from './repositories-store';
import { REPOSITORY_WORDS, lookItemLine, lookText, placeText, replaceNote } from './repository-words';
import { loadSquads } from './squads-store';
import { spent, useAsked } from './useAsked';

interface LookProps {
  repository: RepositoryAgents;
  item: RepositoryItem;
  /** With what was imported, in words; '' when nothing was. */
  onClose: (said: string) => void;
}

function ReplaceMine({ item, isOn, onChange }: Readonly<{ item: RepositoryItem; isOn: boolean; onChange: (isOn: boolean) => void }>): ReactElement | null {
  if (item.state !== 'another' || !item.here) return null;
  return (
    <label className="agp-package-check">
      <input type="checkbox" checked={isOn} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {REPOSITORY_WORDS.replace}
        <br />
        <span className="agp-repository-text">{replaceNote(item.what, item.here.name)}</span>
      </span>
    </label>
  );
}

function Brought({ item }: Readonly<{ item: RepositoryLookItem }>): ReactElement {
  const here = new Map(item.before.map(({ path, text }) => [path, text]));
  const paths = new Set(item.files.map(({ path }) => path));
  const files = item.files.map(({ path, text }) => ({ path, text, before: here.get(path) ?? null }));
  return (
    <li className="agp-import-item">
      <span className="ws-card-strong">{item.name}</span> <span className="agp-repository-text">{lookItemLine(item)}</span>
      <PackageLines title={REPOSITORY_WORDS.lookAt} lines={item.warnings} isWarning />
      <PackageLines title={REPOSITORY_WORDS.notes} lines={item.notes} />
      <FileChanges files={files} />
      <PackageLines title={REPOSITORY_WORDS.onlyHere} lines={[...here.keys()].filter((path) => !paths.has(path))} />
    </li>
  );
}

function summaryOf(look: RepositoryLook | null, isReading: boolean): string {
  if (look) return lookText(look.items);
  return isReading ? REPOSITORY_WORDS.reading : '';
}

function LookDialog({ repository, item, onClose }: Readonly<LookProps>): ReactElement {
  const { what, id, name } = item;
  const [isReplaced, setReplaced] = useState(false);
  const ask = useCallback(() => window.api.lookAtRepositoryItem(repository.repository, what, id, isReplaced), [repository, what, id, isReplaced]);
  const { answer: look, error, isReading, again } = useAsked(ask);
  const take = async (): Promise<void> => {
    // canSubmit: only what is shown is imported.
    const imported = await spent(window.api.importRepositoryItem(present(look, 'look').token), again);
    await (what === 'agent' ? loadAgents() : loadSquads());
    onClose(importedAgentsText(imported));
    void loadRepositories();
    if (what === 'agent') openAgentPage(imported.id, 'overview');
  };
  return (
    <FormDialog title={`${name}, from ${repository.name}`} primaryLabel="Import" className="agp-package agp-repository-dialog" onSubmit={take} onCancel={() => onClose('')} canSubmit={() => look !== null} isPrimaryOff={look === null} modifierEnterOnly>
      <div className="agp-repository-text">{placeText(look ?? repository)}</div>
      <div className="agp-repository-text">{REPOSITORY_WORDS.author}</div>
      <ReplaceMine item={item} isOn={isReplaced} onChange={setReplaced} />
      <div className="agp-repository-status" role="status">
        {summaryOf(look, isReading)}
      </div>
      {error ? <div role="alert">{error}</div> : null}
      {look ? (
        <ul className="agp-repository-items">
          {look.items.map((one) => (
            <Brought key={`${one.what} ${one.id}`} item={one} />
          ))}
        </ul>
      ) : null}
      <div className="agp-repository-text">{what === 'agent' ? REPOSITORY_WORDS.agentApproved : REPOSITORY_WORDS.squadImported}</div>
    </FormDialog>
  );
}

/** `onClosed` has what was imported, in words, and '' when the user gave up. */
export function openRepositoryLook(repository: RepositoryAgents, item: RepositoryItem, { opener, onClosed }: { opener: HTMLElement; onClosed: (said: string) => void }): void {
  const closing =
    (close: () => void) =>
    (said: string): void => {
      close();
      onClosed(said);
    };
  openInBody((close) => <LookDialog repository={repository} item={item} onClose={closing(close)} />, { holdsFocus: true, opener });
}
