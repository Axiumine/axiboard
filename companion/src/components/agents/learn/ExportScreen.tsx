// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's Export… dialog: every file of the folder that will be saved, and what was taken out of it, before
// anything is written. The folder is chosen on the computer.

import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { askAgents, useAgentRead, useAgentRequest } from '@/agents/api';
import { ErrorText, Hint, PrimaryButton, SwitchRow } from '@/components/form';
import { FolderBrowser } from '@/components/worktrees/FolderBrowser';
import { useCapability, useConnection } from '@/store/connection';
import { exportedText, exportTitle, PACKAGE_WORDS, removedLines } from '@axiboard/shared/agents-learn-package';
import type { AgentExportPreview } from '@axiboard/shared/remote/dto-agents-package';
import { colors } from '@/theme';
import { LearnPage, QuietButton } from './LearnPage';
import { PackageFiles, PackageLines } from './PackageParts';

function Preview({ preview }: { preview: AgentExportPreview }) {
  return (
    <>
      <PackageFiles files={preview.files} />
      {preview.removed.length ? <PackageLines title={PACKAGE_WORDS.takenOut} lines={removedLines(preview.removed)} isWarning /> : <Hint>{PACKAGE_WORDS.nothingTaken}</Hint>}
      <PackageLines title={PACKAGE_WORDS.leftOut} lines={preview.leftOut} />
    </>
  );
}

/**
 * The preview, made once for each choice of the memory, as on the desktop: never read again behind the user's back, so
 * what is saved is what was looked at (the computer refuses a preview the agent has moved on from).
 */
function usePreview(id: string, includeMemory: boolean) {
  const supported = useCapability('preview-agent-export');
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['agent-export-preview', id, includeMemory],
    queryFn: () => askAgents('preview-agent-export', [id, includeMemory]),
    enabled: supported && online,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

/** Only what is shown is saved: its hash goes with it. A second pick while one is being saved does nothing. */
function useSave(id: string, includeMemory: boolean, preview: AgentExportPreview | undefined) {
  const { busy, error, run, clear } = useAgentRequest();
  const saving = useRef(false);
  // Left while it was written: there is no page of its own to close then.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const save = async (folder: string) => {
    if (!preview || saving.current) return;
    saving.current = true;
    const saved = await run('save-agent-export-to', [id, includeMemory, preview.hash, folder]);
    saving.current = false;
    if (!saved) return;
    if (here.current) router.back();
    // The path in the message: Android cuts a title after two lines.
    Alert.alert('Export', exportedText(saved.folder));
  };
  return { busy, error, save, clear };
}

export function ExportScreen({ id }: { id: string }) {
  const [includeMemory, setIncludeMemory] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const online = useConnection((s) => s.status.state === 'online');
  const agent = useAgentRead('get-agent-profile', [id]).data;
  const read = usePreview(id, includeMemory);
  const preview = read.data;
  const { busy, error, save, clear } = useSave(id, includeMemory, preview);
  return (
    <LearnPage title={agent ? exportTitle(agent.name) : 'Export the agent'} needs="save-agent-export-to">
      <SwitchRow
        label={PACKAGE_WORDS.includeMemory}
        value={includeMemory}
        disabled={busy}
        onChange={(next) => {
          // Another set of files: they are looked at before a folder is picked.
          setChoosing(false);
          setIncludeMemory(next);
        }}
      />
      <ErrorText>{read.error?.message}</ErrorText>
      {read.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {read.isLoading ? <Hint>{PACKAGE_WORDS.reading}</Hint> : null}
      {!online && !preview ? <Hint>The computer is not connected.</Hint> : null}
      {preview ? <Preview preview={preview} /> : null}
      <ErrorText>{error}</ErrorText>
      {choosing && preview ? <FolderBrowser start={null} pickLabel="Save here" onPick={(folder) => void save(folder)} /> : null}
      <PrimaryButton
        label={choosing ? 'Hide the folders' : 'Save…'}
        busy={busy}
        disabled={!preview || !online}
        onPress={() => {
          clear();
          setChoosing(!choosing);
        }}
      />
      <QuietButton label="Cancel" onPress={() => router.back()} />
    </LearnPage>
  );
}
