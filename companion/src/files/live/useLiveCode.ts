// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import type { CodeEditorHandle, LiveMessage } from '@/components/files/CodeEditor';
import { onDesktopEvent, request, useCapability } from '@/store/connection';
import type { CodeFileAnswer, CodeProblem, CodeUsageCounts } from '@axiboard/shared/remote/dto-code';

import type { FileSource } from '../file-source';

type Server = { id: string; can: NonNullable<CodeFileAnswer['can']> };

const NO_PROBLEMS: CodeProblem[] = [];
const NO_USAGES: CodeUsageCounts['symbols'] = [];

/**
 * A project's file kept open at its language server on the computer while `isShown`, as the computer's own editors keep
 * theirs: what is typed goes there, and the problems, the suggestions and the signatures come back. One at a time for each
 * device and file; it ends with the connection, and starts again with it. `note` says why there is no server.
 */
export function useLiveCode({ source, editor, isShown }: { source: FileSource; editor: RefObject<CodeEditorHandle | null>; isShown: boolean }) {
  const canOpen = useCapability('open-code-file');
  const root = source.kind === 'project' ? source.root : '';
  const path = source.kind === 'project' ? source.path : '';
  const isOpen = canOpen && isShown && !!root;
  const [server, setServer] = useState<Server | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  // The edits go one after the other, and a question after the edits before it.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const openId = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let isLeft = false;
    // What is heard of a file before its id is known here.
    const early = new Map<string, CodeProblem[]>();
    const stop = onDesktopEvent((event, [id, found]) => {
      if (event !== 'code-problems') return;
      if (id === openId.current) setProblems(found as CodeProblem[]);
      else if (openId.current === null) early.set(String(id), found as CodeProblem[]);
    });
    const letGo = (id: string) => void request('close-code-file', [id]).catch(() => {});
    request('open-code-file', [root, path])
      .then(({ id, can = {}, note: why, error }) => {
        if (isLeft) return id ? letGo(id) : undefined;
        setNote(why ?? error ?? null);
        if (!id) return;
        openId.current = id;
        setServer({ id, can });
        setProblems(early.get(id) ?? NO_PROBLEMS);
      })
      .catch(() => {});
    return () => {
      isLeft = true;
      stop();
      if (openId.current) letGo(openId.current);
      openId.current = null;
      setServer(null);
      setNote(null);
      setProblems(NO_PROBLEMS);
    };
  }, [isOpen, root, path]);

  const onLive = useCallback(
    (message: LiveMessage) => {
      const id = openId.current;
      if (!id) return message.type === 'ask' ? editor.current?.answer(message.id, null) : undefined;
      line.current = line.current
        .then(async () => {
          if (message.type === 'edited') {
            const { needsText } = await request('change-code-file', [id, message.edit]);
            if (needsText) editor.current?.sendWhole();
            return;
          }
          const { kind, id: question, line: at, character, trigger } = message;
          // The next edit does not wait for the answer.
          void request(kind === 'completion' ? 'get-code-completions' : 'get-code-signature', [id, { line: at, character, trigger }])
            .catch(() => null)
            .then((answer) => editor.current?.answer(question, answer));
        })
        .catch(() => {});
    },
    [editor],
  );

  return { can: server?.can ?? null, note, problems, onLive };
}

/** How many symbols use each one a file declares, from the code graph; read again with each `version` of the file. */
export function useUsageCounts({ source, version, isOn }: { source: FileSource; version?: string; isOn: boolean }): CodeUsageCounts['symbols'] {
  const canCount = useCapability('get-code-usage-counts');
  const root = source.kind === 'project' ? source.root : '';
  const path = source.kind === 'project' ? source.path : '';
  const counts = useQuery({
    queryKey: ['code-usage-counts', root, path, version],
    queryFn: () => request('get-code-usage-counts', [root, path]),
    enabled: canCount && isOn && !!root && !!version,
  });
  return (isOn && counts.data?.symbols) || NO_USAGES;
}
