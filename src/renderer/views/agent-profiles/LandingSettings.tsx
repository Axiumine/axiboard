// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before a change lands: one for every change, and one by path, as a CODEOWNERS file does
// with people. Saved as they are changed.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { AgentLandingRule } from '../../../common/ipc/agents-review-api';
import { alertOnTarget } from '../../ui/overlay-target';
import { readAgentRows, startableAgents, unavailableChoice } from './agent-start';

function useRules(projectId: string) {
  const [agents, setAgents] = useState<readonly AgentProfileRow[]>([]);
  const [rules, setRules] = useState<AgentLandingRule[]>([]);
  useEffect(() => {
    let stale = false;
    const read = async (): Promise<void> => {
      const [rows, settings] = await Promise.all([readAgentRows(), window.api.getAgentLandingSettings(projectId)]);
      if (stale) return;
      setAgents(rows);
      setRules(settings.rules);
    };
    void read().catch(() => {});
    return () => {
      stale = true;
    };
  }, [projectId]);
  const save = async (next: AgentLandingRule[]): Promise<void> => {
    const before = rules;
    setRules(next);
    const answer = await window.api.setAgentLandingRules(projectId, next);
    if (!('error' in answer)) return;
    alertOnTarget(answer.error);
    // Refused: what is saved is shown again.
    setRules(before);
  };
  return { agents, rules, save };
}

function AgentSelect({ agents, value, label, none, onPick }: Readonly<{ agents: readonly AgentProfileRow[]; value: string; label: string; none: string; onPick: (id: string) => void }>): ReactElement {
  const gone = unavailableChoice(agents, value);
  return (
    <select className="ws-select" aria-label={label} value={value} onChange={(event) => onPick(event.target.value)}>
      <option value="">{none}</option>
      {gone ? <option value={gone.id}>{gone.label}</option> : null}
      {startableAgents(agents).map((agent) => (
        <option key={agent.id} value={agent.id}>
          {agent.name}
        </option>
      ))}
    </select>
  );
}

function PathRules({ agents, rules, save }: Readonly<ReturnType<typeof useRules>>): ReactElement {
  const [pattern, setPattern] = useState('');
  const add = (profileId: string): void => {
    if (!profileId || !pattern.trim()) return;
    void save([...rules, { pattern: pattern.trim(), profileId }]);
    setPattern('');
  };
  return (
    <div className="agp-rules">
      {rules
        .filter((rule) => rule.pattern)
        .map((rule) => (
          <div key={`${rule.pattern}\0${rule.profileId}`}>
            <code>{rule.pattern}</code> › {unavailableChoice(agents, rule.profileId)?.label ?? agents.find((agent) => agent.id === rule.profileId)?.name ?? 'an agent that is gone'}{' '}
            <button type="button" className="ws-btn ws-btn--sm" onClick={() => void save(rules.filter((one) => one !== rule))}>
              Remove
            </button>
          </div>
        ))}
      <div>
        <input className="settings-input" aria-label="Paths, as a glob" placeholder="src/api/** (paths)" value={pattern} onChange={(event) => setPattern(event.target.value)} />
        <AgentSelect agents={agents} value="" label="Reviewer of these paths" none="Add a reviewer…" onPick={add} />
      </div>
    </div>
  );
}

export function LandingSettings({ projectId }: Readonly<{ projectId: string }>): ReactElement | null {
  const value = useRules(projectId);
  const { agents, rules, save } = value;
  if (!agents.length && !rules.length) return null;
  const always = rules.find((rule) => !rule.pattern)?.profileId ?? '';
  const setAlways = (profileId: string): void => void save([...rules.filter((rule) => rule.pattern), ...(profileId ? [{ pattern: '', profileId }] : [])]);
  return (
    <div className="ws-row" id="ws-set-landing">
      <div className="ws-row-k">
        <b>Before landing: review by</b>
        <span>The merge queue and the merge buttons of pull and merge requests ask a pass on the last commit, which you can pass over. The software factory leaves such a merge to you. A git push or a merge from a terminal or the Git graph asks nothing.</span>
      </div>
      <div className="ws-row-v">
        <AgentSelect agents={agents} value={always} label="Reviewer of every change" none="Nobody" onPick={setAlways} />
        <PathRules {...value} />
      </div>
    </div>
  );
}
