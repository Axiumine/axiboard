// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { CompareView } from './compare-view';
import { FilesFront } from './editor-front';
import { EditorTabsView } from './editor-tabs-view';
import { EnvView } from './env-view';
import { ListedView } from './listed-view';
import { SessionFiles } from './session-files';
import { SideView } from './side-view';
import { TimelineView } from './timeline-view';
import { FilesView } from './tree-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'files.tree', title: 'Files', scope: 'project', component: FilesView, needs: 'list-project-directory' },
  { hidden: true, id: 'files.editor', title: 'Editor', scope: 'project', component: EditorTabsView, needs: 'read-project-file' },
  { hidden: true, id: 'files.side', title: 'Side by side', scope: 'project', component: SideView, needs: 'read-project-file' },
  { hidden: true, id: 'files.compare', title: 'Compare', scope: 'project', component: CompareView, needs: 'read-project-file' },
  { id: 'files.env', title: 'Preload', scope: 'project', component: EnvView, needs: 'project-env-files' },
  { hidden: true, id: 'files.timeline', title: 'Timeline', scope: 'project', component: TimelineView, needs: 'get-file-timeline' },
  { id: 'files.listed', title: 'Opened files', scope: 'app', component: ListedView, needs: 'get-opened-files', front: FilesFront },
  { hidden: true, id: 'files.listed-editor', title: 'File', scope: 'app', component: EditorTabsView, needs: 'read-listed-file' },
  { id: 'files.session', title: 'Browse files', scope: 'session', component: SessionFiles, needs: 'list-project-directory' },
  { hidden: true, id: 'files.session-file', title: 'File', scope: 'session', component: EditorTabsView, needs: 'read-project-file' },
];
