// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { EditorView } from './editor-view';
import { EnvView } from './env-view';
import { ListedView } from './listed-view';
import { SessionFiles } from './session-files';
import { TimelineView } from './timeline-view';
import { FilesView } from './tree-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'files.tree', title: 'Files', scope: 'project', component: FilesView, needs: 'list-project-directory' },
  { hidden: true, id: 'files.editor', title: 'Editor', scope: 'project', component: EditorView, needs: 'read-project-file' },
  { id: 'files.env', title: 'Preload', scope: 'project', component: EnvView, needs: 'project-env-files' },
  { hidden: true, id: 'files.timeline', title: 'Timeline', scope: 'project', component: TimelineView, needs: 'get-file-timeline' },
  { id: 'files.listed', title: 'Opened files', scope: 'app', component: ListedView, needs: 'get-opened-files' },
  { hidden: true, id: 'files.listed-editor', title: 'File', scope: 'app', component: EditorView, needs: 'read-listed-file' },
  { id: 'files.session', title: 'Browse files', scope: 'session', component: SessionFiles, needs: 'list-project-directory' },
  { hidden: true, id: 'files.session-file', title: 'File', scope: 'session', component: EditorView, needs: 'read-project-file' },
];
