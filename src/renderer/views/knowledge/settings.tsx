// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings view of the Node Knowledge tab (legacy renderKnowledgeSettings, knSwitchHtml,
// knAgentRowsHtml): the code graph's settings, the agents' integration, the folders and
// the codebase-memory-mcp program. Every change saves as it is made.
import type { ChangeEvent, MouseEvent } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { pageDeps } from './page-deps';
import { KnBusy, KnIcon, KnOption, KnProjectTag, KnWorktreeTag } from './components';
import type { KnowledgeViewProps } from './registry';
import {
  knAttachedFolders, knCall, knConfirmDelete, knEditIgnore, knFolderLabel, knFolders, knFolderStatus, knIndex, knIndexAll, knPickBinary, knRedraw,
  knToastError,
} from './state';
import type { KnFolderStatus, KnResult, KnSettings } from './state';

function KnSwitch({ id, on, label, onChange }: { id: string; on: boolean | undefined; label?: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="ws-check ws-check--switch">
      <input type="checkbox" className="ws-switch-input" id={id} defaultChecked={!!on} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)} /><span className="ws-switch" />{label || null}
    </label>
  );
}

const AGENT_NAMES: [string, string][] = [['claude', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode']];

/**
 * The Agents card's rows: how Claude Code, Codex and OpenCode get the graph,
 * 'global' (their own config), 'session' (Axiboard adds it) or none (no CBM).
 */
export function KnAgentRows({ agents, enabled, platform = window.api?.platform }: { agents?: Record<string, string | undefined>; enabled?: boolean; platform?: string }) {
  return (
    <>
      {AGENT_NAMES.map(([id, name]) => {
        const how = agents?.[id];
        // OpenCode's goes into its shared service, for the folder, and needs its route (opencode-graph.js). A session
        // with a server of its own never gets it: on Windows, or started with --server or --standalone (opencode-tools.js plan).
        const given = id === 'opencode'
          ? 'Axiboard adds the server to OpenCode\'s shared service, for the folder of each of this project\'s sessions that runs in it (not one started with --server or --standalone).'
          : 'Axiboard gives this project\'s sessions the server on their command line.';
        const isNever = id === 'opencode' && how === 'session' && platform === 'win32';
        const text = how === 'global' ? `${name} has codebase-memory-mcp in its own config: every session sees the graph.`
          : isNever ? `${name} has no codebase-memory-mcp of its own: on Windows, Axiboard does not add the server to its sessions.`
          : how === 'session' ? `${name} has no codebase-memory-mcp of its own: ${enabled ? given : 'with the code graph on, Axiboard gives this project\'s sessions the server.'}${id === 'opencode' ? ' Needs OpenCode 2.4.1 or newer.' : ''}`
          : 'Needs codebase-memory-mcp.';
        const label = how === 'global' ? 'Its own' : how === 'session' && !isNever ? 'Per session' : '—';
        return (
          <div className="ws-row" key={id}>
            <div className="ws-row-k"><b>{name}</b><span>{text}</span></div>
            <div className="ws-row-v"><span className={`kn-label${how === 'global' ? '' : ' kn-label--muted'}`}>{label}</span></div>
          </div>
        );
      })}
    </>
  );
}

const SOURCE_TEXT: Record<string, string> = { override: 'from AXIBOARD_CBM', settings: 'chosen in Axiboard', agents: 'the one your agents use', installed: 'installed on this computer' };

function KnSetFolder({ f, st, onShare, onIndex, onIgnore, onDelete }: {
  f: ReturnType<typeof knFolders>[number];
  st: KnFolderStatus;
  onShare(checked: boolean): void;
  onIndex(): void;
  onIgnore(): void;
  onDelete(): void;
}) {
  const status = st;
  const busy = !!status.job && KnowledgeModel.jobActive(status.job);
  return (
    <div className="ws-row kn-set-folder" data-kn-folder={f.path}>
      <div className="ws-row-k"><b>{knFolderLabel(f)}<KnWorktreeTag folder={f} /><KnProjectTag folder={f} /></b><span className="mono" title={f.path}>{status.name ? `CBM name: ${status.name}` : 'Not indexed yet'}</span></div>
      <div className="ws-row-v">
        {f.mode === 'project' ? null : (
          <label className="ws-check" title="Write the graph to .codebase-memory/graph.db.zst in the repository at each index, so a teammate who clones it starts from it">
            <input type="checkbox" data-kn-share="" defaultChecked={!!status.shared} onChange={(e: ChangeEvent<HTMLInputElement>) => onShare(e.target.checked)} />Share with the team
          </label>
        )}
        <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="ignore" title="The files codebase-memory-mcp leaves out (.cbmignore, as .gitignore)" onClick={onIgnore}><KnIcon name="file" size={11} /><span>Ignore rules</span></button>
        {busy
          ? <><KnBusy /><span className="ws-help">{KnowledgeModel.jobText(status.job)}</span></>
          : <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="index-folder" onClick={onIndex}><KnIcon name={status.indexed ? 'refresh' : 'play'} size={11} /><span>{status.indexed ? 'Re-index' : 'Index'}</span></button>}
        {status.indexed && f.mode !== 'project' ? <button type="button" className="ws-link-danger" data-kn-act="delete" onClick={onDelete}>Delete graph…</button> : null}
      </div>
    </div>
  );
}

export function KnowledgeSettings({ project, state: s, body, hostRef }: KnowledgeViewProps) {
  const status = s.status || {};
  const settings: KnSettings = status.settings || {};
  const bin = status.binary || {};
  const found = bin.found;
  const folders = knFolders(project);
  const modeHint = (KnowledgeModel.INDEX_MODES.find(m => m.id === settings.mode) || KnowledgeModel.INDEX_MODES[0]).hint;
  const sourceText = SOURCE_TEXT[found?.source as string] || '';

  const save = async (patch: Record<string, unknown>): Promise<void> => {
    const r = await knCall<KnResult>('setKnowledgeSettings', project.id, patch);
    if (knToastError(r)) return;
    if (s.status) s.status.settings = r.settings;
    pageDeps.flashSaved(hostRef.current?.querySelector<HTMLElement>('#kn-set-saved'));
  };
  const link = async (e: MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const r = await knCall('knowledgeLinkCrossRepo', project.id);
    btn.disabled = false;
    if (knToastError(r)) return;
    s.stale = true;
    knRedraw(project);
  };
  const releases = () => { void window.api.openExternal(bin.releasePage || 'https://github.com/DeusData/codebase-memory-mcp/releases'); };
  const restart = async () => { await knCall('knowledgeRestart'); s.stale = true; knRedraw(project); };
  const selected = (e: ChangeEvent<HTMLSelectElement>): string => e.target.value;

  return (
    <div className="kn-page">
      <div className="ws-settings ws-rows kn-settings">
        <div className="ws-sec"><span>Code graph</span><span className="ws-saved" id="kn-set-saved"><KnIcon name="check" size={11} /><span>Saved</span></span></div>
        <div className="ws-card">
          <div className="ws-row">
            <div className="ws-row-k"><b>Use the code graph</b><span>On in new projects. Index the project folder and the attached folders (each one that joins it, and those without a graph when you turn this on), one graph each, with a folder inside another left out of the one around it, keep the graphs fresh as the repositories change, tell its agents about them (a Code graph section in CLAUDE.md and AGENTS.md), and give its Claude, Codex and OpenCode sessions the graph's tools. A worktree that joins the project gets a graph of its own, deleted when it leaves.</span></div>
            <div className="ws-row-v"><KnSwitch id="kn-set-enabled" on={settings.enabled} onChange={(on) => { void save({ enabled: on }); }} /></div>
          </div>
          <div className="ws-row">
            <div className="ws-row-k"><b>Refresh automatically</b><span>After a commit, a checkout or saved files, read the folder again (only what changed).</span></div>
            <div className="ws-row-v"><KnSwitch id="kn-set-refresh" on={settings.autoRefresh} onChange={(on) => { void save({ autoRefresh: on }); }} /></div>
          </div>
          <div className="ws-row">
            <div className="ws-row-k"><b>How much to read</b><span>{`${modeHint}.`}</span></div>
            <div className="ws-row-v">
              <select className="ws-select" id="kn-set-mode" defaultValue={settings.mode} onChange={(e) => { void save({ mode: selected(e) }).then(() => knRedraw(project)); }}>
                {KnowledgeModel.INDEX_MODES.map(m => <KnOption key={m.id} value={m.id} label={m.label} selected={m.id === settings.mode} />)}
              </select>
            </div>
          </div>
          <div className="ws-row">
            <div className="ws-row-k"><b>Link the repositories</b><span>Find the calls one folder makes into another (HTTP, gRPC, queues) after each index.</span></div>
            <div className="ws-row-v">
              <KnSwitch id="kn-set-cross" on={settings.crossRepo} onChange={(on) => { void save({ crossRepo: on }); }} />
              <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="link" disabled={knAttachedFolders(project).length < 2} title={knAttachedFolders(project).length < 2 ? 'Needs two attached folders with a graph' : undefined} onClick={(e) => { void link(e); }}><KnIcon name="link" size={11} /><span>Link now</span></button>
            </div>
          </div>
        </div>

        <div className="ws-sec">Agents</div>
        <div className="ws-card">
          <KnAgentRows agents={status.agents} enabled={settings.enabled} />
          <div className="ws-row">
            <div className="ws-row-k"><b>Tools in the sessions</b><span>When Axiboard adds the server: all of CBM's tools, only those that read and analyse, or the few that search and trace.</span></div>
            <div className="ws-row-v">
              <select className="ws-select" id="kn-set-profile" defaultValue={settings.toolProfile} onChange={(e) => { void save({ toolProfile: selected(e) }); }}>
                {KnowledgeModel.TOOL_PROFILES.map(p => <KnOption key={p.id} value={p.id} label={p.label} selected={p.id === settings.toolProfile} />)}
              </select>
            </div>
          </div>
        </div>

        <div className="ws-sec"><span>Folders</span>{folders.length > 1 ? <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--accent" data-kn-act="index-all" onClick={() => { void knIndexAll(project, body); }}><KnIcon name="play" size={11} /><span>Index every folder</span></button> : null}</div>
        <div className="ws-card">
          {folders.length
            ? folders.map(f => (
              <KnSetFolder
                key={f.path}
                f={f}
                st={knFolderStatus(s, f.path) || { path: f.path }}
                onShare={(on) => { void save({ share: { [f.path]: on } }); }}
                onIndex={() => { void knIndex(project, f.path, body); }}
                onIgnore={() => { void knEditIgnore(project, f.path); }}
                onDelete={() => knConfirmDelete(project, f.path, body)}
              />
            ))
            : <div className="ws-card-text muted">No folders attached.</div>}
        </div>

        <div className="ws-sec">codebase-memory-mcp</div>
        <div className="ws-card">
          <div className="ws-row">
            <div className="ws-row-k"><b>Program</b><span>{found ? `${found.version}, ${sourceText}` : 'Not found'}</span></div>
            <div className="ws-row-v">
              {found ? <span className="mono ws-path ws-path--clip" title={found.path}>{found.path}</span> : null}
              <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="pick-binary" onClick={() => { void knPickBinary(project); }}>Choose…</button>
              {found?.source === 'settings' ? <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="clear-binary" onClick={() => { void (async () => { await knCall('setKnowledgeGlobal', { binaryPath: '' }); s.stale = true; knRedraw(project); })(); }}>Use the default</button> : null}
            </div>
          </div>
          {bin.updateAvailable
            ? (
              <div className="ws-row">
                <div className="ws-row-k"><b>Update</b><span>{`${bin.latest} is out. Every CBM process on this computer must run the same version: update it where your agents get it, or here.`}</span></div>
                <div className="ws-row-v"><button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="releases" onClick={releases}><KnIcon name="globe" size={11} /><span>Release notes</span></button></div>
              </div>
            )
            : null}
          <div className="ws-row">
            <div className="ws-row-k"><b>Session</b><span>{status.client?.running ? 'Running' : status.client?.error ? status.client.error : 'Starts when the tab asks something'}</span></div>
            <div className="ws-row-v"><button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="restart" onClick={() => { void restart(); }}><KnIcon name="refresh" size={11} /><span>Restart</span></button></div>
          </div>
        </div>
        <div className="ws-foot"><span className="ws-foot-note">Changes save as you make them. The graphs live in codebase-memory-mcp's own folder on this computer; your agents see the same ones.</span></div>
      </div>
    </div>
  );
}
