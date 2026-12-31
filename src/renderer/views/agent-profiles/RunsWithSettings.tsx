// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs with: the CLI, the account, the model and the effort of an agent.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { CLAUDE_EFFORTS, CODEX_EFFORTS } from '../../../../shared/src/session-config';
import { AGENT_CLIS, type AgentCli, type AgentDraft, type AgentProfile } from '../../../../shared/src/agent-profile';
import type { AgentPreflight } from '../../../common/ipc/agents-api';
import { claudeAccounts, loadClaudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { changeAgent } from './agent-changes';
import { CLI_NAMES, CliIcon } from './agent-look';
import { Field, Group, SelectSetting, TextSetting, type Option } from './settings-fields';

const save = (id: string, change: AgentDraft): Promise<boolean> => changeAgent(id, change).then(Boolean);

const CLI_TEXT: Record<AgentCli, string> = {
  claude: 'Anthropic, with your Claude login',
  codex: 'OpenAI, with your Codex login',
  opencode: 'The providers you added to OpenCode',
};

function CliPicker({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  return (
    <div className="agp-clis" role="radiogroup" aria-label="Runs with">
      {AGENT_CLIS.map((cli) => (
        <button key={cli} type="button" role="radio" aria-checked={agent.cli === cli} className={`permission-option${agent.cli === cli ? ' selected' : ''}`} onClick={() => agent.cli !== cli && void save(agent.id, { cli })}>
          <span className="perm-name">
            <CliIcon cli={cli} size={14} /> {CLI_NAMES[cli]}
          </span>
          <span className="perm-desc">{CLI_TEXT[cli]}</span>
        </button>
      ))}
    </div>
  );
}

const BILLING: Record<AgentPreflight['billing'], string> = { subscription: 'subscription', usage: 'pay per use', unknown: 'not known' };

/** How a session with these choices would be paid, asked of main with no folder; nothing until it answers. */
function BillingLabel({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement | null {
  const [billing, setBilling] = useState<AgentPreflight['billing'] | null>(null);
  const { id, cli, claudeConfigDir } = agent;
  useEffect(() => {
    let isCurrent = true;
    setBilling(null);
    void window.api
      .checkAgentStart({ profileId: id, projectId: null, projectPath: '' })
      .then((check) => {
        if (isCurrent && !('error' in check)) setBilling(check.billing);
      })
      .catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [id, cli, claudeConfigDir]);
  return billing && <span className="ws-chip">{BILLING[billing]}</span>;
}

function Account({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const accounts = useValue(claudeAccounts);
  useEffect(() => {
    void loadClaudeAccounts();
  }, []);
  if (agent.cli !== 'claude') {
    return (
      <Field label="Account" text={agent.cli === 'codex' ? 'Axiboard uses one Codex login: the one you already have.' : 'The providers you added to OpenCode.'}>
        <span className="ws-chip">{CLI_NAMES[agent.cli]} login</span> <BillingLabel agent={agent} />
      </Field>
    );
  }
  const known: Option[] = accounts.map((account) => ({ value: account.id, label: account.label }));
  const saved = agent.claudeConfigDir;
  // A folder forgotten since stays in the list, so that it is not shown as Automatic.
  if (saved && !known.some((option) => option.value === saved)) known.push({ value: saved, label: `${saved} (not known)` });
  return (
    <Field label="Account" text="Used when the project has no account of its own. Automatic follows the shell.">
      <SelectSetting label="Account" value={saved} options={[{ value: '', label: 'Automatic' }, ...known]} onSave={(claudeConfigDir) => void save(agent.id, { claudeConfigDir })} /> <BillingLabel agent={agent} />
    </Field>
  );
}

/** The models Codex says it has; none for the other CLIs, or before it was ever read. */
function useCodexModels(cli: AgentCli): readonly string[] {
  const [models, setModels] = useState<readonly string[]>([]);
  useEffect(() => {
    if (cli !== 'codex') return;
    void window.api
      .getCodexModels()
      .then((found) => setModels(found.map((model) => model.slug)))
      .catch(() => {});
  }, [cli]);
  return cli === 'codex' ? models : [];
}

const MODEL_HINTS: Record<AgentCli, string> = {
  claude: 'Blank uses Claude’s default. An alias or a full model name.',
  codex: 'Blank uses Codex’s default.',
  opencode: 'Blank uses OpenCode’s default. provider/model, as OpenCode lists it.',
};

function Effort({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  if (agent.cli === 'opencode') {
    return (
      <Field label="Effort" text="One of the model’s variants. Blank uses OpenCode’s default.">
        <TextSetting label="Effort" value={agent.effort} placeholder="default" onSave={(effort) => save(agent.id, { effort })} />
      </Field>
    );
  }
  const efforts = agent.cli === 'claude' ? CLAUDE_EFFORTS : CODEX_EFFORTS;
  return (
    <Field label="Effort">
      <SelectSetting label="Effort" value={agent.effort} options={efforts.map(({ value, label }) => ({ value: String(value), label }))} onSave={(effort) => void save(agent.id, { effort })} />
    </Field>
  );
}

export function RunsWithSettings({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const codexModels = useCodexModels(agent.cli);
  const suggestions = agent.cli === 'claude' ? ['fable', 'opus', 'sonnet'] : codexModels;
  return (
    <Group title="Account and model">
      <Field label="Runs with" text="The CLI installed on this computer, with the login it already has. Axiboard keeps no copy of it." wide>
        <CliPicker agent={agent} />
      </Field>
      <Account agent={agent} />
      <Field label="Model" text={MODEL_HINTS[agent.cli]}>
        <TextSetting key={agent.cli} label="Model" value={agent.model} placeholder="default" suggestions={suggestions} onSave={(model) => save(agent.id, { model })} />
      </Field>
      <Effort key={agent.cli} agent={agent} />
    </Group>
  );
}
