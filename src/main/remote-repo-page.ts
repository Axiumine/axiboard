// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The web page of a folder's repository, for the button beside a folder on a paired device. Only for the folders of a
// project, whatever folder the device names. The address is made of a remote's host and path alone (repo-web-url.ts): a
// user name, a password or a token in it never leaves the computer.

import { allow } from './remote-api';
import { isPath } from './remote-checks';
import { folderWebUrl } from './repo-web-url';

allow('get-folder-repo-url', [isPath], { local: true });

/** The local method for createRemoteApi; `pageOf` works out the page. */
export function createRepoPage({ roots, pageOf = folderWebUrl }: { roots: () => string[]; pageOf?: typeof folderWebUrl }) {
  return {
    'get-folder-repo-url': (_client: unknown, folder: string) => (roots().includes(folder) ? pageOf(folder) : { error: 'Not a folder of a project' }),
  };
}
