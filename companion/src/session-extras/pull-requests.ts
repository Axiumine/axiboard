// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of the sessions, as the computer knows them, and opening one on the app's own page.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Alert, Linking } from 'react-native';

import { queryClient } from '@/remote/query';
import type { Session } from '@/sessions/model';
import { projectOf } from '@/sessions/view';
import { hasCapability, request, useCapability, useConnection } from '@/store/connection';
import type { SessionPullRequest } from '@axiboard/shared/session-next-step';
import { runAction } from './run';

const KEY = ['session-pull-requests'];

export function useSessionPullRequests() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-session-pull-requests');
  const { data } = useQuery({ queryKey: KEY, queryFn: () => request('get-session-pull-requests'), enabled: online && supported });
  return { supported, bySession: data?.bySession ?? {} };
}

export async function changeLink(method: 'link-pull-request' | 'unlink-pull-request', sessionId: string, address: string) {
  await runAction(request(method, [sessionId, address]));
  void queryClient.invalidateQueries({ queryKey: KEY });
}

/** The folder of the session's project whose repository is the pull request's; null when none says it is. */
async function placeOf(session: Session, repo: string): Promise<{ projectId: string; folder: string; remote: string } | null> {
  const tree: any = await queryClient.fetchQuery({ queryKey: ['project-tree'], queryFn: () => request('get-project-tree', [false]) });
  const projectId = projectOf(session, tree?.projects ?? [])?.id;
  if (!projectId) return null;
  const info: any = await request('get-project-git-info', [projectId]);
  for (const { path } of info?.repositories ?? []) {
    const listing: any = await request('get-pull-requests', [projectId, path, {}]).catch(() => null);
    if (listing?.repo?.nameWithOwner?.toLowerCase() === repo.toLowerCase()) return { projectId, folder: path, remote: listing.remote ?? '' };
  }
  return null;
}

/** On the pull request's own page; its address in the browser when the session's project has no folder for it. */
export async function openSessionPullRequest(session: Session, pr: SessionPullRequest) {
  const { number, repo, title, url } = pr;
  try {
    const hasPage = hasCapability(useConnection.getState().status, 'get-pull-request-conversation');
    const place = hasPage ? await placeOf(session, repo).catch(() => null) : null;
    if (place) router.push({ pathname: '/pulls/[number]', params: { number: String(number), title, ...place } });
    else await Linking.openURL(url);
  } catch (err: any) {
    Alert.alert('Could not open it', err?.message || String(err));
  }
}
