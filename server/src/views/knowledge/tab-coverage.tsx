// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Coverage: what the index says of the files and folders asked about, what the folder's graph does not hold, the
// repositories inside it and the graphs that repeat it.
import type { ReactNode } from 'react';
import type { Coverage, IndexGaps } from '@axiboard/shared/knowledge-model';
import type { KnowledgeFolder } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { createKept } from '../files/kept';
import { attachFolder, deleteInnerGraph } from './actions';
import { checkPaths, readGaps, readModules } from './data';
import type { Inside } from './data';
import { FieldLine, useField } from './field';
import { createCells, keptData } from './kept';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { checkSection, coverageSections, modulesFailed } from './sections-status';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';
import { useIgnoreRules, useOpenRow } from './use-open';

interface Read {
  readonly gaps: IndexGaps;
  readonly inside: Inside;
}

const useKeptPaths = createKept<string>();
const useKeptCheck = createAsks<Coverage | null>();
const useKeptRead = createCells<Read>();

function sectionsOf(read: Read | undefined, check: Coverage | null | undefined, folder: KnowledgeFolder): Section[] {
  const asked = check ? [checkSection(check)] : [];
  if (!read) return asked;
  const { gaps, inside } = read;
  const failed = inside && 'error' in inside ? [modulesFailed(inside.error)] : [];
  const modules = inside && 'modules' in inside ? inside.modules : null;
  return [...asked, ...failed, ...coverageSections(gaps, modules, folder)];
}

/** Attaching a repository left out, deleting a graph that repeats this one, and the ignore rules. */
function useCoverageActions({ projectId, folder, reload }: TabProps) {
  const { link, dialogs } = useShell();
  const run = useRun();
  const rules = useIgnoreRules(projectId);
  const openRow = useOpenRow(projectId, folder.path);
  const open = (row: Row, sectionId: string): void => {
    const path = sectionId === 'modules' ? row.path : undefined;
    if (!path) openRow(row);
    else
      run(async () => {
        await attachFolder(link, projectId, path);
        reload();
      });
  };
  const remove = (name: string): void =>
    run(async () => {
      if (!(await dialogs.confirm({ title: `Delete the graph of ${plainText(name)}?`, text: 'It only repeats part of the graph of this folder. The folder is not touched.', yes: 'Delete graph', danger: true }))) return;
      await deleteInnerGraph(link, { projectId, folder: folder.path }, name);
      reload();
    });
  return { open, remove, ignore: () => run(() => rules(folder.path)) };
}

export function CoverageTab(props: TabProps): ReactNode {
  const { projectId, folder, focused } = props;
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const key = `${projectId}\n${folder.path}`;
  const kept = useKeptRead(key);
  const loaded = useLoaded(`knowledge-coverage:${key}`, async (engine): Promise<Read> => ({ gaps: await readGaps(engine, at), inside: await readModules(engine, at) }), ['knowledge-changed']);
  const read = keptData(kept, loaded.data);
  const [paths, setPaths] = useKeptPaths(key, () => '');
  const check = useAsked(useKeptCheck(key));
  const field = useField(focused, { key: '/', label: 'check files', value: paths, change: (value) => setPaths(() => value), done: (value) => check.ask(() => checkPaths(link, at, value)) });
  const listing = focused && !field.writing;
  const cursor = useSectionCursor(sectionsOf(read, check.data, folder), `coverage\n${key}`);
  const actions = useCoverageActions(props);
  const inner = cursor.sectionId === 'inner' ? cursor.row : null;
  useKeys(listing, [
    { key: 'o', label: 'ignore rules', run: actions.ignore },
    { key: 'd', label: inner ? 'delete graph' : '', run: () => (inner ? actions.remove(inner.id) : undefined) },
  ]);
  return (
    <>
      <FieldLine title="Check files" field={field} focused={focused} placeholder="files or folders (ending in /), separated by commas" />
      {loaded.loading && !read ? <Message text="Reading the index…" /> : null}
      {check.loading ? <Message text="Checking…" /> : null}
      {loaded.error ? <Message text={plainText(loaded.error)} tone="danger" /> : null}
      {check.error ? <Message text={check.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={listing} onOpen={actions.open} />
    </>
  );
}
