// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's last list: the sessions set aside until later, out of
// their folders, each naming its own. A search finds them in their folders.
import { isSetAside } from '../../../state/session-later';
import { flatSessionsFolder, sessionFolderLabel } from '../session-list';
import type { SidebarFolder } from '../types';
import { env } from './env';
import { collectKeys, processProjectSessions, sessionsList } from './model';
import type { SessionsListData, SessionsModel } from './model';

/** The key of the list, and of its place in the saved order. */
const LATER_KEY = 'later';
export const LATER_HEADER = 'ph-later';

/** What the tab shows: its folders or its flat list, then the sessions set aside, when there are some. */
export type ShownModel = SessionsModel & { later?: SessionsListData };

interface Split {
  folders: SidebarFolder[];
  /** The folders again, with those set aside only; empty when there are none. */
  aside: SidebarFolder[];
}

const holding = (folders: SidebarFolder[], wanted: (session: SidebarFolder['sessions'][number]) => boolean): SidebarFolder[] => folders.map((folder) => ({ ...folder, sessions: folder.sessions.filter(wanted) }));

function splitFolders(folders: SidebarFolder[]): Split {
  const isSplit = env.searchMatchIds === null && folders.some((folder) => folder.sessions.some(isSetAside));
  if (!isSplit) return { folders, aside: [] };
  // A folder left with none keeps its heading: a session is started from there, and its worktrees hang from it.
  return { folders: holding(folders, (session) => !isSetAside(session)), aside: holding(folders, isSetAside) };
}

/** The model `make` gives of the folders, without the sessions set aside, and the list of those. */
export function withLater(all: SidebarFolder[], resort: boolean | undefined, make: (folders: SidebarFolder[], resort: boolean | undefined) => SessionsModel): ShownModel {
  const { folders, aside } = splitFolders(all);
  const model = make(folders, resort);
  if (!aside.length) return model;
  const result = processProjectSessions({ ...flatSessionsFolder(aside, sessionFolderLabel), projectPath: LATER_KEY }, resort);
  // The filters leave them all out.
  if (!result) return model;
  const later = sessionsList(LATER_KEY, 'flat', result.visible, result.older);
  const { ids, keys } = collectKeys({ folders: null, flat: later });
  return {
    ...model,
    later,
    sortedOrder: [...model.sortedOrder, result.sortOrderEntry],
    shown: [...model.shown, ...result.filtered],
    ids: new Set([...model.ids, ...ids]),
    keys: new Set([...model.keys, ...keys, LATER_HEADER]),
  };
}
