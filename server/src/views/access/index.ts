// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { AppsView } from './apps-view';
import { PhoneView } from './phone-view';
import { TunnelsView } from './tunnels-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'access.phone', title: 'Phone access', scope: 'app', component: PhoneView },
  { id: 'access.tunnels', title: 'From the Internet', scope: 'app', component: TunnelsView },
  { id: 'access.apps', title: 'Apps outside Axiboard', scope: 'app', component: AppsView },
];
