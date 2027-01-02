// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads › From your repositories: what the .axiboard-team folder of each repository has, how it is
// beside what is here, and what can be done with it. The main process reads them (src/main/agents/repository), and only
// once the tab is looked at.
import * as React from 'react';
import type { RepositoryAgents, RepositoryItem } from '../../../common/ipc/agents-repository-api';
import { present } from '../../../common/present';
import { useValue } from '../../state/useStore';
import { openAgentPage } from '../agent-profiles/agents-page';
import { changing } from '../agent-profiles/changing';
import { loadRepositories, repositoriesData, useRepositoriesSync } from '../agent-profiles/repositories-store';
import { REPOSITORY_WORDS, actionsOf, foundText, isWaiting, kindName, placeText, shownRepositories, stateText, stoppedText, type RowAction } from '../agent-profiles/repository-words';
import { openRepositoryLook } from '../agent-profiles/RepositoryLookDialog';
import { openRepositoryShare, type SharedOne } from '../agent-profiles/RepositoryShareDialog';
import { useOneAtATime } from '../agent-profiles/useOneAtATime';
import { useTabSeen } from './first-view';

type Act = (action: RowAction, button: HTMLElement, item: RepositoryItem) => void;

const ACTIONS: Record<RowAction, { label: string; name: string }> = {
  look: { label: 'Look…', name: 'Look at' },
  write: { label: 'Write…', name: 'Write' },
  stop: { label: 'Stop following', name: 'Stop following' },
};

const rowKey = ({ repository }: RepositoryAgents, { what, id }: RepositoryItem): string => `${what} ${id} ${repository}`;

/**
 * A button that was pressed can go with what it did, or its row can: then the focus goes to the row, or to the list's
 * own button, and never to the top of the page.
 */
function useWayBack(section: React.RefObject<HTMLElement | null>, list: unknown) {
  const from = React.useRef<{ key: string; button: HTMLElement } | null>(null);
  const settle = React.useCallback((): void => {
    const place = section.current;
    const pressed = from.current;
    if (!place || !pressed || pressed.button.isConnected || place.ownerDocument.activeElement !== place.ownerDocument.body) return;
    from.current = null;
    const row = [...place.querySelectorAll<HTMLElement>('[data-repository-row]')].find((one) => one.dataset.repositoryRow === pressed.key);
    (row ?? place.querySelector<HTMLElement>('.agp-repository-again'))?.focus();
  }, [section]);
  React.useEffect(settle, [settle, list]);
  const leave = (key: string, button: HTMLElement): void => {
    from.current = { key, button };
  };
  return { leave, settle };
}

function Row({ repository, item, act }: Readonly<{ repository: RepositoryAgents; item: RepositoryItem; act: Act }>): React.ReactElement {
  const { what, name, here } = item;
  return (
    <li className="agp-item" data-repository-row={rowKey(repository, item)} tabIndex={-1}>
      <span className="agp-item-text">
        <span className="ws-card-strong">
          {name} <span className="ws-chip">{kindName(what)}</span>
        </span>
        <span className="agp-repository-state">{stateText(item)}</span>
      </span>
      {here && isWaiting(item) ? (
        <button type="button" className="settings-check-updates-btn" aria-label={`Open the page of ${name}`} onClick={() => openAgentPage(here.id, 'overview')}>
          Open its page
        </button>
      ) : null}
      {actionsOf(item).map((action) => (
        <button key={action} type="button" className="settings-check-updates-btn" aria-label={`${ACTIONS[action].name} ${name} in ${repository.name}`} onClick={(event) => act(action, event.currentTarget, item)}>
          {ACTIONS[action].label}
        </button>
      ))}
    </li>
  );
}

function Repository({ repository, act }: Readonly<{ repository: RepositoryAgents; act: Act }>): React.ReactElement {
  const { name, items, problem } = repository;
  return (
    <div role="group" aria-label={name} className="agp-repository">
      <div className="settings-label">{name}</div>
      <div className="agp-repository-text">{placeText(repository)}</div>
      {problem ? <div className="agp-tag-warn">{problem}</div> : null}
      {items.length ? (
        <ul className="agp-settings-list">
          {items.map((item) => (
            <Row key={rowKey(repository, item)} repository={repository} item={item} act={act} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** What is said of the list: what was done with it, else that it is read, else what it has. */
function useSaid(list: readonly RepositoryAgents[] | null, isSeen: boolean) {
  const [said, setSaid] = React.useState('');
  const [isReading, once] = useOneAtATime();
  const readAgain = (): void => {
    setSaid('');
    void once(loadRepositories);
  };
  const found = list ? foundText(shownRepositories(list)) : isSeen && REPOSITORY_WORDS.readingList;
  return { status: said || (isReading ? REPOSITORY_WORDS.readingList : found), setSaid, readAgain };
}

/** What the buttons of a repository's rows do. `say` has what was done, in words. */
function useActions({ leave, settle }: ReturnType<typeof useWayBack>, say: (said: string) => void): (repository: RepositoryAgents) => Act {
  const looked = (said: string): void => {
    if (said) say(said);
    settle();
  };
  const stop = async (repository: RepositoryAgents, { what, id, name }: SharedOne): Promise<void> => {
    if (!(await changing(() => window.api.stopFollowingRepository(what, id)))) return;
    say(stoppedText(name, repository.name));
    await loadRepositories();
  };
  return (repository) => (action, opener, item) => {
    leave(rowKey(repository, item), opener);
    if (action === 'look') {
      openRepositoryLook(repository, item, { opener, onClosed: looked });
      return;
    }
    // Only what follows a file is written or stops following it.
    const { id, name } = present(item.here, 'the one that follows the file');
    const mine = { what: item.what, id, name };
    if (action === 'stop') void stop(repository, mine);
    else openRepositoryShare(mine, { opener, repository, onClosed: settle });
  };
}

export function AgentsRepositoriesSection(): React.ReactElement {
  const section = React.useRef<HTMLDivElement>(null);
  const isSeen = useTabSeen(section);
  useRepositoriesSync(isSeen);
  const { list, error } = useValue(repositoriesData);
  const { status, setSaid, readAgain } = useSaid(list, isSeen);
  const actIn = useActions(useWayBack(section, list), setSaid);
  return (
    <div className="settings-section" id="sv-squads-repositories" ref={section}>
      <div className="settings-section-title">{REPOSITORY_WORDS.title}</div>
      <div className="settings-description">{REPOSITORY_WORDS.about}</div>
      <div className="agp-settings-bar agp-repository-bar">
        <div className="agp-repository-text" role="status">
          {status}
        </div>
        <button type="button" className="settings-check-updates-btn agp-repository-again" onClick={readAgain}>
          {REPOSITORY_WORDS.readAgain}
        </button>
      </div>
      {error ? (
        <div className="settings-notice" role="alert">
          {`${REPOSITORY_WORDS.unread} ${error}`}
        </div>
      ) : null}
      {shownRepositories(list ?? []).map((repository) => (
        <Repository key={repository.repository} repository={repository} act={actIn(repository)} />
      ))}
    </div>
  );
}
