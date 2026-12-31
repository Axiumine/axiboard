// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The note of a session that is back from Later: what you wrote, what was last said, its files and pull requests.
import { useState } from 'react';
import { Text } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { useSessionsLater } from '@/session-extras/later';
import { Card, styles } from './parts';

export function ResumeNote({ sessionId }: { sessionId: string }) {
  // A session comes back from Later with a change of that list: the note is read again then.
  const until = useSessionsLater().bySession[sessionId]?.until;
  const read = useAgentRead('get-agent-resume-note', [sessionId]);
  useReadOnArrival(read, `${sessionId} ${until ?? ''}`);
  const [dismissed, setDismissed] = useState(false);
  // A note that comes after another was put away is shown.
  const [seen, setSeen] = useState(until);
  if (seen !== until) {
    setSeen(until);
    setDismissed(false);
  }
  const { send } = useAgentSend();
  const note = read.data;
  if (!note || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    void send('dismiss-agent-resume-note', [sessionId]).then((answer) => setDismissed(!!answer));
  };
  return (
    <Card>
      <Text style={styles.title}>Back from Later</Text>
      {note.note ? <Text style={styles.text}>Your note: {note.note}</Text> : null}
      {note.lastSentence ? (
        <Text style={styles.text} numberOfLines={3}>
          Last said: {note.lastSentence}
        </Text>
      ) : null}
      {note.files.length ? (
        <Text style={styles.text} numberOfLines={3}>
          Files: {note.files.join(', ')}
        </Text>
      ) : null}
      {note.pullRequests.map((request) => (
        <Text key={request.url} style={styles.note}>
          {request.url} · {request.state.toLowerCase()}
        </Text>
      ))}
      <FactoryButton label="Got it" onPress={dismiss} />
    </Card>
  );
}
