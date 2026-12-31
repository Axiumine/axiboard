// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where an import comes from: an exported folder or a subagent's file of the computer, a subagent's file of this device,
// or one of the subagents of a project's folders.

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useStartProjects } from '@/agents/learn/useLearnChoices';
import { pickSubagentFile } from '@/agents/learn/pickSubagentFile';
import { ErrorText, Hint, SelectRow } from '@/components/form';
import { InfoRow } from '@/components/project/Section';
import { FolderBrowser } from '@/components/worktrees/FolderBrowser';
import { DEVICE } from '@/shell/words';
import { request, useConnection } from '@/store/connection';
import { PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';
import { colors } from '@/theme';
import { QuietButton } from './LearnPage';
import type { ImportReader } from './useImport';

const inFolder = (folder: string, name: string): string => {
  const slash = folder.includes('\\') ? '\\' : '/';
  return folder.endsWith(slash) ? `${folder}${name}` : `${folder}${slash}${name}`;
};

/** The Markdown files of a folder of the computer, to read one of them (the desktop's file dialog shows no other). */
function MarkdownFiles({ folder, reader }: { folder: string; reader: ImportReader }) {
  const online = useConnection((s) => s.status.state === 'online');
  const read = useQuery({ queryKey: ['directory', folder, ''], queryFn: () => request('list-project-directory', [folder, '']), enabled: online });
  if (read.isLoading) return <ActivityIndicator color={colors.accent} />;
  if (!read.data) return read.error ? <ErrorText>{read.error.message}</ErrorText> : <Hint>The computer is not connected.</Hint>;
  if (read.data.error) return <ErrorText>{read.data.error}</ErrorText>;
  const files = (read.data.entries ?? []).filter((entry) => entry.type !== 'directory' && entry.name.toLowerCase().endsWith('.md'));
  if (!files.length) return <Hint>No Markdown file in this folder.</Hint>;
  return (
    <>
      {files.map((file) => (
        <InfoRow key={file.name} title={file.name} meta={folder} onPress={() => void reader.fromPath('file', inFolder(folder, file.name))} />
      ))}
    </>
  );
}

/** A file of the computer: its folder is picked from the list, then the file among those in it. */
function ComputerFile({ reader }: { reader: ImportReader }) {
  const [folder, setFolder] = useState<string | null>(null);
  if (!folder) return <FolderBrowser start={null} pickLabel="Show its files" onPick={setFolder} />;
  return (
    <>
      <MarkdownFiles folder={folder} reader={reader} />
      <QuietButton label="Choose another folder…" onPress={() => setFolder(null)} />
    </>
  );
}

function Subagents({ projectId, reader }: { projectId: string; reader: ImportReader }) {
  const read = useAgentRead('get-importable-subagents', [projectId]);
  if (read.loading) return <ActivityIndicator color={colors.accent} />;
  if (read.error) return <ErrorText>{read.error.message}</ErrorText>;
  if (!read.data) return <Hint>The computer is not connected.</Hint>;
  if (!read.data.length) return <Hint>{PACKAGE_WORDS.noSubagent}</Hint>;
  return (
    <>
      {read.data.map((one) => (
        <InfoRow key={one.path} title={one.name} meta={[one.description, one.source].filter(Boolean).join(' · ')} onPress={() => void reader.listed(one.path)} />
      ))}
    </>
  );
}

export function ImportSources({ reader }: { reader: ImportReader }) {
  const [shown, setShown] = useState<'folder' | 'file' | null>(null);
  const [projectId, setProjectId] = useState('');
  const projects = useStartProjects();
  const toggle = (next: 'folder' | 'file') => setShown(shown === next ? null : next);
  return (
    <>
      <QuietButton label={PACKAGE_WORDS.chooseFolder} onPress={() => toggle('folder')} />
      {shown === 'folder' ? <FolderBrowser start={null} pickLabel="Choose this folder" onPick={(folder) => void reader.fromPath('folder', folder)} /> : null}
      <QuietButton label={PACKAGE_WORDS.chooseFile} onPress={() => toggle('file')} />
      {shown === 'file' ? <ComputerFile reader={reader} /> : null}
      <QuietButton label={`Choose a subagent file on this ${DEVICE}…`} disabled={reader.busy} onPress={() => void reader.fromText(pickSubagentFile)} />
      <SelectRow title="Subagents of the project" placeholder={PACKAGE_WORDS.ofProject} choices={projects.choices} selected={projectId} onSelect={setProjectId} loading={projects.loading} />
      {projectId ? <Subagents projectId={projectId} reader={reader} /> : null}
      {reader.busy ? <ActivityIndicator color={colors.accent} /> : null}
      <ErrorText>{reader.error}</ErrorText>
    </>
  );
}
