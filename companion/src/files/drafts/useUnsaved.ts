// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';

import { askToSave } from '@/components/ask-to-save';
import type { CodeEditorHandle } from '@/components/files/CodeEditor';
import { onDesktopEvent, useConnection } from '@/store/connection';
import type { FileDraft } from '@axiboard/shared/remote/dto-drafts';

import type { FileSource } from '../file-source';
import { DraftKeeper } from './keeper';
import { draftLink } from './link';
import { setFileOpen, useUnsavedMark } from './open-files';
import { draftKey, draftPlace, sameText } from './place';

/** A file's text as it was read, and the version a save of it is held to. */
export type DiskText = { text: string; version: string | undefined };

/** Two texts of the file, and the user says which stays: the file changed on disk, or another editor has unsaved text of it. */
export type Conflict = { kind: 'disk'; disk: DiskText } | { kind: 'draft'; draft: FileDraft };

type Options = {
  source: FileSource;
  name: string;
  /** The file as it was last read; null before, and while it is being read again. */
  read: DiskText | null;
  /** The file is not there: its unsaved text, if any, is all there is. */
  isGone?: boolean;
  editor: RefObject<CodeEditorHandle | null>;
  /** The editor shows a text not saved: it must be the one on screen, and take the keyboard. */
  onUnsaved(): void;
  /** The file was saved by someone else: it is read again. */
  readAgain(): void;
  /** Saves the file; false when it was not. */
  save(): Promise<boolean>;
};

type State = {
  /** What the editor is given, and what its text differs from. */
  disk: DiskText | null;
  conflict: Conflict | null;
  /** Why the unsaved text could not be kept anywhere. */
  problem: string | null;
  /** There is unsaved text from elsewhere, and this screen only reads the file. */
  isElsewhere: boolean;
};

const START: State = { disk: null, conflict: null, problem: null, isElsewhere: false };

/** How long the editor has to say that it has nothing unsaved any more. */
const CLEAN_WAIT_MS = 800;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The unsaved text of the file on screen: brought back when the file opens, kept as it is typed (DraftKeeper), shown as
 * it changes in the other editors, and asked about before it is left. What is typed is never replaced without a choice.
 */
export function useUnsaved(options: Options) {
  const { source, read, isGone = false } = options;
  const computer = useConnection((s) => s.desktop?.deviceId);
  const online = useConnection((s) => s.status.state === 'online');
  const now = useRef(options);
  useEffect(() => {
    now.current = options;
  });
  const [state, setState] = useState(START);
  const shown = useRef(START);
  const change = useCallback((patch: Partial<State>) => {
    shown.current = { ...shown.current, ...patch };
    setState(shown.current);
  }, []);
  const [isDirty, setDirty] = useState(false);
  const [isTyped, setTyped] = useState(false);
  const marks = useRef({ isDirty: false, isTyped: false });
  const markTyped = useCallback((value: boolean) => {
    marks.current.isTyped = value;
    setTyped(value);
  }, []);

  const [keeper] = useState(() => new DraftKeeper({ key: draftKey(source, computer), place: draftPlace(source), link: draftLink }));
  useEffect(() => {
    keeper.serve({
      getText: () => now.current.editor.current?.getText() ?? Promise.reject(new Error('The file is closed')),
      onOther: (draft) => change({ conflict: { kind: 'draft', draft } }),
      onGone: () => {
        markTyped(false);
        change({ conflict: null, isElsewhere: false });
        now.current.editor.current?.revert();
        now.current.readAgain();
      },
      onFollow: (draft) => {
        markTyped(false);
        if (marks.current.isDirty) now.current.editor.current?.setText(draft.content);
        else change({ isElsewhere: true });
      },
      onKept: (problem) => {
        if (shown.current.problem !== problem) change({ problem });
      },
    });
  }, [keeper, change, markTyped]);

  const started = useRef(false);
  const start = useCallback(
    async (disk: DiskText, isMissing: boolean) => {
      const restored = await keeper.restore(disk.text);
      if (!restored) return change({ disk: isMissing ? null : disk });
      let conflict: Conflict | null = null;
      if (restored.other) conflict = { kind: 'draft', draft: restored.other };
      else if (!isMissing && !sameText(restored.base, disk.text)) conflict = { kind: 'disk', disk };
      change({ disk, conflict });
      now.current.onUnsaved();
      now.current.editor.current?.setText(restored.content);
    },
    [keeper, change],
  );

  /** The file was read again. */
  const meet = useCallback(
    (disk: DiskText) => {
      const { disk: before, conflict } = shown.current;
      const isOnDisk = conflict?.kind === 'disk';
      if (before && sameText(before.text, disk.text)) return change({ disk: { text: before.text, version: disk.version }, ...(isOnDisk && { conflict: null }) });
      if (keeper.latest === null && !marks.current.isDirty) {
        keeper.startFrom(disk.text);
        return change({ disk });
      }
      if (keeper.latest !== null && sameText(keeper.latest, disk.text)) {
        keeper.startFrom(disk.text);
        change({ disk, conflict: null });
        return void keeper.keep();
      }
      change({ conflict: { kind: 'disk', disk } });
    },
    [keeper, change],
  );

  useEffect(() => {
    if (!read) return;
    if (started.current) return meet(read);
    started.current = true;
    void start(read, isGone);
  }, [read, isGone, start, meet]);

  useEffect(() => {
    if (online && started.current) void keeper.hear();
  }, [online, keeper]);
  useEffect(
    () =>
      onDesktopEvent((event, [id]) => {
        if (event === 'file-draft-changed') void keeper.hear(String(id));
      }),
    [keeper],
  );
  useEffect(() => {
    const heard = AppState.addEventListener('change', (next) => {
      // The system may end the app from here on.
      if (next !== 'active' && marks.current.isTyped) void keeper.keep();
    });
    return () => heard.remove();
  }, [keeper]);
  useEffect(() => () => keeper.stop(), [keeper]);

  /** What was typed goes, here and from the computer's draft. */
  const discard = useCallback(async () => {
    now.current.editor.current?.revert();
    markTyped(false);
    change({ conflict: null, isElsewhere: false });
    await keeper.drop();
    for (let waited = 0; marks.current.isDirty && waited < CLEAN_WAIT_MS; waited += 50) await pause(50);
  }, [keeper, change, markTyped]);

  /** The user chose between two texts of the file. */
  const settle = useCallback(
    async (isMine: boolean) => {
      const { conflict, disk } = shown.current;
      if (conflict?.kind === 'disk') {
        if (!isMine) {
          now.current.editor.current?.revert();
          markTyped(false);
        }
        keeper.startFrom(conflict.disk.text);
        change({ disk: conflict.disk, conflict: null });
        return isMine ? keeper.keep() : keeper.drop();
      }
      if (!conflict) return;
      const { draft } = conflict;
      const isMoved = !isMine && !!disk && !sameText(draft.base, disk.text);
      change({ conflict: isMoved ? { kind: 'disk', disk } : null });
      if (!isMine) {
        markTyped(false);
        now.current.editor.current?.setText(draft.content);
      }
      return keeper.settle(isMine ? null : draft);
    },
    [keeper, change, markTyped],
  );

  const asking = useRef<Promise<boolean> | null>(null);
  /** Whether the file can be left. What another editor typed, and this one only showed, is not this one's to ask about. */
  const leave = useCallback((): Promise<boolean> => {
    const { isDirty: dirty, isTyped: typed } = marks.current;
    if (!dirty || !typed) return Promise.resolve(true);
    asking.current ??= (async () => {
      const choice = await askToSave(now.current.name);
      if (choice === 'save') return now.current.save();
      if (choice === 'discard') await discard();
      return choice === 'discard';
    })().finally(() => {
      asking.current = null;
    });
    return asking.current;
  }, [discard]);

  const key = draftKey(source, '');
  useEffect(() => setFileOpen({ key, leave }), [key, leave]);
  useUnsavedMark(key, isDirty);

  return {
    ...state,
    /** Asked about before the file is left. */
    isHeld: isDirty && isTyped,
    leave,
    discard,
    settle,
    /** For the editor: the text to put back over the file's. */
    unsaved: useCallback(() => keeper.latest, [keeper]),
    onChange: useCallback(() => {
      if (!marks.current.isTyped) markTyped(true);
      keeper.edited();
    }, [keeper, markTyped]),
    onDirty: useCallback((dirty: boolean) => {
      marks.current.isDirty = dirty;
      setDirty(dirty);
    }, []),
    /** The unsaved text from elsewhere goes in the editor, as the reader begins to edit. */
    takeElsewhere: useCallback(() => {
      if (!shown.current.isElsewhere || keeper.latest === null) return;
      change({ isElsewhere: false });
      now.current.editor.current?.setText(keeper.latest);
    }, [keeper, change]),
    /** The reader stops editing a text from elsewhere, and did not touch it: it stays unsaved, and the file is shown. */
    putAside: useCallback(() => {
      if (keeper.latest === null) return;
      now.current.editor.current?.revert();
      change({ isElsewhere: true });
    }, [keeper, change]),
    /** `text` is in the file now; what was typed after it stays unsaved, and then this says false. */
    saved: useCallback(
      async (text: string, version: string | undefined): Promise<boolean> => {
        now.current.editor.current?.saved(text);
        markTyped(false);
        keeper.startFrom(text);
        change({ disk: { text, version }, conflict: null, isElsewhere: false });
        await keeper.keep();
        if (keeper.latest !== null) markTyped(true);
        return keeper.latest === null;
      },
      [keeper, change, markTyped],
    ),
  };
}

export type Unsaved = ReturnType<typeof useUnsaved>;
