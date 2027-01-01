// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files in Settings › Agents & Squads: the squads and the agents, each exported whole and imported from a file
// or a text, and each put back to what Axiboard brings.
import * as React from 'react';
import { RESTORE_QUESTIONS, SQUADS_WORDS, changedText, exportedAgentsText } from '../../../../shared/src/agents-squads-text';
import type { AgentsFileKind } from '../../../../shared/src/remote/dto-agents-squads';
import { useValue } from '../../state/useStore';
import { changing } from '../agent-profiles/changing';
import { Field } from '../agent-profiles/settings-fields';
import { changeSquads, isAgreed } from '../agent-profiles/squad-actions';
import { squadsData } from '../agent-profiles/squads-store';
import { changedAgents, loadChangedAgents } from './agents-changed';
import { openAgentsImport } from './AgentsImportDialog';

const ABOUT: Record<AgentsFileKind, string> = {
  squads: 'Every squad as it is now, those of Axiboard and yours, with the agents of yours that they use.',
  agents: 'Every agent as it is now, those of the catalog and yours. No memory, and secrets are masked.',
};

const NAMES: Record<AgentsFileKind, string> = { squads: 'Squads as JSON', agents: 'Agents as JSON' };

async function restore(kind: AgentsFileKind): Promise<void> {
  if (!isAgreed(RESTORE_QUESTIONS[kind])) return;
  if (kind === 'squads') await changeSquads(() => window.api.restoreDefaultSquads());
  else if (await changing(() => window.api.restoreDefaultAgents())) await loadChangedAgents();
}

function JsonFile({ kind }: Readonly<{ kind: AgentsFileKind }>): React.ReactElement {
  const [said, setSaid] = React.useState('');
  const save = async (): Promise<void> => {
    const answer = await changing(() => window.api.exportAgentsFile(kind));
    setSaid(answer && 'count' in answer ? exportedAgentsText(kind, answer.count) : '');
  };
  return (
    <Field label={NAMES[kind]} text={`${ABOUT[kind]} ${SQUADS_WORDS.importNote}`}>
      <div className="pi-template-actions">
        <button type="button" className="settings-check-updates-btn" aria-label={`Import ${kind}`} onClick={() => openAgentsImport(setSaid)}>
          Import…
        </button>
        <button type="button" className="settings-check-updates-btn" aria-label={`Export ${kind}`} onClick={() => void save()}>
          Export…
        </button>
      </div>
      <div className="settings-description" role="status">
        {said}
      </div>
    </Field>
  );
}

function Defaults({ kind, count }: Readonly<{ kind: AgentsFileKind; count: number }>): React.ReactElement {
  return (
    <Field label={kind === 'squads' ? 'The squads of Axiboard' : 'The agents of the catalog'} text={changedText(kind, count)}>
      <button type="button" className="settings-check-updates-btn" aria-label={`Restore the default ${kind}`} disabled={count === 0} onClick={() => void restore(kind)}>
        Restore defaults
      </button>
    </Field>
  );
}

export function AgentsFilesSection(): React.ReactElement {
  const squads = useValue(squadsData).state?.changedDefaults ?? 0;
  const agents = useValue(changedAgents).length;
  return (
    <div className="settings-section" id="sv-squads-files">
      <div className="settings-section-title">{SQUADS_WORDS.files}</div>
      <JsonFile kind="squads" />
      <Defaults kind="squads" count={squads} />
      <JsonFile kind="agents" />
      <Defaults kind="agents" count={agents} />
    </div>
  );
}
