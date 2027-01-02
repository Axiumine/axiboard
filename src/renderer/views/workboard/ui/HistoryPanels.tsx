// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// HistoryPanels.tsx — what agents changed, to look at and take back, and what was deleted, to have again.
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { AgentChange, DeletedElement } from '../../../../../shared/src/workboard/answers';
import { useKit, type Kit } from '../board/kit';
import { iconOf, titleOf } from '../board/model/names';
import { select, tell } from '../board/session/select';
import { Icon } from './icons';
import { Panel } from './Panel';

interface Kept {
  deleted: DeletedElement[];
  changes: AgentChange[];
}

/** Asked again each time the board changes. */
function useHistory(kit: Kit): Kept | null {
  const [kept, setKept] = useState<Kept | null>(null);
  const rev = useSyncExternalStore(kit.store.changed.on, () => kit.store.board.rev);
  useEffect(() => {
    let isOld = false;
    void kit.host.history(kit.projectId, kit.store.board.id).then((answer) => {
      if (!isOld && !('error' in answer)) setKept(answer);
    });
    return () => {
      isOld = true;
    };
  }, [kit, rev]);
  return kept;
}

const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function show(kit: Kit, ids: readonly string[]): void {
  const there = ids.filter((id) => kit.store.doc.get(id));
  if (there.length === 0) return;
  select(kit, there);
  kit.engine.fit(there, { margin: 120, most: kit.engine.view.z });
}

async function revert(kit: Kit, change: AgentChange): Promise<void> {
  const answer = await kit.host.revert(kit.projectId, change.id);
  if (!answer.ok) {
    tell(kit, answer.error);
    return;
  }
  const isPartly = answer.stale.length > 0 || (answer.filesLeft?.length ?? 0) > 0;
  tell(kit, isPartly ? 'Reverted, but for what was changed again since.' : 'Reverted.');
  kit.store.sync.behind(answer.rev);
}

function Change({ change }: Readonly<{ change: AgentChange }>): ReactElement {
  const kit = useKit();
  return (
    <article className={`wb-entry${change.isReverted ? ' is-done' : ''}`}>
      <p>
        <b>{change.by.name || 'An agent'}</b> {change.summary || `changed ${change.ids.length} elements`}
      </p>
      <footer>
        <span>{change.isReverted ? 'Reverted' : when(change.at)}</span>
        {change.isReverted ? null : (
          <>
            <button type="button" className="wb-text-button" onClick={() => show(kit, change.ids)}>
              Show
            </button>
            <button type="button" className="wb-text-button" onClick={() => void revert(kit, change)}>
              <Icon name="undo" size={12} />
              Revert
            </button>
          </>
        )}
      </footer>
    </article>
  );
}

export function ActivityPanel(): ReactElement {
  const kit = useKit();
  const kept = useHistory(kit);
  return (
    <Panel title="Agent activity" side="right" onClose={() => kit.ui.setState({ right: null })}>
      {kept?.changes.map((change) => (
        <Change key={change.id} change={change} />
      ))}
      {kept?.changes.length === 0 ? <p className="wb-faint">No agent has changed this board.</p> : null}
      <p className="wb-faint">Revert takes back one request of an agent. What you changed afterwards stays.</p>
    </Panel>
  );
}

function restore(kit: Kit, { element }: DeletedElement): void {
  // One deleted before this window opened is known only to the computer until now.
  kit.store.doc.remember(element);
  kit.store.commit([{ op: 'restore', id: element.id }]);
  show(kit, [element.id]);
}

export function DeletedPanel(): ReactElement {
  const kit = useKit();
  const kept = useHistory(kit);
  useSyncExternalStore(kit.engine.subscribe, kit.engine.mounted);
  const gone = (kept?.deleted ?? []).filter(({ element }) => !kit.store.doc.get(element.id) && element.kind !== 'group');
  return (
    <Panel title="Recently deleted" side="right" onClose={() => kit.ui.setState({ right: null })}>
      {gone.map((one) => (
        <article key={one.element.id} className="wb-entry">
          <p className="wb-panel-name">
            <Icon name={iconOf(one.element)} size={14} />
            <span>{titleOf(one.element, kit.store.doc.get)}</span>
          </p>
          <footer>
            <span>
              {one.element.by.name || 'You'} · {when(one.deletedAt)}
            </span>
            <button type="button" className="wb-text-button" onClick={() => restore(kit, one)}>
              Restore
            </button>
          </footer>
        </article>
      ))}
      {kept && gone.length === 0 ? <p className="wb-faint">Nothing here.</p> : null}
      <p className="wb-faint">Kept for 30 days. Files of widgets are never deleted.</p>
    </Panel>
  );
}
