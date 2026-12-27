// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may open the computer's microphone. The app's own pages are files, in
// Electron's default session, which grants them all they ask for as long as
// nobody answers in its place: this answers for the microphone and the camera
// alone. The web pages have sessions of their own, which refuse both
// (web-page.ts).
import { isAppPage } from '../ipc/app-page';

interface Contents {
  getType(): string;
}

/** What a page asks for, as Electron says it: `mediaTypes` when it opens a device, `mediaType` when it only looks. */
interface Asked {
  isMainFrame: boolean;
  requestingUrl?: string;
  mediaTypes?: readonly string[];
  mediaType?: string;
}

/** Electron's session, as far as this uses it. */
export interface PermissionSession {
  setPermissionRequestHandler(handler: (contents: Contents, permission: string, answer: (isGranted: boolean) => void, asked: Asked) => void): void;
  setPermissionCheckHandler(handler: (contents: Contents | null, permission: string, origin: string, asked: Asked) => boolean): void;
}

const isOurPage = (contents: Contents | null, { requestingUrl, isMainFrame }: Asked): boolean => contents !== null && isAppPage({ sender: contents, senderFrame: { url: requestingUrl ?? '', parent: isMainFrame ? null : 'a page' } });

/** The microphone for the app's pages, the camera for nobody, and the rest as it is without this. */
export function guardMicrophone(session: PermissionSession): void {
  session.setPermissionRequestHandler((contents, permission, answer, asked) => {
    const isSoundAlone = asked.mediaTypes?.length === 1 && asked.mediaTypes[0] === 'audio';
    answer(permission !== 'media' || (isSoundAlone && isOurPage(contents, asked)));
  });
  session.setPermissionCheckHandler((contents, permission, _origin, asked) => permission !== 'media' || (asked.mediaType === 'audio' && isOurPage(contents, asked)));
}
