// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ADR: the folder's architecture decisions, kept by codebase-memory-mcp beside the graph.
import type { ReactNode } from 'react';
import { ADR_MAX_BYTES, ADR_TEMPLATE } from '@axiboard/shared/knowledge-view';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { MarkdownText } from '../../ui/markdown-text';
import { plainText } from '../../ui/plain-text';
import { State, Message } from '../../ui/state';
import type { Link } from '../../link/link';
import { saveAdr } from './actions';
import { readAdr } from './data';
import type { FolderTarget } from './data';
import { wrap } from './section-list';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';

const NONE = "No decision record yet. It is the folder's architecture decisions in Markdown, kept by codebase-memory-mcp beside the graph; agents read it with manage_adr.";

interface Editing {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly at: FolderTarget;
}

/** Asks for the record until it is saved or left: what was written stays when a save fails. */
async function editRecord(editing: Editing, draft: string): Promise<boolean> {
  const text = await editing.dialogs.prompt({ title: 'Decision record', label: `At most ${ADR_MAX_BYTES.toLocaleString('en-US')} bytes`, initial: draft, multiline: true });
  if (text === null) return false;
  try {
    await saveAdr(editing.link, editing.at, text);
    return true;
  } catch (error) {
    editing.dialogs.notice(messageOf(error), 'error');
    return editRecord(editing, text);
  }
}

export function AdrTab({ projectId, folder, focused }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const at = { projectId, folder: folder.path };
  const adr = useLoaded(`knowledge-adr:${projectId}:${folder.path}`, (engine) => readAdr(engine, at), ['knowledge-changed']);
  const run = useRun();
  const written = adr.data?.trim() ? adr.data : null;
  const edit = (): void =>
    run(async () => {
      if (await editRecord({ link, dialogs, at }, plainText(written ?? ADR_TEMPLATE))) adr.reload();
    });
  useKeys(focused && adr.data !== undefined, [{ key: 'e', label: written ? 'edit' : 'start one', run: edit }]);
  return (
    <State of={adr}>
      {() =>
        written ? (
          <MarkdownText content={plainText(written)} focused={focused} />
        ) : (
          <>
            {wrap(NONE).map((line) => (
              <Message key={line} text={line} />
            ))}
          </>
        )
      }
    </State>
  );
}
