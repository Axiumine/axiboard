// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ChangesView } from './changes-view';
import { NeedsView } from './needs-view';
import { NotificationsView } from './notifications-view';
import { QuestionsView } from './questions-view';
import { SetupView } from './setup-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'alerts.needs', title: 'Needs you', scope: 'app', component: NeedsView, needs: 'get-session-alerts' },
  { id: 'alerts.questions', title: 'Questions', scope: 'app', component: QuestionsView, needs: 'get-confirmations' },
  { id: 'alerts.changes', title: 'Changes to review', scope: 'app', component: ChangesView, needs: 'list-pending-diffs' },
  { id: 'alerts.notifications', title: 'Notifications', scope: 'app', component: NotificationsView, needs: 'get-notifications' },
  { id: 'alerts.setup', title: 'Agent setup changes', scope: 'project', component: SetupView, needs: 'get-agent-setup-changes' },
];
