// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a skill brings beside its text, each closed until it is opened: its text is asked for only then. An older
// computer says of no skill that it has files, and is asked for none.

import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';

import { askAgents } from '@/agents/api';
import { Fold, TextBlock } from '@/components/agents/learn/PackageParts';
import { ErrorText, Hint } from '@/components/form';
import { useConnection } from '@/store/connection';
import type { AgentSkillFile } from '@axiboard/shared/agent-knowledge';
import { filesTitle, fileSize } from '@axiboard/shared/agents-knowledge-skills';
import { PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';

interface Source {
  skillId: string;
  /** Of the files listed: a text read for other files is never shown for these. */
  filesHash: string | undefined;
  /** The files of the change that waits, not those of the skill. */
  isProposal: boolean;
}

function FileText({ path, from: { skillId, filesHash, isProposal } }: { path: string; from: Source }) {
  const online = useConnection((s) => s.status.state === 'online');
  const read = useQuery({
    queryKey: ['agent-skill-file', skillId, path, isProposal, filesHash],
    queryFn: () => askAgents('get-agent-skill-file', [skillId, path, isProposal]),
    enabled: online,
    // Read once while it is open, and again the next time it is opened.
    gcTime: 0,
    retry: false,
  });
  if (read.data) return <TextBlock text={read.data.text} />;
  if (read.error) return <ErrorText>{read.error.message}</ErrorText>;
  return <Hint>{online ? PACKAGE_WORDS.reading : 'The computer is not connected.'}</Hint>;
}

export function SkillFiles({ files, ...from }: Source & { files: readonly AgentSkillFile[] | undefined }) {
  if (!files?.length) return null;
  return (
    <Fold title={filesTitle(files.length)}>
      <View>
        {files.map((file) => (
          <Fold key={file.path} title={`${file.path} · ${fileSize(file.size)}`} mono>
            <FileText path={file.path} from={from} />
          </Fold>
        ))}
      </View>
    </Fold>
  );
}
