// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files views call of the project page's routing, which imports them: given by app/wire/project-page.ts.
import { seam } from '../../state/seam';
import type * as Routing from '../project-page/routing';

export const [projectChrome, setProjectChrome] = seam<Pick<typeof Routing, 'hideProjectChrome'>>('the project page');
