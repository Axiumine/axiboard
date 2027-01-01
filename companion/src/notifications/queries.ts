// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { isClientId } from '@axiboard/shared/client-id';
import { originOf } from '@axiboard/shared/session-origin';
import type { NotificationAction, NotificationBox, NotificationChange, NotificationCounts, NotificationPage, UserNotification } from '@axiboard/shared/notifications-model';

import { openAgentNotice } from '@/agents/notices';
import { hasCapability, request, useCapability, useConnection } from '@/store/connection';

import { COUNTS, PAGES, notificationsChanged } from './cache';
import { placeOf, type CenterAlert } from './center';
import { useCenterDialogs } from './dialogs';
import { ownToo, unreadPage } from './own';

// The computer's notification center (remote-notifications.ts there): read a
// page of a box at a time, and again when the computer says that something
// changed, on it or on another phone (store/connection).

/** Whether the computer in use has a notification center. */
export const useHasNotifications = (): boolean => useCapability('get-notifications');

/** How many are in each box; undefined until it is known. */
export function useNotificationCounts(): NotificationCounts | undefined {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useHasNotifications();
  return useQuery({
    queryKey: COUNTS,
    queryFn: async () => (await unreadPage()).counts,
    enabled: online && supported,
    meta: { quiet: true },
  }).data;
}

/** A box, newest first, its older ones page by page. */
export function useNotifications(box: NotificationBox) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useHasNotifications();
  return useInfiniteQuery({
    queryKey: [PAGES, box],
    queryFn: ({ pageParam }) => request('get-notifications', [box, pageParam, ...ownToo()]),
    initialPageParam: null as { lastAt: number; id: number } | null,
    getNextPageParam: ({ items, more }: NotificationPage) => {
      const last = items[items.length - 1];
      return more && last ? { lastAt: last.lastAt, id: last.id } : undefined;
    },
    enabled: online && supported,
  });
}

/** Runs a change; says why when the computer refuses it or cannot be reached. */
async function change(asked: Promise<NotificationChange>): Promise<void> {
  try {
    const answer = await asked;
    if ('error' in answer) Alert.alert('Nothing was changed', answer.error);
    else notificationsChanged(answer.counts);
  } catch (err: any) {
    Alert.alert('Nothing was changed', err?.message || String(err));
  }
}

/** One action of a notification: to another box, or deleted. */
export const actOnOne = ({ to }: NotificationAction, id: number): Promise<void> => change(to === 'deleted' ? request('delete-notifications', [[id]]) : request('move-notifications', [[id], to]));

/** One action of a whole box, for what was raised up to `upTo`: the ones in sight. A delete is asked about before. */
export const actOnAll = ({ to }: NotificationAction, box: NotificationBox, upTo: number): Promise<void> => change(to === 'deleted' ? request('delete-all-notifications', [box, upTo, ...ownToo()]) : request('move-all-notifications', [box, to, upTo, ...ownToo()]));

/** One of the system's was tapped, or one of the list: read on the computer too. */
export function readNotification(id: number): void {
  request('move-notifications', [[id], 'read']).catch(() => {});
}

/** The review of a project's agent setup; false with a computer that has it in its own window only. */
function openSetup(projectId: string): boolean {
  if (!hasCapability(useConnection.getState().status, 'get-agent-setup-changes')) return false;
  router.push({ pathname: '/agent-setup', params: { id: projectId } });
  return true;
}

/** Reads a notification and opens what it is about. */
export function openNotification(item: UserNotification): void {
  if (item.box === 'unread') readNotification(item.id);
  if (item.kind === 'sent') {
    useCenterDialogs.getState().openSent(item);
    return;
  }
  if (item.setup && openSetup(item.setup)) return;
  if (item.agent && openAgentNotice(item.agent)) return;
  const { diffs } = useConnection.getState();
  router.push(placeOf(item, (diffId) => diffId in diffs));
}

/** An alert was tapped, in the system's list or on the banner: opens the session, the change to review, what another device sent, or the questions when an app outside Axiboard or the voice asks. */
export function openAlert({ notificationId, diffId, sessionId, sent, setup, agent }: CenterAlert): void {
  if (notificationId !== undefined) readNotification(notificationId);
  if (sent) useCenterDialogs.getState().openSent(sent);
  else if (setup && openSetup(setup)) return;
  else if (agent && openAgentNotice(agent)) return;
  else if (!sessionId) router.push('/notifications');
  else if (diffId) router.push({ pathname: '/ide-diff', params: { diffId } });
  else if (isClientId(sessionId) || originOf(sessionId) === 'voice') router.push('/confirmations');
  else router.push({ pathname: '/session/[id]', params: { id: sessionId } });
}
