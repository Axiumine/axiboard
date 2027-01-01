// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The codebase-memory-mcp the computer runs, and its own settings (the phone's Settings, Node Knowledge).
import type { ReactNode } from 'react';
import type { KnowledgeBinary, KnowledgeConfig } from '@axiboard/shared/remote/dto-review';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import { CONFIG_NOTE, configRows, lensRows, programActions, programLines, readBinary, readConfig } from './program';
import type { ConfigRow } from './program';
import { editSetting, PROGRAM_JOBS } from './program-actions';
import { textRows } from './rows';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { useRun } from './use-actions';

function sectionsOf(bin: KnowledgeBinary, settings: ConfigRow[], lens: ConfigRow[]): Section[] {
  const sections: Section[] = [
    { id: 'program', title: 'codebase-memory-mcp', rows: textRows(programLines(bin), 'line') },
    { id: 'actions', title: 'Actions', rows: programActions(bin) },
  ];
  if (settings.length) sections.push({ id: 'config', title: 'Settings', note: CONFIG_NOTE, rows: settings });
  if (lens.length) sections.push({ id: 'lens', title: 'Lens', rows: lens });
  return sections;
}

function Page({ bin, config, focused, reload }: Readonly<{ bin: KnowledgeBinary; config: KnowledgeConfig | null; focused: boolean; reload: () => void }>): ReactNode {
  const page = useShell();
  const run = useRun();
  const settings = config ? configRows(config) : [];
  const lens = config ? lensRows(config) : [];
  const cursor = useSectionCursor(sectionsOf(bin, settings, lens));
  const then = (job: () => Promise<void>): void =>
    run(async () => {
      await job();
      reload();
    });
  const open = (row: Row, sectionId: string): void => {
    const action = programActions(bin).find((one) => one.id === row.id);
    if (sectionId === 'actions' && action) then(() => PROGRAM_JOBS[action.id](page));
    const setting = [...settings, ...lens].find((one) => one.id === row.id);
    if ((sectionId === 'config' || sectionId === 'lens') && config && setting) then(() => editSetting(page, config, setting));
  };
  return <SectionList cursor={cursor} focused={focused} onOpen={open} />;
}

export function ProgramView({ focused }: ViewProps): ReactNode {
  const bin = useLoaded('knowledge-binary', readBinary, ['knowledge-changed']);
  const usable = !!bin.data?.found?.ok;
  const config = useLoaded(`knowledge-config:${usable}`, (link) => (usable ? readConfig(link) : Promise.resolve(null)), ['knowledge-changed']);
  const reload = (): void => {
    bin.reload();
    config.reload();
  };
  return (
    <>
      {config.error ? <Message text={plainText(config.error)} tone="danger" /> : null}
      <State of={bin}>{(data) => <Page bin={data} config={config.data ?? null} focused={focused} reload={reload} />}</State>
    </>
  );
}
