// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Share in a repository…, and Write… in the list: which repository, every file that would be new, changed or taken out,
// and what stops it, before anything is written. The files go in the working copy; git is the user's.
import { useCallback, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { removedLines } from '../../../../shared/src/agents-learn-package';
import type { RepositoryAgents, RepositoryItemKind, RepositoryWritePreview } from '../../../common/ipc/agents-repository-api';
import { present } from '../../../common/present';
import { FormDialog } from '../../ui/FormDialog';
import { openInBody } from '../dialogs/open-in-body';
import { FileChanges } from './FileChanges';
import { PackageLines } from './package-parts';
import { loadRepositories } from './repositories-store';
import { REPOSITORY_WORDS, placeText, writeText, writtenText } from './repository-words';
import { spent, useAsked } from './useAsked';

/** An agent of the user's or a squad, by its id here. */
export interface SharedOne {
  what: RepositoryItemKind;
  id: string;
  name: string;
}

interface Written {
  folder: string;
  files: number;
}

const isFollowed = ({ items }: RepositoryAgents, { what, id }: SharedOne): boolean => items.some((item) => item.what === what && item.state !== 'another' && item.here?.id === id);

/** The one the user picked, else the only one there is, else the one that has it already. */
function chosenOf(repositories: readonly RepositoryAgents[], picked: string, shared: SharedOne): RepositoryAgents | undefined {
  if (picked) return repositories.find(({ repository }) => repository === picked);
  return repositories.length === 1 ? repositories[0] : repositories.find((one) => isFollowed(one, shared));
}

/** The repositories, and the one to write in. */
function useRepositories(shared: SharedOne, given: RepositoryAgents | undefined) {
  const [picked, pick] = useState('');
  const ask = useCallback(() => (given ? Promise.resolve([given]) : window.api.getRepositoryAgents()), [given]);
  const { answer, error, isReading } = useAsked(ask);
  const repositories = answer ?? [];
  return { repositories, chosen: chosenOf(repositories, picked, shared), pick, error, isReading };
}

/** What a write in it would change; nothing is asked of one that cannot be read. */
function usePreview({ what, id }: SharedOne, chosen: RepositoryAgents | undefined) {
  const repository = chosen && !chosen.problem ? chosen.repository : '';
  const ask = useCallback(() => window.api.previewRepositoryWrite(repository, what, id), [repository, what, id]);
  return useAsked(repository ? ask : null);
}

function useShare(shared: SharedOne, given: RepositoryAgents | undefined) {
  const { error: unread, isReading: isListing, ...list } = useRepositories(shared, given);
  const { answer: preview, error, isReading, again } = usePreview(shared, list.chosen);
  return { ...list, preview, again, isReading: isListing || isReading, error: unread || list.chosen?.problem || error };
}

type Share = ReturnType<typeof useShare>;

/** It is there from the start, so that the focus is on it while the repositories are read. */
function Repositories({ share: { repositories, chosen, pick } }: Readonly<{ share: Share }>): ReactElement {
  return (
    <label className="gg-field">
      <span className="gg-field-label">{REPOSITORY_WORDS.repository}</span>
      <select className="gg-field-input" value={chosen?.repository ?? ''} onChange={(event) => pick(event.target.value)}>
        {chosen ? null : <option value="">{REPOSITORY_WORDS.pick}</option>}
        {repositories.map(({ repository, name, branch }) => (
          <option key={repository} value={repository}>
            {branch ? `${name} · ${branch}` : name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Preview({ preview }: Readonly<{ preview: RepositoryWritePreview }>): ReactElement {
  return (
    <>
      <PackageLines title={REPOSITORY_WORDS.stops} lines={removedLines(preview.stops)} isWarning />
      <PackageLines title={REPOSITORY_WORDS.lookAt} lines={removedLines(preview.warnings)} isWarning />
      <PackageLines title={REPOSITORY_WORDS.notes} lines={preview.notes} />
      <FileChanges files={preview.files} />
      <PackageLines title={REPOSITORY_WORDS.removed} lines={preview.removed} />
    </>
  );
}

function statusOf({ repositories, isReading, preview, error }: Share, written: Written | null): string {
  if (written) return writtenText(written);
  if (isReading) return REPOSITORY_WORDS.reading;
  if (preview) return writeText(preview);
  return repositories.length || error ? '' : REPOSITORY_WORDS.noRepository;
}

function Before({ share, isGiven }: Readonly<{ share: Share; isGiven: boolean }>): ReactElement {
  const { chosen, error, preview } = share;
  return (
    <>
      {isGiven ? null : <Repositories share={share} />}
      {chosen ? <div className="agp-repository-text">{`${chosen.name}: ${placeText(chosen)}`}</div> : null}
      <div className="agp-repository-text">{`${REPOSITORY_WORDS.readers} ${REPOSITORY_WORDS.git}`}</div>
      {error ? <div role="alert">{error}</div> : null}
      {preview ? <Preview preview={preview} /> : null}
    </>
  );
}

function ShareDialog({ shared, given, onClose }: Readonly<{ shared: SharedOne; given: RepositoryAgents | undefined; onClose: () => void }>): ReactElement {
  const share = useShare(shared, given);
  const { chosen, preview, again } = share;
  const [written, setWritten] = useState<Written | null>(null);
  const status = useRef<HTMLDivElement>(null);
  const hasWritten = useRef(false);
  const token = preview?.token ?? null;
  const write = async (): Promise<void> => {
    // canSubmit: only what is shown is written.
    setWritten(await spent(window.api.writeRepositoryFiles(present(token, 'token')), again));
    hasWritten.current = true;
    void loadRepositories();
  };
  /** What had the focus may have gone with the preview: what comes next has it, once it can. */
  const focusNext = (): void => {
    if (hasWritten.current) status.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('.gg-dialog-primary')?.focus();
  };
  // A folder outside git has no changes to show.
  const projectId = written?.files && chosen?.branch ? chosen.projectIds[0] : undefined;
  const finish = (): void => {
    onClose();
    if (projectId !== undefined && written) void window.api.openGitChangesWindow(projectId, written.folder);
  };
  const last = projectId === undefined ? { primaryLabel: 'Close', singleButton: true } : { primaryLabel: REPOSITORY_WORDS.changes, cancelLabel: 'Close' };
  const action = written ? { ...last, onSubmit: finish } : { primaryLabel: 'Write', onSubmit: write, canSubmit: () => token !== null, isPrimaryOff: token === null };
  return (
    <FormDialog title={`Share ${shared.name} in a repository`} className="agp-package agp-repository-dialog" onCancel={onClose} onIdle={focusNext} modifierEnterOnly {...action}>
      <div className="agp-repository-status" role="status" ref={status}>
        {statusOf(share, written)}
      </div>
      {written ? null : <Before share={share} isGiven={given !== undefined} />}
    </FormDialog>
  );
}

interface ShareFrom {
  /** The button that has the focus back: that of the menu, or of the row. */
  opener: HTMLElement;
  /** The one to write in; else the user chooses it. */
  repository?: RepositoryAgents;
  onClosed?: () => void;
}

export function openRepositoryShare(shared: SharedOne, { opener, repository, onClosed }: ShareFrom): void {
  const closing = (close: () => void) => (): void => {
    close();
    onClosed?.();
  };
  openInBody((close) => <ShareDialog shared={shared} given={repository} onClose={closing(close)} />, { holdsFocus: true, opener });
}
