// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Compare of commits (compare.ts), the cases compare.golden.test.tsx leaves out: inputs that are missing, a folder
// folded again, the table scrolled to the picked file, the diffs of a file that has none, one that cannot be read or
// whose column left the page, and a page with no document.
// Run: npx vitest run src/renderer/views/git-graph/compare/compare.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest';
import {
  gitGraphCloseComparePopup,
  gitGraphShowComparePopup,
  gitGraphCompareStepTitle,
  gitGraphCompareSubject,
  gitGraphCompareFirstPath,
  gitGraphCompareMatrix,
  gitGraphCompareOrder,
  gitGraphCompareSteps,
  gitGraphCompareTitleCommits,
  gitGraphRenderCompareDiffs,
  gitGraphRenderCompareView,
  gitGraphSelectAllHashes,
} from './compare';
import type { CompareFile, MatrixRow } from './compare';
import { first } from '../../../../../testing/must';
import { answerWith, callLoosely } from '../../../../../testing/git-graph/kit';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
let n = 0;
let calls: unknown[][];

const file = (path: string, extra: Partial<CompareFile> = {}): CompareFile => ({ path, status: 'modified', insertions: 1, deletions: 0, ...extra });
const spec = (extra: Record<string, unknown> = {}) => ({
  projectId: `cmp-cov-${++n}`,
  repoPath: '/r',
  hashes: ['a1', 'b2'],
  labels: ['A', 'B'],
  subjects: ['one', 'two'],
  ...extra,
});

function setApi(answers: Record<string, unknown> = {}): void {
  calls = [];
  const method =
    (name: string, otherwise: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      const answer = name in answers ? answers[name] : otherwise;
      return typeof answer === 'function' ? answerWith(answer, args) : Promise.resolve(answer);
    };
  Object.assign(window, {
    api: {
      getGitGraphCompareDetail: method('detail', { ok: true, files: [file('src/a.ts'), file('src/b.ts')] }),
      getGitGraphFileDiffBetween: method('diff', { ok: true, oldContent: 'old', newContent: 'new' }),
      getGitGraphFileAtRevision: method('at', { ok: true, content: 'was' }),
    },
  });
}

beforeEach(() => {
  setApi();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'createUnifiedMergeViewer');
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

test('the order of the ticked commits, the steps, the matrix and the title all take missing inputs as empty', () => {
  expect(gitGraphCompareOrder(null, null)).toEqual([]);
  expect(gitGraphCompareOrder(undefined, ['x'])).toEqual([]);
  expect(gitGraphCompareSteps(null)).toEqual([]);
  expect(gitGraphCompareSteps(['a'])).toEqual([]);
  expect(gitGraphCompareMatrix(null)).toEqual([]);
  expect(gitGraphCompareMatrix([null, [file('a')]])).toEqual([{ path: 'a', cells: [null, file('a')] }]);
  expect(callLoosely(gitGraphCompareTitleCommits, { hashes: undefined })).toEqual([]);
  expect(gitGraphCompareTitleCommits({ hashes: ['a1'], labels: ['A'] })).toEqual([{ name: 'A', subject: '' }]);
});

test('select all ticks the commits found while the search shows results, else every loaded one', () => {
  const rows = [{ hash: 'a' }, { hash: 'b' }, { hash: 'c' }];
  expect(gitGraphSelectAllHashes({ rows })).toEqual(['a', 'b', 'c']);
  expect(gitGraphSelectAllHashes({})).toEqual([]);
  expect(gitGraphSelectAllHashes({ rows, findOpen: true, findQuery: 'q', findMatches: [2, 7, 0] })).toEqual(['c', 'a']);
  expect(gitGraphSelectAllHashes({ rows, findOpen: true, findQuery: 'q' })).toEqual(['a', 'b', 'c']);
  expect(gitGraphSelectAllHashes({ rows, findOpen: true, findQuery: 'q', findMatches: [] })).toEqual(['a', 'b', 'c']);
  expect(gitGraphSelectAllHashes({ findOpen: true, findQuery: 'q', findMatches: [1] })).toEqual([]);
});

test('the first file of the table is the first one shown, else the first of the matrix, else none', () => {
  const rows: MatrixRow[] = [
    { path: 'src/a.ts', cells: [file('src/a.ts')] },
    { path: 'z.ts', cells: [file('z.ts')] },
  ];
  expect(gitGraphCompareFirstPath([], {})).toBeNull();
  expect(gitGraphCompareFirstPath(rows, { fileView: 'list' })).toBe('src/a.ts');
  expect(gitGraphCompareFirstPath(rows, { fileView: 'tree' })).toBe('src/a.ts');
  expect(gitGraphCompareFirstPath(rows, { fileView: 'tree', collapsed: new Set(['src']) })).toBe('z.ts');
  expect(gitGraphCompareFirstPath(rows.slice(0, 1), { collapsed: new Set(['src']) })).toBe('src/a.ts');
});

async function drawn(spec3 = spec({ hashes: ['a1', 'b2', 'c3'], labels: ['A', 'B', 'C'], subjects: [] })) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = gitGraphRenderCompareView(host, spec3, {});
  await flush();
  return { host, view };
}

test('a folder folded and opened again, and the picked file scrolled into view when the page can', async () => {
  const scrolled = vi.fn();
  Object.assign(Element.prototype, { scrollIntoView: scrolled });
  const { host, view } = await drawn();
  expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
  const folder = first(host, '.gg-cmp-folder');
  folder.click();
  expect(view.collapsed.has('src')).toBe(true);
  first(host, '.gg-cmp-folder').click();
  expect(view.collapsed.has('src')).toBe(false);
  first(host, '.gg-cmp-row[data-path="src/b.ts"]').click();
  expect(view.selectedPath).toBe('src/b.ts');
});

test('a comparison with no file changed says so, and one that failed to load says why', async () => {
  setApi({ detail: { ok: true, files: [] } });
  const empty = await drawn();
  expect(empty.host.querySelector('.gg-empty-row')?.textContent).toBe('No files changed between these commits.');
  expect(empty.host.querySelector('#gg-cmp-summary')?.textContent).toBe('0 files changed across 2 steps');
  setApi({ detail: { ok: true, files: [file('only.ts')] } });
  const one = await drawn(spec({ hashes: ['a1', 'b2'] }));
  expect(one.host.querySelector('#gg-cmp-summary')?.textContent).toBe('1 file changed across 1 step');
});

test('a step that gets no answer is said, and the comparison is asked for again when it is opened again', async () => {
  setApi({ detail: undefined });
  const same = spec();
  const { host, view } = await drawn(same);
  expect(view.error).toBe('Could not compare these commits.');
  expect(host.querySelector('.gg-error-state')?.textContent).toBe('Could not compare these commits.');
  setApi();
  const again = await drawn(same);
  expect(again.host.querySelector('.gg-cmp-row')).not.toBeNull();
});

test('the table is drawn again, keeping the view, when the comparison was already loaded', async () => {
  const same = spec();
  const first = await drawn(same);
  first.host.remove();
  const again = document.createElement('div');
  document.body.appendChild(again);
  const view = gitGraphRenderCompareView(again, same, {});
  expect(again.querySelector('.gg-cmp-row')).not.toBeNull();
  expect(view).toBe(first.view);
  expect(calls.filter((call) => call[0] === 'detail')).toHaveLength(1);
});

test('the diffs area is emptied when no file is picked, and left alone when the host has none', () => {
  const host = document.createElement('div');
  gitGraphRenderCompareDiffs(host, spec(), [], undefined);
  host.innerHTML = '<div id="gg-cmp-diffs"><p>old</p></div>';
  gitGraphRenderCompareDiffs(host, spec(), [], undefined);
  expect(host.querySelector('#gg-cmp-diffs')?.childElementCount).toBe(0);
});

test('a file that cannot be read in a step says why, or says it could not be loaded', async () => {
  setApi({ diff: () => Promise.resolve({ ok: false, error: 'bad object' }) });
  const first = await drawn(spec());
  expect(first.host.querySelector('.gg-cmp-diff-none')?.textContent).toBe('bad object');
  setApi({ diff: () => Promise.resolve(undefined) });
  const second = await drawn(spec());
  expect(second.host.querySelector('.gg-cmp-diff-none')?.textContent).toBe('Could not load the diff.');
});

test('a column that left the page before its diff arrived is let be', async () => {
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  setApi({
    diff: () =>
      new Promise((resolve) => {
        gate.release = resolve;
      }),
  });
  const { host } = await drawn(spec());
  host.remove();
  gate.release({ ok: true, oldContent: 'a', newContent: 'b' });
  await flush();
  expect(host.querySelector('.gg-cmp-diff-none')).toBeNull();
});

test('a diff is shown in the editor when the page has it, with an empty side when the answer has none', async () => {
  const viewer = vi.fn();
  Object.assign(window, { createUnifiedMergeViewer: viewer });
  setApi({ diff: { ok: true } });
  const { host } = await drawn(spec());
  expect(viewer).toHaveBeenCalledWith(expect.any(HTMLElement), '', '', { filename: 'src/a.ts', readOnly: true });
  expect(host.querySelector('.gg-cmp-diff-col')).not.toBeNull();
});

test('a step that did not change the file says so, and a renamed file is read under its old name', async () => {
  setApi({
    detail: vi
      .fn()
      .mockResolvedValueOnce({ ok: true, files: [file('new.ts', { oldPath: 'old.ts' })] })
      .mockResolvedValueOnce({ ok: true, files: [] }),
  });
  const { host } = await drawn(spec({ hashes: ['a1', 'b2', 'c3'], labels: ['A', 'B', 'C'] }));
  expect(host.querySelector('.gg-cmp-diff-none')?.textContent).toBe('No change in this step');
  expect(calls.some((call) => call[0] === 'at' && call[4] === 'old.ts')).toBe(true);
  expect(host.querySelector('.gg-cmp-row')?.getAttribute('title') ?? host.querySelector('.gg-cmp-file')?.getAttribute('title')).toBe('old.ts → new.ts');
});

test('closing the popup of a page with no document does nothing', () => {
  vi.stubGlobal('document', undefined);
  expect(() => {
    gitGraphCloseComparePopup();
  }).not.toThrow();
});

test('a commit with no row to read it in has no title, and a step of a comparison with no titles is named by the commits', () => {
  expect(gitGraphCompareSubject(null, 'a1')).toBe('');
  expect(gitGraphCompareSubject(undefined, '#uncommitted')).toBe('Uncommitted Changes');
  expect(gitGraphCompareStepTitle({ hashes: ['a1', 'b2'], labels: ['A', 'B'] }, { from: 'a1', to: 'b2' })).toBe('A → B');
});

test('a Tree or List press before the files have come only changes the button', async () => {
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  setApi({
    detail: () =>
      new Promise((resolve) => {
        gate.release = resolve;
      }),
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = gitGraphRenderCompareView(host, spec(), {});
  first(host, '[data-cmp-view="list"]').click();
  expect(view.fileView).toBe('list');
  expect(host.querySelector('.gg-cmp-row')).toBeNull();
  gate.release({ ok: true });
  await flush();
  expect(view.stepFiles).toEqual([[]]);
  expect(host.querySelector('.gg-empty-row')).not.toBeNull();
});

/** Viewers that can be destroyed, as the editor's own are, in the order they were made. */
function destroyableViewers(): { destroy: Mock<() => void> }[] {
  const made: { destroy: Mock<() => void> }[] = [];
  Object.assign(window, {
    createUnifiedMergeViewer: vi.fn(() => {
      const viewer = { destroy: vi.fn<() => void>() };
      made.push(viewer);
      return viewer;
    }),
  });
  return made;
}
const destroyed = (made: { destroy: Mock<() => void> }[]): number[] => made.map((viewer) => viewer.destroy.mock.calls.length);

test('the viewers of the diff columns are destroyed when another file is picked, and when the popup is closed', async () => {
  const made = destroyableViewers();
  const { host } = await drawn();
  expect(destroyed(made)).toEqual([0, 0]);
  first(host, '.gg-cmp-row[data-path="src/b.ts"]').click();
  await flush();
  expect(destroyed(made)).toEqual([1, 1, 0, 0]);
  made.length = 0;
  gitGraphShowComparePopup(spec({ hashes: ['a1', 'b2', 'c3'], labels: ['A', 'B', 'C'], subjects: [] }));
  await flush();
  expect(made.length).toBeGreaterThan(0);
  gitGraphCloseComparePopup();
  expect(destroyed(made).every((count) => count === 1)).toBe(true);
});
