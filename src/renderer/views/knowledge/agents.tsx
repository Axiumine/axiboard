// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask an agent" and the agents' integration (legacy project-knowledge-agents.js): a
// session that starts on one of codebase-memory-mcp's prompts (explore_codebase,
// review_change_impact), written for the folder's graph; and the agents' integration
// that CBM's own installer sets up (previewed with --dry-run first).
//
// The dialogs are the legacy pages' (gitGraphOpenDialog), their body markup a string, as
// before. The button is a component (AskAgentButton) and, for the views that still
// draw by string, knAskAgentButtonHtml + knWireAskAgent.
import { LAUNCH_CLIS, escapeAttr, escapeHtml, harnessLabel } from '../../ui/utils';
import { pathBasename } from '../worktrees/worktrees-list';
import { KN_ICONS } from './icons';
import { KnIcon } from './components';
import { pageDeps } from './page-deps';
import { knCall, knOpenDialog } from './state';
import type { KnProject, KnResult } from './state';
import { alertOnTarget } from '../../ui/overlay-target';

export type KnAskKind = 'explore' | 'review';

/** What a dialog starts from: the question, or the change and the base branch. */
export interface KnAskDefaults {
  question?: string;
  change?: string;
  base_branch?: string;
}

function askTitle(kind: string): string {
  return kind === 'review' ? 'Start a session that reviews this change with the graph: callers, tests, boundaries, risks' : 'Start a session that answers a question about this code, graph first';
}

/** The "Ask an agent…" button, as markup. */
export function knAskAgentButtonHtml(kind: string): string {
  return `<button type="button" class="ws-ghost ws-ghost--sm ws-ghost--accent" data-kn-act="ask-agent" data-kn-ask="${kind}" title="${escapeAttr(askTitle(kind))}">${KN_ICONS.messages(11)}<span>Ask an agent…</span></button>`;
}

/** The "Ask an agent…" button of a React view. */
export function AskAgentButton({ kind, onClick }: { kind: KnAskKind; onClick: () => void }) {
  return (
    <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--accent" data-kn-act="ask-agent" data-kn-ask={kind} title={askTitle(kind)} onClick={onClick}>
      <KnIcon name="messages" size={11} /><span>Ask an agent…</span>
    </button>
  );
}

/** Wire the buttons of a view drawn by string. */
export function knWireAskAgent(project: KnProject, view: HTMLElement, folder: string, defaults: KnAskDefaults | (() => KnAskDefaults) = {}): void {
  view.querySelectorAll<HTMLElement>('[data-kn-act="ask-agent"]').forEach(btn => {
    btn.onclick = () => knAskAgent(project, folder, btn.dataset.knAsk as string, typeof defaults === 'function' ? defaults() : defaults || {});
  });
}

/** A dialog: the question (or the change), the CLI; then the session starts with CBM's prompt. */
export function knAskAgent(project: KnProject, folder: string, kind: string, defaults: KnAskDefaults = {}): void {
  const review = kind === 'review';
  const clis: readonly string[] = LAUNCH_CLIS;
  const cliOptions = clis.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(harnessLabel(c))}</option>`).join('');
  const fields = review
    ? `<label class="gg-field"><span class="gg-field-label">The change</span><input type="text" class="gg-field-input" data-kn-field="change" value="${escapeAttr(defaults.change || 'the uncommitted changes')}"></label>
       <label class="gg-field"><span class="gg-field-label">Base branch (empty: main or master)</span><input type="text" class="gg-field-input" data-kn-field="base" value="${escapeAttr(defaults.base_branch || '')}"></label>`
    : `<label class="gg-field"><span class="gg-field-label">Question about ${escapeHtml(pathBasename(folder))}</span><textarea class="gg-field-input" data-kn-field="question" rows="3" placeholder="How does a request reach the database?">${escapeHtml(defaults.question || '')}</textarea></label>`;
  const handle = knOpenDialog({
    title: review ? 'Review the change with an agent' : 'Ask an agent about the code',
    bodyHtml: `${fields}<label class="gg-field"><span class="gg-field-label">Agent</span><select class="gg-field-input" data-kn-field="cli">${cliOptions}</select></label>
      <p class="kn-dialog-text">The session starts in this project with codebase-memory-mcp's ${review ? 'change-impact review' : 'graph-first exploration'} prompt for <span class="mono">${escapeHtml(pathBasename(folder))}</span>.</p>`,
    primaryLabel: 'Start session',
    focusSelector: review ? '[data-kn-field="change"]' : '[data-kn-field="question"]',
    onSubmit: async () => {
      const value = (name: string): string => handle.dialog.querySelector<HTMLInputElement>(`[data-kn-field="${name}"]`)?.value?.trim() || '';
      const args = review ? { change: value('change'), base_branch: value('base') } : { question: value('question') };
      if (!review && !(args as { question: string }).question) throw new Error('Write the question first');
      const r = await knCall<KnResult & { text?: string }>('knowledgePrompt', project.id, folder, review ? 'review_change_impact' : 'explore_codebase', args);
      if (r?.error) throw new Error(r.error as string);
      const target = pageDeps.launchTargetFor(project, null);
      const options = await pageDeps.resolveDefaultSessionOptions(target);
      options.runtime = value('cli') || 'claude';
      options.initialPrompt = r.text;
      handle.close();
      void pageDeps.launchNewSession(target, options);
    },
  });
}

/** The agents' integration by CBM's installer: its --dry-run in a dialog, then install. */
export async function knInstallAgents(onDone?: (result: KnResult) => void): Promise<void> {
  const preview = await knCall<KnResult & { output?: string }>('knowledgeInstallAgents', { dryRun: true });
  if (preview?.error && !preview.output) { alertOnTarget(preview.error as string); return; }
  const handle = knOpenDialog({
    title: 'Set up codebase-memory-mcp for your agents',
    bodyHtml: `<p class="kn-dialog-text">codebase-memory-mcp's installer registers its MCP server with every coding agent it finds on this computer, and adds its skill, its hooks (context only: they never block a tool) and its graph agents. This is what it would change:</p>
      <pre class="kn-source kn-install-preview">${escapeHtml(preview.output || 'Nothing to change.')}</pre>
      <p class="kn-dialog-text">Without it, Axiboard still gives this project's Claude and Codex sessions the server, on their own command line.</p>`,
    primaryLabel: 'Install',
    onSubmit: async () => {
      const r = await knCall<KnResult & { output?: string }>('knowledgeInstallAgents', { dryRun: false });
      if (r?.error) throw new Error(`${r.error}${r.output ? `\n${r.output.slice(-600)}` : ''}`);
      handle.close();
      onDone?.(r);
    },
  });
}
