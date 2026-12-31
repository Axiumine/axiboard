// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { useSessionAgents } from '@/agents/queries';
import { CHAT_COLUMN } from '@/components/ChatView';
import { cursorMoved, replaceDraft, useDictation } from '@/dictation/dictation';
import { useDictationReady } from '@/dictation/queries';
import { uploadHint } from '@/sessions/attachments';
import { draftReady, getDraft, sendDraft, setDraftText, useDraft } from '@/sessions/drafts';
import type { Session, SessionState } from '@/sessions/model';
import { withAgentRequests } from '@axiboard/shared/agent-mentions';
import { applyToDraft } from '@axiboard/shared/command-catalog-model';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { AttachButton } from './AttachButton';
import { AttachmentStrip } from './AttachmentStrip';
import { useCommandsPanel } from './CommandsButton';
import { CommandSuggestions } from './CommandSuggestions';
import { ComposerField } from './ComposerField';
import { DICTATION_ROOM, DictationButton } from './DictationButton';
import { DictationStrip } from './DictationStrip';
import { useImproveButton } from './ImproveButton';
import { SendButton, StopButton } from './SendButton';
import { StateStrip } from './StateStrip';
import { useAskedCard } from '@/components/session/PermissionAnswer';
import { useAttachments } from './useAttachments';

const ESC = '\x1b';

/**
 * The chat's bottom block: what the session is doing, the attachments, then
 * Attach, a field that grows to five lines, and Send. Send types the text,
 * pastes the attachments' paths on the computer and presses Enter; while
 * the session works and nothing is written it is Stop (Esc). The draft
 * stays with the session until it is sent. No terminal keys here; "/" beside
 * Attach lists the CLI's commands, a pick going in front of the draft, and a
 * command being typed shows the ones that complete it; the button after it
 * improves the draft (ImproveButton), Undo taking it back. The microphone in
 * the field writes what is said into it (DictationButton); Send waits for it.
 */
export function ChatComposer({
  sessionId,
  session,
  cli,
  state,
  working,
  onOpenTerminal,
  visible = true,
}: {
  sessionId: string;
  /** The session, for its CLI's command catalog. */
  session?: Pick<Session, 'type' | 'runtime'> | null;
  /** The CLI's name: "Claude", "Codex" or "OpenCode". */
  cli: string;
  state: SessionState;
  working?: string;
  onOpenTerminal: () => void;
  /** Whether it is on screen: another tab or screen may be over it. */
  visible?: boolean;
}) {
  const asked = useAskedCard(sessionId);
  const draft = useDraft(sessionId);
  const attachments = useAttachments(sessionId);
  // An older computer cannot take files from the phone: no Attach, and what is attached is left out.
  const canAttach = useCapability('save-session-attachment');
  const computer = useConnection((s) => s.desktop?.name);
  const [sending, setSending] = useState(false);

  const write = useCallback((data: string) => request('terminal-input', [sessionId, data]), [sessionId]);
  const commands = useCommandsPanel({
    sessionId,
    session,
    state,
    write,
    onInsert: (text) => replaceDraft(sessionId, applyToDraft(draft.text, text)),
    // A command that opens a picker shows it in the terminal.
    onRan: (entry) => {
      if (entry.flags?.includes('opensMenu')) onOpenTerminal();
    },
  });
  const improve = useImproveButton({
    sessionId,
    session,
    text: draft.text,
    getText: () => getDraft(sessionId).text,
    setText: (text) => replaceDraft(sessionId, text),
  });
  const shown = canAttach ? attachments.items : [];
  const empty = !draft.text.trim() && shown.length === 0;
  const stop = state === 'busy' && empty;
  const canDictate = useDictationReady();
  const dictating = useDictation((s) => s.sessionId === sessionId && s.phase !== 'idle');
  const canSend = !sending && !dictating && draftReady(draft, canAttach);

  const agents = useSessionAgents(sessionId, draft.text.includes('@'));

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      // A message that names an agent with @ also tells the CLI what it is.
      const slugs = agents.map(({ slug }) => slug);
      await sendDraft(sessionId, write, { attach: canAttach, sentAs: (text) => withAgentRequests(text, slugs) });
    } catch (err: any) {
      Alert.alert('Could not send', err?.message || String(err));
    } finally {
      setSending(false);
    }
  };
  const interrupt = () => {
    write(ESC).catch((err: any) => Alert.alert('Could not stop', err?.message || String(err)));
  };

  return (
    <View style={styles.container}>
      <View style={styles.column}>
        <StateStrip state={state} cli={cli} working={working} stopShown={stop} onStop={interrupt} onOpenTerminal={onOpenTerminal} asked={asked} />
        {canAttach ? <AttachmentStrip attachments={attachments} hint={uploadHint(attachments.items, computer)} /> : null}
        <CommandSuggestions sessionId={sessionId} session={session} text={draft.text} onPick={(text) => replaceDraft(sessionId, text)} />
        <DictationStrip sessionId={sessionId} isShown={visible} />
        {/* The Commands panel pinned in the page, over the row it types into. */}
        {commands.dock}
        <View style={styles.row}>
          {canAttach ? <AttachButton attachments={attachments} /> : null}
          {commands.button}
          {improve}
          <View style={styles.field}>
            <ComposerField
              value={draft.text}
              onChangeText={(text) => setDraftText(sessionId, text)}
              onSelectionChange={({ nativeEvent }) => cursorMoved(sessionId, nativeEvent.selection.end)}
              placeholder={`Message ${cli}…`}
              minHeight={44}
              onSend={submit}
              accessibilityLabel={`Message ${cli}`}
              style={canDictate && styles.besideMicrophone}
            />
            {canDictate ? <DictationButton sessionId={sessionId} /> : null}
          </View>
          {stop ? <StopButton onPress={interrupt} /> : <SendButton onPress={submit} disabled={!canSend} busy={sending || (canAttach && attachments.uploading)} />}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  // On a wide window, as wide as the conversation's column.
  column: { width: '100%', maxWidth: CHAT_COLUMN, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, padding: spacing.sm },
  field: { flex: 1, flexDirection: 'row' },
  besideMicrophone: { paddingRight: DICTATION_ROOM },
});
