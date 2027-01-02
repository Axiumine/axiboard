// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Go to it": from a card of the map to the place in the app where it lives.
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Alert } from 'react-native';

import { openAgentPage } from '@/agents/routes';
import { listedFileHref } from '@/files/open-listed';
import { openSessionFromTabs } from '@/projects/open-session';
import type { Session } from '@/sessions/model';
import type { MapNode } from '@axiboard/shared/session-map/types';

export type Navigation = Parameters<typeof openSessionFromTabs>[0];

/** Whether the card is a file or a document the app can show. */
export const isFile = (node: MapNode): boolean => node.kind === 'thing' && (node.thing.kind === 'file' || node.thing.kind === 'document');
export const isPage = (node: MapNode): boolean => node.kind === 'thing' && node.thing.kind === 'page';

export function copyText(text: string): void {
  Clipboard.setStringAsync(text).catch((err: Error) => Alert.alert('Could not copy', err.message));
}

export function goToSession(navigation: Navigation, session: Session): void {
  openSessionFromTabs(navigation, session, session.projectId ?? null, { inProject: true });
}

/** A question goes to its agent, a file to its viewer; a session, a page and the files left out go to the session. */
export async function goTo(navigation: Navigation, node: MapNode, sessions: ReadonlyMap<string, Session>): Promise<void> {
  if (node.kind === 'question' && node.question.agent.id) return openAgentPage(node.question.agent.id);
  if (node.kind === 'thing' && isFile(node)) return router.push(await listedFileHref(node.thing.place));
  const session = sessions.get(node.owner.id);
  if (session) goToSession(navigation, session);
}
