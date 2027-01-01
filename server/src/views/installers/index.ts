// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { CheckView } from './check-view';
import { InstallersView } from './list-view';
import { LogPage } from './log-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'installers.list', title: 'Installers', scope: 'app', component: InstallersView, needs: 'get-installers' },
  { id: 'installers.check', title: 'Installation', scope: 'app', component: CheckView, needs: 'check-installation-part' },
  { hidden: true, id: 'installers.log', title: 'Log', scope: 'app', component: LogPage },
];
