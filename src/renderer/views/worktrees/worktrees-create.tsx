// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's "New worktree" dialog (the former project-worktrees-view.js:
// wtRefFolderName, wtPreviewTemplate, wtOptionsHtml, wtStartPointOptions,
// wtCreateDialog, wtAfterCreate) as typed twins: the pure helpers, the markup
// of the form body, the options the branch lists fill in, the spec the form
// submits and the steps after a worktree is made. The modal frame itself
// (wtFormDialog) is WtFormDialog.tsx's. The form's body is markup (the dialog
// frame puts it in); what is read later, the options of the branch selects and
// the local files, is drawn by React roots on the select and the slot
// (WtCreateParts.tsx). Same ids, classes, text and IPC calls as the legacy.
import { present } from '../../../common/present';
import { textOr } from '../../../common/unknown-values';
import { mountIsland, isMounted } from '../../app/mount';
import { escapeHtml } from '../../ui/utils';
import { WtEnvList, WtOptions } from './WtCreateParts';
import type { WtOption } from './WtCreateParts';
import { WT_START_OPTIONS, pathBasename, wtShortPath } from './worktrees-list';
import type { WorktreeRepo, WorktreeSettings, WtNotice } from './worktrees-list';
import type { AfterCreateDeps, ApiAnswer, CreateBranchLists, CreateBranchOptions, CreateFormContext, CreateFormHandle, CreateFormUi, CreateFormValues, CreatedWorktree, CreateOutcome, CreateSpec, CreateSubmit, OptionList, WtBranches } from './worktrees-create-types';

export type { WtOption } from './WtCreateParts';
export type * from './worktrees-create-types';

// --- Pure helpers ---

/** escapeHtml leaves quotes alone; attribute values need them escaped too. */
export function wtAttr(value: unknown): string {
  const sent: unknown = value ?? '';
  return String(sent).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A branch name as a folder name, the same way main does it. */
export function wtRefFolderName(ref: unknown): string {
  return textOr(ref)
    .replace(/[\\/]+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|(?<!-)-+$/g, '')
    .slice(0, 80);
}

type TemplateVar = 'BASE_PATH' | 'BASE_ROOT' | 'BASE_NAME' | 'REF_NAME' | 'INDEX' | 'PROJECT_ROOT';

/** The template filled in for a preview; main adds a number when the folder is taken. */
export function wtPreviewTemplate(template: unknown, repo: { mainPath?: string | null } | null | undefined, ref: unknown, projectRoot: string | null | undefined): string {
  const base = textOr(repo?.mainPath).replace(/\.git$/i, '');
  const parts = base.split(/[\\/]/);
  const vars: Record<TemplateVar, string> = {
    BASE_PATH: base,
    BASE_ROOT: parts.slice(0, -1).join('/') || '/',
    BASE_NAME: parts[parts.length - 1] || '',
    REF_NAME: wtRefFolderName(ref) || 'worktree',
    INDEX: '1',
    PROJECT_ROOT: projectRoot || '',
  };
  return textOr(template).replace(/\$(BASE_PATH|BASE_ROOT|BASE_NAME|REF_NAME|INDEX|PROJECT_ROOT)/g, (_m, name: TemplateVar) => vars[name]);
}

export function wtOptionsHtml(items: readonly WtOption[], selected: string): string {
  return items.map(([value, label, disabled]) => `<option value="${wtAttr(value)}" ${value === selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${escapeHtml(label)}</option>`).join('');
}

type StartPointBranches = { mainBranch?: string | null; local?: { name: string }[]; remote?: { name: string }[] } | null | undefined;

/** Start points for a new branch or a detached checkout: HEAD, local then remote branches. */
export function wtStartPointOptions(branches: StartPointBranches): WtOption[] {
  const head = branches?.mainBranch ? `HEAD of the main worktree (${branches.mainBranch})` : 'HEAD of the main worktree';
  const items: WtOption[] = [['', head]];
  for (const branch of branches?.local || []) items.push([branch.name, branch.name]);
  for (const branch of branches?.remote || []) items.push([branch.name, branch.name]);
  return items;
}

/** A checkbox row of the dialogs (legacy wtCheck). */
export function wtCheckHtml(id: string, label: string, help = '', checked = false): string {
  const under = help ? `<span class="wt-check-help">${help}</span>` : '';
  return `<label class="wt-check"><input type="checkbox" id="${wtAttr(id)}" ${checked ? 'checked' : ''}><span>${label}${under}</span></label>`;
}

// --- The form body ---

/** The repositories to choose from: the ones shown in the tabs, without the broken ones. */
export function createRepos(shown: readonly WorktreeRepo[]): WorktreeRepo[] {
  return shown.filter((item) => !item.error);
}

/** The repository the dialog starts on: the one asked for if usable, else the first. */
export function createStartRepo(repo: WorktreeRepo | null | undefined, repos: readonly WorktreeRepo[]): WorktreeRepo {
  return repo && !repo.error ? repo : present(repos[0], 'repository');
}

/** One repository of the select. */
function repoOptionHtml(item: WorktreeRepo, index: number, current: WorktreeRepo, homeDir: string): string {
  const label = `${item.name} · ${wtShortPath(item.mainPath, homeDir)}`;
  const chosen = item === current ? 'selected' : '';
  return `<option value="${index}" ${chosen}>${escapeHtml(label)}</option>`;
}

/** The repository: a select of them, or the only one named. */
function repoFieldHtml(repos: readonly WorktreeRepo[], current: WorktreeRepo, homeDir: string): string {
  if (repos.length > 1) {
    const options = repos.map((item, i) => repoOptionHtml(item, i, current, homeDir)).join('');
    return `<label class="new-project-label">Repository</label><select class="ws-select wt-field" id="wt-c-repo">${options}</select>`;
  }
  return `<div class="add-project-hint">In <b>${escapeHtml(current.name)}</b> · <span class="mono">${escapeHtml(wtShortPath(current.mainPath, homeDir))}</span></div>`;
}

/** The markup of the dialog body (what wtFormDialog gets as `html`). */
export function createDialogHtml(repos: readonly WorktreeRepo[], current: WorktreeRepo, settings: WorktreeSettings & { copyPatterns?: string[]; postCreateCmd?: string; startAfterCreate?: string } = {}, homeDir = ''): string {
  return `
    ${repoFieldHtml(repos, current, homeDir)}
    <label class="new-project-label">Check out</label>
    <div class="wt-modes" role="radiogroup">
      <label class="wt-mode"><input type="radio" name="wt-c-mode" value="new" checked><span>New branch</span></label>
      <label class="wt-mode"><input type="radio" name="wt-c-mode" value="existing"><span>Existing branch</span></label>
      <label class="wt-mode"><input type="radio" name="wt-c-mode" value="remote"><span>Remote branch</span></label>
      <label class="wt-mode"><input type="radio" name="wt-c-mode" value="detached"><span>Detached</span></label>
    </div>
    <div class="wt-c-fields" data-for="new">
      <label class="new-project-label">Branch name</label>
      <input type="text" class="ws-input wt-field" id="wt-c-branch" placeholder="feature/my-change" spellcheck="false" autocomplete="off">
      <label class="new-project-label">Start from</label>
      <select class="ws-select wt-field" id="wt-c-start"></select>
    </div>
    <div class="wt-c-fields" data-for="existing" hidden>
      <label class="new-project-label">Branch</label>
      <select class="ws-select wt-field" id="wt-c-existing"></select>
    </div>
    <div class="wt-c-fields" data-for="remote" hidden>
      <label class="new-project-label">Remote branch</label>
      <select class="ws-select wt-field" id="wt-c-remote"></select>
      <label class="new-project-label">Local branch</label>
      <input type="text" class="ws-input wt-field" id="wt-c-local" spellcheck="false" autocomplete="off">
    </div>
    <div class="wt-c-fields" data-for="detached" hidden>
      <label class="new-project-label">At</label>
      <select class="ws-select wt-field" id="wt-c-detach"></select>
    </div>
    <label class="new-project-label">Folder</label>
    <div class="wt-path-row">
      <input type="text" class="ws-input wt-field mono" id="wt-c-path" spellcheck="false" autocomplete="off">
      <button type="button" class="ws-btn ws-btn--sm" id="wt-c-browse" title="Pick the folder to put the worktree in">Choose…</button>
    </div>
    <div class="add-project-hint wt-hint">From the folder template in Worktree settings. Change it freely.</div>
    ${wtCheckHtml('wt-c-attach', 'Attach to the project', "Listed with the project's folders and in the Git tab, and added to new sessions of the project.")}
    <div id="wt-c-env"></div>
    ${settings.copyPatterns?.length ? `<div class="add-project-hint wt-hint">Also copies what matches <span class="mono">${escapeHtml(settings.copyPatterns.join(', '))}</span>.</div>` : ''}
    ${settings.postCreateCmd ? wtCheckHtml('wt-c-post', `Then run <code>${escapeHtml(settings.postCreateCmd)}</code>`, 'In the new worktree, before anything opens there.', true) : ''}
    <label class="new-project-label">Then open</label>
    <select class="ws-select wt-field" id="wt-c-after">${wtOptionsHtml(WT_START_OPTIONS, settings.startAfterCreate || 'none')}</select>`;
}

// --- What the branch lists fill in (legacy fillBranches) ---

export function createBranchLists(result: WtBranches): CreateBranchLists {
  const starts = wtStartPointOptions(result);
  const local: WtOption[] = result.local.map((b) => [b.name, result.checkedOut[b.name] ? `${b.name} (in ${pathBasename(result.checkedOut[b.name])})` : b.name, !!result.checkedOut[b.name]]);
  const free = local.find((item) => !item[2]);
  const remote: WtOption[] = result.remote.map((b) => [b.name, b.name]);
  const [firstRemote] = remote;
  return {
    start: { items: starts, selected: '' },
    detach: { items: starts.map(([v, l]): WtOption => [v, v ? l : l.replace('HEAD of', 'The HEAD of')]), selected: '' },
    existing: local.length ? { items: local, selected: free ? free[0] : '' } : { items: [['', result.hg ? 'No bookmarks' : 'No local branches', true]], selected: '' },
    remote: firstRemote ? { items: remote, selected: firstRemote[0] } : { items: [['', 'No remote branches (fetch first)', true]], selected: '' },
  };
}

/** The innerHTML of #wt-c-start, #wt-c-detach, #wt-c-existing and #wt-c-remote once the branches are read. */
export function createBranchOptions(result: WtBranches): CreateBranchOptions {
  const lists = createBranchLists(result);
  const html = (list: OptionList): string => wtOptionsHtml(list.items, list.selected);
  return {
    start: html(lists.start),
    detach: html(lists.detach),
    existing: result.local.length ? html(lists.existing) : '<option value="" disabled selected>No local branches</option>',
    remote: result.remote.length ? html(lists.remote) : '<option value="" disabled selected>No remote branches (fetch first)</option>',
  };
}

/** The local branch name suggested for a remote one ("origin/feat" gives "feat"). */
export function createRemoteLocalName(branches: WtBranches | null, remoteName: string): string {
  const remote = branches?.remote.find((b) => b.name === remoteName);
  return remote ? remoteName.slice(remote.remote.length + 1) : '';
}

/** The markup of the "Local files to copy" list, or '' when there are none. */
export function createEnvHtml(files: readonly string[], defaults: readonly string[] = []): string {
  if (!files.length) return '';
  const set = new Set(defaults);
  const boxes = files.map((name, i) => {
    const ticked = set.has(name) ? 'checked' : '';
    return `<label class="wt-check wt-check--inline"><input type="checkbox" data-env="${i}" ${ticked}><span class="mono">${escapeHtml(name)}</span></label>`;
  });
  return `
      <label class="new-project-label">Local files to copy</label>
      <div class="wt-env-list">${boxes.join('')}</div>`;
}

// --- The form's values: the ref, the folder, the spec ---

/** The ref the folder name comes from, for the mode chosen. */
export function createRefFor(form: Pick<CreateFormValues, 'mode' | 'branch' | 'existing' | 'remote' | 'local' | 'detach'>, branches: { mainBranch?: string | null } | null): string {
  const m = form.mode;
  if (m === 'new') return form.branch.trim();
  if (m === 'existing') return form.existing;
  if (m === 'remote') return form.local.trim() || form.remote;
  return form.detach || branches?.mainBranch || 'detached';
}

/** The folder "Choose…" gives: the parent picked plus the folder name of the ref. */
export function createBrowsePath(parent: string, ref: string, currentPath: string): string {
  const name = wtRefFolderName(ref) || pathBasename(currentPath) || 'worktree';
  return `${parent.replace(/(?<![\\/])[\\/]+$/, '')}/${name}`;
}

/** What createWorktree is given for the form, or the error to show. */
export function buildCreateSpec(repoPath: string, form: CreateFormValues, envFiles: readonly string[]): CreateSubmit {
  const m = form.mode;
  const spec: CreateSpec = {
    repoPath,
    mode: m,
    path: form.path.trim(),
    attach: form.attach,
    copyEnv: [],
  };
  if (m === 'new') {
    spec.branch = form.branch.trim();
    spec.startPoint = form.start;
    if (!spec.branch) return { error: 'Name the new branch.' };
  } else if (m === 'existing') {
    spec.branch = form.existing;
    if (!spec.branch) return { error: 'Pick a branch.' };
  } else if (m === 'remote') {
    spec.remoteBranch = form.remote;
    spec.branch = form.local.trim();
    if (!spec.remoteBranch) return { error: 'Pick a remote branch.' };
  } else {
    spec.startPoint = form.detach;
  }
  spec.copyEnv = form.envChecked.map((i) => envFiles[i]).filter((name): name is string => !!name);
  return { spec, runPost: form.post, after: form.after };
}

// --- After the dialog ---

/** What was made, in words. */
function createdSentence(result: CreateOutcome['result']): string {
  const made = result.worktree;
  const label = made.branch || pathBasename(made.path);
  const details: string[] = [];
  if (result.copied?.length) details.push(`copied ${result.copied.join(', ')}`);
  if (result.attached) details.push('attached to the project');
  const more = details.length ? ` (${details.join('; ')})` : '';
  return `Created ${label}${more}`;
}

/** What the notice says once the post-create command has answered. */
function postCreateNotice(createdText: string, ran: Awaited<ReturnType<AfterCreateDeps['api']>>): WtNotice {
  if (ran?.ok) return { kind: 'ok', text: `${createdText}. The post-create command finished.`, output: ran.output || '' };
  return { kind: 'error', text: `${createdText}, but ${ran?.error || 'the post-create command failed'}. The worktree is there.`, output: ran?.output || '' };
}

/** Run the project's command in the new worktree, say how it went and read the list again. */
async function runPostCreate(projectId: string, path: string, createdText: string, deps: AfterCreateDeps): Promise<void> {
  deps.setNotice({ kind: 'busy', text: `${createdText}. Running the post-create command…` });
  const ran = await deps.api('runWorktreePostCreate', projectId, path);
  deps.setNotice(postCreateNotice(createdText, ran));
  await deps.reload();
}

/** After the dialog: say what was made, run the post-create command, open what was asked. */
export async function wtAfterCreate(projectId: string, { result, runPost, after }: CreateOutcome, deps: AfterCreateDeps): Promise<void> {
  const made = result.worktree;
  const createdText = createdSentence(result);
  deps.setNotice({ kind: result.warnings?.length ? 'error' : 'ok', text: [createdText, ...(result.warnings || [])].join('. ') });
  await deps.reload();
  if (runPost && result.postCreateCmd) await runPostCreate(projectId, made.path, createdText, deps);
  if (after && after !== 'none') await deps.startSession({ path: made.path }, after);
}

// --- The controls (legacy onReady and submit of wtCreateDialog) ---

// Main answers the branches, or the worktree it made, whenever it says ok.
const saysBranches = (answer: ApiAnswer | null | undefined): answer is ApiAnswer & WtBranches => !!answer?.ok;
const saysCreated = (answer: ApiAnswer | null | undefined): answer is ApiAnswer & CreatedWorktree => !!answer?.ok;

/** Read the form's controls. */
export function readCreateForm(dialog: HTMLElement): CreateFormValues {
  const value = (sel: string): string => present(dialog.querySelector<HTMLInputElement | HTMLSelectElement>(sel), sel).value;
  const checked = (sel: string) => dialog.querySelector<HTMLInputElement>(sel)?.checked ?? false;
  return {
    mode: dialog.querySelector<HTMLInputElement>('input[name="wt-c-mode"]:checked')?.value || 'new',
    branch: value('#wt-c-branch'),
    start: value('#wt-c-start'),
    existing: value('#wt-c-existing'),
    remote: value('#wt-c-remote'),
    local: value('#wt-c-local'),
    detach: value('#wt-c-detach'),
    path: value('#wt-c-path'),
    attach: checked('#wt-c-attach'),
    envChecked: [...dialog.querySelectorAll<HTMLInputElement>('#wt-c-env input[data-env]:checked')].map((input) => Number(input.dataset.env)),
    post: checked('#wt-c-post'),
    after: value('#wt-c-after'),
  };
}

/** The open form: its dialog, what it was opened with, and what the answers have filled in so far. */
interface OpenForm {
  ui: CreateFormUi;
  dialog: HTMLElement;
  ctx: CreateFormContext;
  pathInput: HTMLInputElement;
  current: WorktreeRepo;
  branches: WtBranches | null;
  envFiles: string[];
  pathEdited: boolean;
  suggestTimer: ReturnType<typeof setTimeout> | undefined;
  // Answers can arrive out of order when the repository or the branch name
  // changes quickly; only the latest of each kind is used.
  latest: { suggest: number; branches: number; env: number; lists: number };
}

function pickIn(form: OpenForm, sel: string): HTMLElement {
  return present(form.dialog.querySelector<HTMLElement>(sel), sel);
}

/** A field or a select of the form. */
function fieldIn(form: OpenForm, sel: string): HTMLInputElement | HTMLSelectElement {
  return present(form.dialog.querySelector<HTMLInputElement | HTMLSelectElement>(sel), sel);
}

const refOf = (form: OpenForm): string => createRefFor(readCreateForm(form.dialog), form.branches);

/** Where main would put the worktree, into the folder field: an answer overtaken or a folder typed meanwhile leaves it. */
async function askPath(form: OpenForm): Promise<void> {
  const { ctx, latest } = form;
  const mine = ++latest.suggest;
  const result = await ctx.api('suggestWorktreePath', ctx.projectId, form.current.mainPath, refOf(form));
  if (mine !== latest.suggest || !result?.ok || form.pathEdited) return;
  const { pathInput } = form;
  Object.assign(pathInput, { value: result.path }); // as answered, whatever it is
  // The end of the path is the part that changes; keep it in view.
  pathInput.scrollLeft = pathInput.scrollWidth;
}

/** Ask where the worktree would go, a moment after the last change, unless the folder was typed. */
function suggestPath(form: OpenForm): void {
  if (form.pathEdited) return;
  clearTimeout(form.suggestTimer);
  form.suggestTimer = setTimeout(() => {
    void askPath(form);
  }, 150);
}

function syncRemoteLocal(form: OpenForm): void {
  fieldIn(form, '#wt-c-local').value = createRemoteLocalName(form.branches, fieldIn(form, '#wt-c-remote').value);
}

/** The repository's branches into the four selects. */
async function fillBranches(form: OpenForm): Promise<void> {
  const { ui, ctx, latest } = form;
  form.branches = null;
  const mine = ++latest.branches;
  const result = await ctx.api('listWorktreeBranches', ctx.projectId, form.current.mainPath);
  if (mine !== latest.branches) return;
  if (!saysBranches(result)) {
    ui.setError(result?.error || 'Could not read the branches.');
    return;
  }
  form.branches = result;
  const lists = createBranchLists(result);
  const generation = ++latest.lists;
  const fill = (sel: string, list: OptionList) => {
    mountIsland(pickIn(form, sel), <WtOptions key={generation} items={list.items} selected={list.selected} />, { sync: true });
  };
  fill('#wt-c-start', lists.start);
  fill('#wt-c-detach', lists.detach);
  fill('#wt-c-existing', lists.existing);
  fill('#wt-c-remote', lists.remote);
  syncRemoteLocal(form);
  suggestPath(form);
}

/** The repository's local files into the boxes of "Local files to copy". */
async function fillEnv(form: OpenForm): Promise<void> {
  const { ctx, latest } = form;
  const slot = pickIn(form, '#wt-c-env');
  if (isMounted(slot)) mountIsland(slot, null, { sync: true });
  form.envFiles = [];
  const mine = ++latest.env;
  const result = await ctx.api('listEnvFiles', form.current.mainPath);
  if (mine !== latest.env) return;
  const files = result?.files || [];
  if (!files.length) return;
  mountIsland(slot, <WtEnvList files={files} defaults={result?.defaults || []} />, { sync: true });
  form.envFiles = files;
}

/** The mode switch and the fields of the ref: each change suggests the folder again. */
function wireRefFields(form: OpenForm): void {
  const { dialog } = form;
  const suggest = () => suggestPath(form);
  dialog.querySelectorAll<HTMLInputElement>('input[name="wt-c-mode"]').forEach((input) => {
    input.onchange = () => {
      const mode = readCreateForm(dialog).mode;
      dialog.querySelectorAll<HTMLElement>('.wt-c-fields').forEach((fields) => {
        fields.hidden = fields.dataset.for !== mode;
      });
      suggest();
    };
  });
  pickIn(form, '#wt-c-branch').oninput = suggest;
  pickIn(form, '#wt-c-existing').onchange = suggest;
  pickIn(form, '#wt-c-remote').onchange = () => {
    syncRemoteLocal(form);
    suggest();
  };
  pickIn(form, '#wt-c-local').oninput = suggest;
  pickIn(form, '#wt-c-detach').onchange = suggest;
}

/** The folder: typed, or picked with "Choose…". */
function wireFolderFields(form: OpenForm): void {
  const { ctx, pathInput } = form;
  pathInput.oninput = () => {
    form.pathEdited = !!pathInput.value.trim();
  };
  pickIn(form, '#wt-c-browse').onclick = async () => {
    const parent = await ctx.api('browseFolder');
    if (!parent || typeof parent !== 'string') return;
    pathInput.value = createBrowsePath(parent, refOf(form), pathInput.value);
    form.pathEdited = true;
  };
}

function wireRepoSelect(form: OpenForm): void {
  const repoSelect = form.dialog.querySelector<HTMLSelectElement>('#wt-c-repo');
  if (!repoSelect) return;
  repoSelect.onchange = () => {
    form.current = form.ctx.repos[Number(repoSelect.value)] || form.current;
    form.ui.setError('');
    void fillBranches(form);
    void fillEnv(form);
  };
}

async function submitForm(form: OpenForm): Promise<Awaited<ReturnType<CreateFormHandle['submit']>>> {
  const { ctx } = form;
  const built = buildCreateSpec(form.current.mainPath, readCreateForm(form.dialog), form.envFiles);
  if ('error' in built) return built;
  const result = await ctx.api('createWorktree', ctx.projectId, built.spec);
  if (!saysCreated(result)) return { error: result?.error || 'Could not create the worktree.' };
  return { result, runPost: built.runPost, after: built.after };
}

/**
 * Wire the controls of the dialog body (what the legacy onReady does): the mode
 * switch, the folder suggestion, the branch lists, the local files, "Choose…",
 * the repository select. Returns the submit the confirm button runs.
 */
export function wireCreateForm(ui: CreateFormUi, ctx: CreateFormContext): CreateFormHandle {
  const { dialog } = ui;
  const branchInput = present(dialog.querySelector<HTMLInputElement>('#wt-c-branch'), '#wt-c-branch');
  const form: OpenForm = {
    ui,
    dialog,
    ctx,
    current: ctx.start,
    branches: null,
    envFiles: [],
    pathEdited: false,
    suggestTimer: undefined,
    pathInput: present(dialog.querySelector<HTMLInputElement>('#wt-c-path'), '#wt-c-path'),
    latest: { suggest: 0, branches: 0, env: 0, lists: 0 },
  };
  wireRefFields(form);
  wireFolderFields(form);
  wireRepoSelect(form);
  void fillBranches(form);
  void fillEnv(form);
  branchInput.focus();
  return { submit: () => submitForm(form) };
}
