// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window.api methods of the Actions views that the coverage tests give a canned answer to: a fake api made of
// mocks, every one of these names always there.
import type { Mock } from 'vitest';

type Named =
  | 'getActionsRun'
  | 'getActionsJob'
  | 'getActionsStepLog'
  | 'saveActionsLog'
  | 'saveActionsArtifact'
  | 'editActions'
  | 'openFileWindow'
  | 'getActionsWorkflows'
  | 'getActionsRuns'
  | 'getActionsDispatchForm'
  | 'getActionsWorkflowFile'
  | 'getActionsRefs'
  | 'getActionsCaches'
  | 'getActionsRunners'
  | 'getActionsDeployments';

export type ActionsApi = Record<string, Mock> & Record<Named, Mock>;
