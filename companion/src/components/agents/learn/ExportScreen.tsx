// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's Export… dialog: a copy to share or all of the agent, every file of the folder that will be saved, and
// what was taken out of it, before anything is written. The folder is chosen on the computer.

import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { askAgents, useAgentRead, useAgentRequest } from '@/agents/api';
import { ErrorText, Hint, PrimaryButton, SwitchRow } from '@/components/form';
import { FolderBrowser } from '@/components/worktrees/FolderBrowser';
import { useCapability, useConnection } from '@/store/connection';
import { exportedText, exportTitle, PACKAGE_WORDS, removedLines } from '@axiboard/shared/agents-learn-package';
import type { AgentExportPreview, AgentExportScope } from '@axiboard/shared/remote/dto-agents-package';
import { colors } from '@/theme';
import { LearnPage, QuietButton } from './LearnPage';
import { PackageFiles, PackageLines, RadioRow } from './PackageParts';

/** All of an agent is much more to send than a copy to share. */
const TIMEOUT = { timeoutMs: 120_000 };

function Preview({ preview, isWhole }: { preview: AgentExportPreview; isWhole: boolean }) {
  return (
    <>
      <PackageFiles files={preview.files} />
      {preview.removed.length ? <PackageLines title={PACKAGE_WORDS.takenOut} lines={removedLines(preview.removed)} isWarning /> : <Hint>{isWhole ? PACKAGE_WORDS.nothingSecret : PACKAGE_WORDS.nothingTaken}</Hint>}
      <PackageLines title={PACKAGE_WORDS.leftOut} lines={preview.leftOut} />
    </>
  );
}

/**
 * The preview, made once for each choice of what goes in the folder, as on the desktop: never read again behind the user's back, so
 * what is saved is what was looked at (the computer refuses a preview the agent has moved on from).
 */
function usePreview(id: string, scope: AgentExportScope) {
  const supported = useCapability('preview-agent-export');
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['agent-export-preview', id, scope],
    queryFn: () => askAgents('preview-agent-export', [id, scope], TIMEOUT),
    enabled: supported && online,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

/** Only what is shown is saved: its hash goes with it. A second pick while one is being saved does nothing. */
function useSave(id: string, scope: AgentExportScope, preview: AgentExportPreview | undefined) {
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
    const saved = await run('save-agent-export-to', [id, scope, preview.hash, folder]);
    saving.current = false;
    if (!saved) return;
    if (here.current) router.back();
    // The path in the message: Android cuts a title after two lines.
    Alert.alert('Export', exportedText(saved.folder));
  };
  return { busy, error, save, clear };
}

/** A copy to share or all of the agent. The memory is a choice of the copy alone: all of it has every entry. */
function Scope({ isWhole, includeMemory, disabled, onPick }: { isWhole: boolean; includeMemory: boolean; disabled: boolean; onPick: (isWhole: boolean, includeMemory: boolean) => void }) {
  // A computer without the catalog is older than the whole export, and refuses it.
  const canWhole = useCapability('get-agent-catalog');
  return (
    <>
      {canWhole || isWhole ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={PACKAGE_WORDS.scope}>
          <RadioRow title={PACKAGE_WORDS.share} note={PACKAGE_WORDS.shareNote} selected={!isWhole} disabled={disabled} onPress={() => onPick(false, includeMemory)} />
          <RadioRow title={PACKAGE_WORDS.whole} note={PACKAGE_WORDS.wholeNote} selected={isWhole} disabled={disabled} onPress={() => onPick(true, includeMemory)} />
        </View>
      ) : null}
      {isWhole ? null : <SwitchRow label={PACKAGE_WORDS.includeMemory} value={includeMemory} disabled={disabled} onChange={(next) => onPick(false, next)} />}
    </>
  );
}

export function ExportScreen({ id }: { id: string }) {
  const [{ isWhole, includeMemory }, setChoice] = useState({ isWhole: false, includeMemory: false });
  const scope = isWhole ? 'all' : includeMemory;
  const [choosing, setChoosing] = useState(false);
  const online = useConnection((s) => s.status.state === 'online');
  const agent = useAgentRead('get-agent-profile', [id]).data;
  const read = usePreview(id, scope);
  const preview = read.data;
  const { busy, error, save, clear } = useSave(id, scope, preview);
  return (
    <LearnPage title={agent ? exportTitle(agent.name) : 'Export the agent'} needs="save-agent-export-to">
      <Scope
        isWhole={isWhole}
        includeMemory={includeMemory}
        disabled={busy}
        onPick={(nextWhole, nextMemory) => {
          // Another set of files: they are looked at before a folder is picked.
          if (nextWhole !== isWhole || nextMemory !== includeMemory) setChoosing(false);
          setChoice({ isWhole: nextWhole, includeMemory: nextMemory });
        }}
      />
      <ErrorText>{read.error?.message}</ErrorText>
      {read.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {read.isLoading ? <Hint>{PACKAGE_WORDS.reading}</Hint> : null}
      {!online && !preview ? <Hint>The computer is not connected.</Hint> : null}
      {preview ? <Preview preview={preview} isWhole={isWhole} /> : null}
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
