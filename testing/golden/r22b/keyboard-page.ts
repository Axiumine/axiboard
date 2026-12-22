// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app page (r22a) as the keyboard scenarios drive it (./types), and the helpers they use of it.
import { loadAppPage, manyFolders, project, session } from '../r22a/app-page';
import type { AppPage as LoadedPage } from '../r22a/app-page-types';
import type { AppPage } from './types';

/** The app's globals are on the page's window once it has booted: what ./types declares of them holds then. */
function isKeyboardPage(page: LoadedPage): page is LoadedPage & AppPage {
  return typeof page.w.openSession === 'function';
}

export async function loadKeyboardPage(...args: Parameters<typeof loadAppPage>): Promise<AppPage> {
  const page = await loadAppPage(...args);
  if (!isKeyboardPage(page)) throw new Error('r22b: the app page has not booted');
  return page;
}

export { manyFolders, project, session };
