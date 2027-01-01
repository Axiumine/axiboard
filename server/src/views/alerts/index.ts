// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ChangesView } from './changes-view';
import { NeedsBlock } from './needs-block';
import { NeedsView } from './needs-view';
import { NotificationsView } from './notifications-view';
import { OverPage } from './over-page';
import { QuestionsView } from './questions-view';
import { SendView } from './send-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'alerts.needs', title: 'Needs you', scope: 'app', component: NeedsView, needs: 'read-overview-source', front: NeedsBlock },
  { id: 'alerts.questions', title: 'Questions', scope: 'app', component: QuestionsView, needs: 'get-confirmations', front: OverPage },
  { id: 'alerts.changes', title: 'Changes to review', scope: 'app', component: ChangesView, needs: 'list-pending-diffs' },
  { id: 'alerts.notifications', title: 'Notifications', scope: 'app', component: NotificationsView, needs: 'get-notifications' },
  { id: 'alerts.send', title: 'Send to devices', scope: 'app', component: SendView, needs: 'get-send-targets' },
];
