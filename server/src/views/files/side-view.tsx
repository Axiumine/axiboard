// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Open to the Side": two editors beside each other. F6 or ctrl+y changes the one with the keyboard; Escape in the
// right one closes it, in the left one leaves both, each after asking for what is not saved.
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { ShellContext, UnsavedContext, useKeys, useShell } from '../../ui/hooks';
import { Split } from '../../ui/split';
import { Message } from '../../ui/state';
import { createUnsaved, leaving, unsavedOf } from '../../ui/unsaved';
import { EditorView } from './editor-view';

/** The right side is a place of its own: closing it closes that side, and it answers for what it holds unsaved. */
function Side({ close, children }: Readonly<{ close: () => void; children: ReactNode }>): ReactNode {
  const shell = useShell();
  const parent = useContext(UnsavedContext);
  const [mine] = useState(createUnsaved);
  useEffect(() => {
    const read = (): string | null => unsavedOf(mine).join(', ') || null;
    parent.holders.add(read);
    return () => {
      parent.holders.delete(read);
    };
  }, [parent, mine]);
  const own = { ...shell, navigation: { ...shell.navigation, close: () => leaving(mine, shell.dialogs, close) } };
  return (
    <UnsavedContext.Provider value={mine}>
      <ShellContext.Provider value={own}>{children}</ShellContext.Provider>
    </UnsavedContext.Provider>
  );
}

type Asked = Readonly<Record<string, string>>;

function leftOf(target: ViewTarget, { leftFile, leftPanel, leftRoot, leftPath }: Asked): ViewTarget {
  if (leftFile) return { focusOn: { filePath: leftFile, ...(leftPanel ? { panel: '1' } : {}) } };
  return { ...target, folder: String(leftRoot), focusOn: { path: String(leftPath) } };
}

function Beside({ target, asked, focused }: Readonly<{ target: ViewTarget; asked: Asked; focused: boolean }>): ReactNode {
  const left = useMemo(() => leftOf(target, asked), [target, asked]);
  const right = useMemo((): ViewTarget => ({ ...target, focusOn: { path: String(asked['path']) } }), [target, asked]);
  // The right one is what was just asked for.
  const [side, setSide] = useState<'left' | 'right'>('right');
  const [closed, setClosed] = useState(false);
  const other = (): void => setSide((was) => (was === 'left' ? 'right' : 'left'));
  const close = (): void => {
    setClosed(true);
    setSide('left');
  };
  useKeys(
    focused && !closed,
    ['f6', 'ctrl+y'].map((key) => ({ key, label: 'other side', run: other })),
  );
  return (
    <Split
      alone={closed}
      left={<EditorView target={left} focused={focused && side === 'left'} />}
      right={
        <Side close={close}>
          <EditorView target={right} focused={focused && side === 'right'} />
        </Side>
      }
      side={side}
      ratio={0.5}
      onSide={setSide}
    />
  );
}

export function SideView({ target, focused }: ViewProps): ReactNode {
  const asked = target.focusOn;
  return asked?.['path'] ? <Beside target={target} asked={asked} focused={focused} /> : <Message text="Choose a file in Files." />;
}
