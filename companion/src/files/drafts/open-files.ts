// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';
import { create } from 'zustand';

/** A file open in an editor: `leave` asks what to do with what was typed and not saved, and says whether it can close. */
export type OpenFile = { key: string; leave(): Promise<boolean> };

const open = new Set<OpenFile>();

/** The file is open until the function it returns is called. */
export function setFileOpen(file: OpenFile): () => void {
  open.add(file);
  return () => {
    open.delete(file);
  };
}

/** Whether every file open (or the one of `key`) can be left: at once when nothing is lost, else as the user says. */
export async function leaveFiles(key?: string): Promise<boolean> {
  for (const file of [...open]) if ((key === undefined || file.key === key) && !(await file.leave())) return false;
  return true;
}

// The open files with text that is not saved, by their keys: the same one is there once for each editor of it.
const useUnsavedKeys = create<{ keys: readonly string[] }>(() => ({ keys: [] }));
export const useUnsavedFiles = (): readonly string[] => useUnsavedKeys((state) => state.keys);

/** The open file of `key` has unsaved text while `isUnsaved`. */
export function useUnsavedMark(key: string, isUnsaved: boolean): void {
  useEffect(() => {
    if (!isUnsaved) return;
    useUnsavedKeys.setState(({ keys }) => ({ keys: [...keys, key] }));
    return () => {
      useUnsavedKeys.setState(({ keys }) => {
        const at = keys.indexOf(key);
        return { keys: keys.filter((_key, i) => i !== at) };
      });
    };
  }, [key, isUnsaved]);
}
