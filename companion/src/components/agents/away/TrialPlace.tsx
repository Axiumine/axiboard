// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project and the repository a case or a calibration runs in.

import { useEffect } from 'react';

import { useAgentRead } from '@/agents/api';
import { useWorkProjects } from '@/agents/away/places';
import { ErrorText, Label, SelectRow } from '@/components/form';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';

type Props = { projectId: string; folder: string; onPick: (place: { projectId?: string; folder: string }) => void };

export function TrialPlace({ projectId, folder, onPick }: Props) {
  const { projects } = useWorkProjects();
  const read = useAgentRead('get-agent-trial-folders', projectId ? [projectId] : null);
  const folders = read.data ?? [];
  const [first] = folders;
  // The first folder is picked when none of the project's is.
  const missing = first && !folders.includes(folder) ? first : null;
  useEffect(() => {
    if (missing) onPick({ folder: missing });
  }, [missing, onPick]);
  return (
    <>
      <Label>{TRIAL_WORDS.project}</Label>
      <SelectRow title={TRIAL_WORDS.project} placeholder={TRIAL_WORDS.pickProject} choices={projects.map((one) => ({ key: one.id, label: one.name }))} selected={projectId} onSelect={(next) => next !== projectId && onPick({ projectId: next, folder: '' })} />
      <Label>{TRIAL_WORDS.repository}</Label>
      <SelectRow title={TRIAL_WORDS.repository} choices={folders.map((one) => ({ key: one, label: one }))} selected={folder} loading={read.loading} onSelect={(next) => onPick({ folder: next })} />
      <ErrorText>{read.error?.message}</ErrorText>
    </>
  );
}
