// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question would send, before it is sent: the CLI and the account, the company that gets it, how much text, and
// the text itself.

import { AGENT_CLI_LABELS } from '@/agents/model';
import { Hint, Label, PrimaryButton, SelectRow } from '@/components/form';
import { useConnection } from '@/store/connection';
import { askedWithText, sentSizeText } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnPreview } from '@axiboard/shared/remote/dto-agents-learn';
import { QuietButton } from './LearnPage';
import { Fold, TextBlock } from './PackageParts';

export function LearnPreview({ preview, onCli, onBack, onSend }: { preview: AgentLearnPreview; onCli: (cli: AgentLearnPreview['cli']) => void; onBack: () => void; onSend: () => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <>
      <Label>Asked to</Label>
      <SelectRow
        title="Asked to"
        choices={preview.clis.map((cli) => ({ key: cli, label: AGENT_CLI_LABELS[cli] }))}
        selected={preview.cli}
        onSelect={(key) => {
          const picked = preview.clis.find((cli) => cli === key);
          // The one already asked: no new question for it.
          if (picked && picked !== preview.cli) onCli(picked);
        }}
      />
      <Hint>{askedWithText(preview)}</Hint>
      <Hint>{sentSizeText(preview)}</Hint>
      <Fold title="Show the text that is sent">
        <TextBlock text={preview.text} />
      </Fold>
      <PrimaryButton label="Send" disabled={!online} onPress={onSend} />
      <QuietButton label="Back" onPress={onBack} />
    </>
  );
}
