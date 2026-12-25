// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an app outside Axiboard asked the user (manage/open-requests.ts). Its
// calls last a minute at most, and the user may take longer: check_request
// tells what became of a question.

import type { ExternalClient } from '../../common/external-apps';
import { quoted } from '../manage/confirm-text';
import { OpenRequests, type Asking, type KnownRequest, type OpenRequestsDeps } from '../manage/open-requests';
import { clientIdOf } from './client-id';

export class ClientRequests {
  private readonly requests: OpenRequests;

  constructor(deps: OpenRequestsDeps) {
    this.requests = new OpenRequests(deps, { who: 'external', goOn: 'Go on with check_request.' });
  }

  /** Asks the user, and does `act` on their yes. Returns the request's id. */
  ask({ id, name }: Pick<ExternalClient, 'id' | 'name'>, asking: Asking, act: () => Promise<unknown>): string {
    return this.requests.ask({ sessionId: clientIdOf(id), from: quoted(name), client: name }, asking, act);
  }

  /** What became of a request, after a wait for it. */
  stateOf(clientId: string, requestId: string, wait: { seconds: number; signal: AbortSignal | undefined }): Promise<KnownRequest> {
    return this.requests.stateOf(clientIdOf(clientId), requestId, wait);
  }

  /** The app was removed, or has a new token. */
  forget(clientId: string): void {
    this.requests.forget(clientIdOf(clientId));
  }
}
