// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One entry of the memory: a proposal with its yes and no, or an entry in use with its pin, edit and delete.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { fieldsOfEntry, MEMORY_WORDS, type MemoryFields } from '../../../../shared/src/agents-knowledge-memory';
import { MemoryEditor } from './MemoryTab-editor';
import { MemoryMove } from './MemoryTab-move';
import { About } from './MemoryTab-parts';
import { StaleNotice } from './MemoryTab-stale';
import { useOneAtATime } from './useOneAtATime';

interface EntryProps {
  entry: AgentMemory;
  reload: () => void;
}

async function change(entry: AgentMemory, fields: Partial<MemoryFields>, reload: () => void): Promise<boolean> {
  const done = await changing(() => window.api.changeAgentMemory(entry.id, fields));
  if (done) reload();
  return !!done;
}

function decide(entry: AgentMemory, accept: boolean, reload: () => void): Promise<void> {
  return changing(() => window.api.decideAgentMemory(entry.id, accept)).then(reload);
}

/** What a proposal would do, against the entry it changes or removes. */
function ProposalText({ entry, replaced }: Readonly<{ entry: AgentMemory; replaced: AgentMemory | undefined }>): ReactElement {
  if (!replaced) return <p>{entry.removes ? `Remove: ${entry.text}` : entry.text}</p>;
  return (
    <div className="agp-change" role="group" aria-label={entry.removes ? 'Proposed removal' : 'Proposed change'}>
      <del>{replaced.text}</del>
      {entry.removes ? null : <ins>{entry.text}</ins>}
    </div>
  );
}

export function ProposalEntry({ entry, replaced, reload }: Readonly<EntryProps & { replaced: AgentMemory | undefined }>): ReactElement {
  const [isEditing, setEditing] = useState(false);
  const [isBusy, once] = useOneAtATime();
  if (isEditing) return <MemoryEditor start={fieldsOfEntry(entry)} onSave={(fields) => change(entry, fields, reload)} onClose={() => setEditing(false)} />;
  return (
    <div className="agp-item" data-memory-id={entry.id}>
      <div className="agp-item-text">
        {entry.removes ? <span className="agp-tag-warn">Remove this entry</span> : null}
        {entry.replaces && !entry.removes ? <span className="agp-tag-warn">Change an entry</span> : null}
        <ProposalText entry={entry} replaced={replaced} />
        <About entry={entry} />
      </div>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" disabled={isBusy} onClick={() => void once(() => decide(entry, true, reload))}>
        Accept
      </button>
      {entry.removes ? null : (
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => setEditing(true)}>
          Edit
        </button>
      )}
      <button type="button" className="ws-btn ws-btn--sm agp-discard" disabled={isBusy} onClick={() => void once(() => decide(entry, false, reload))}>
        Discard
      </button>
    </div>
  );
}

function remove(entry: AgentMemory, reload: () => void): void {
  if (!confirmOnTarget(`${MEMORY_WORDS.deleteTitle}\n\n${entry.text}\n\n${MEMORY_WORDS.deleteNote}`)) return;
  void changing(() => window.api.removeAgentMemory(entry.id)).then(reload);
}

function Buttons({ entry, reload, onEdit, onMove }: Readonly<EntryProps & { onEdit: () => void; onMove: () => void }>): ReactElement {
  const pinLabel = entry.pinned ? 'Unpin' : 'Pin';
  return (
    <>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-pin" aria-pressed={entry.pinned} aria-label={pinLabel} title={pinLabel} onClick={() => void change(entry, { pinned: !entry.pinned }, reload)}>
        <Icon svg={ICONS.pin(12)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-edit" aria-label="Edit" title="Edit" onClick={onEdit}>
        <Icon svg={PICONS.pencil(12)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-move" title="Write it in CLAUDE.md or AGENTS.md" onClick={onMove}>
        Move to the repository…
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-delete" aria-label="Delete" title="Delete" onClick={() => remove(entry, reload)}>
        <Icon svg={PICONS.trash(12)} />
      </button>
    </>
  );
}

export function MemoryEntry({ entry, reload }: Readonly<EntryProps>): ReactElement {
  const [isEditing, setEditing] = useState(false);
  const [isMoving, setMoving] = useState(false);
  if (isEditing) return <MemoryEditor start={fieldsOfEntry(entry)} onSave={(fields) => change(entry, fields, reload)} onClose={() => setEditing(false)} />;
  if (isMoving) return <MemoryMove entry={entry} reload={reload} onClose={() => setMoving(false)} />;
  return (
    <div className={`agp-item${entry.stale ? ' agp-stale' : ''}`} data-memory-id={entry.id}>
      <span className="agp-kind">{entry.kind}</span>
      <div className="agp-item-text">
        <StaleNotice entry={entry} reload={reload} />
        <p>{entry.text}</p>
        <About entry={entry} />
      </div>
      <Buttons entry={entry} reload={reload} onEdit={() => setEditing(true)} onMove={() => setMoving(true)} />
    </div>
  );
}
