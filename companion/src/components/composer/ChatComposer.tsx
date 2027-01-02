// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { useSessionAgents } from '@/agents/queries';
import { CHAT_COLUMN } from '@/components/ChatView';
import { cursorMoved, replaceDraft, useDictation } from '@/dictation/dictation';
import { useDictationReady } from '@/dictation/queries';
import { uploadHint } from '@/sessions/attachments';
import { draftReady, getDraft, idNow, lineOf, sendDraft, setDraftText, useDraft } from '@/sessions/drafts';
import type { Session, SessionState } from '@/sessions/model';
import { doubtHint, sendOrAsk, tellNotTyped } from '@/sessions/type-in';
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
import { HeldNotice, useHeldMessage } from './HeldNotice';
import { useImproveButton } from './ImproveButton';
import { SendButton, StopButton } from './SendButton';
import { putAtSlash, slashTyped, withoutSlash } from './slash';
import { StateStrip } from './StateStrip';
import { useWriting } from './useWriting';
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
 * After a Send with no answer, the next one asks before it types (sendOrAsk).
 * While the CLI shows a menu in place of its prompt, nothing is sent (HeldNotice).
 * On a phone the field covers the buttons at its left while the user writes (useWriting), and the keyboard's "/" opens the
 * commands where the cursor is.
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

  const write = useCallback((data: string) => request('terminal-input', [idNow(sessionId), data]), [sessionId]);
  const writing = useWriting(draft.text);
  const putIn = ({ text, cursor }: { text: string; cursor: number }) => {
    setDraftText(sessionId, text);
    cursorMoved(sessionId, cursor);
  };
  const commands = useCommandsPanel({
    sessionId,
    session,
    state,
    write,
    onInsert: (text, at) => {
      if (at === null) replaceDraft(sessionId, applyToDraft(draft.text, text));
      else putIn(putAtSlash(draft.text, at, text));
    },
    // A command that opens a picker shows it in the terminal.
    onRan: (entry, at) => {
      if (at !== null) putIn({ text: withoutSlash(draft.text, at), cursor: at });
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
  const { doubt } = draft;
  // Text that arrived and waits for its Enter needs Send, in a session that works too.
  const stop = state === 'busy' && empty && !doubt?.arrived;
  const canDictate = useDictationReady();
  const dictating = useDictation((s) => s.sessionId === sessionId && s.phase !== 'idle');
  // Either composer's Send holds the other's: they share the attachments and what may wait at the prompt.
  const line = useDraft(lineOf(sessionId));
  const { held, looking, unlessHidden } = useHeldMessage(sessionId, draft.text);
  const busy = looking || !!draft.sending || !!line.sending || !!doubt?.pressing;
  // A write in doubt can be run with nothing written.
  const canSend = !busy && !dictating && (draftReady(draft, canAttach) || (!!doubt && empty));

  const agents = useSessionAgents(sessionId, draft.text.includes('@'));

  const post = async () => {
    try {
      // A message that names an agent with @ also tells the CLI what it is.
      await sendDraft(sessionId, write, { attach: canAttach, sentAs: (text) => withAgentRequests(text, agents) });
    } catch (err) {
      tellNotTyped('Could not send', err);
    }
  };
  const nothingNow = () => !getDraft(sessionId).text.trim() && !(canAttach && getDraft(sessionId).attachments.length);
  const submit = () => {
    if (canSend) unlessHidden(() => sendOrAsk(sessionId, nothingNow, () => void post()));
  };
  const interrupt = () => {
    write(ESC).catch((err: unknown) => tellNotTyped('Could not stop', err));
  };

  const type = (text: string) => {
    setDraftText(sessionId, text);
    // On a phone the keyboard's "/" is the button that the field covers.
    const at = writing.isPhone ? slashTyped(draft.text, text) : null;
    if (at !== null) commands.openAt?.(at);
  };

  return (
    <View style={styles.container}>
      <View style={styles.column}>
        <StateStrip state={state} cli={cli} working={working} stopShown={stop} onStop={interrupt} onOpenTerminal={onOpenTerminal} asked={asked} />
        {canAttach ? <AttachmentStrip attachments={attachments} hint={uploadHint(attachments.items, computer)} /> : null}
        <CommandSuggestions sessionId={sessionId} session={session} text={draft.text} onPick={(text) => replaceDraft(sessionId, text)} />
        <DictationStrip sessionId={sessionId} isShown={visible} />
        {held ? <HeldNotice cli={cli} onOpenTerminal={onOpenTerminal} /> : null}
        {/* The Commands panel pinned in the page, over the row it types into. */}
        {commands.dock}
        <View style={styles.row}>
          {/* Out of sight and not gone: their sheets and the improver's run are theirs. */}
          <View style={[styles.tools, writing.isWriting && styles.covered]} accessibilityElementsHidden={writing.isWriting} importantForAccessibility={writing.isWriting ? 'no-hide-descendants' : 'auto'} testID="composer-tools">
            {canAttach ? <AttachButton attachments={attachments} /> : null}
            {commands.button}
            {improve}
          </View>
          <View style={styles.field}>
            <ComposerField
              value={draft.text}
              onChangeText={type}
              onFocus={writing.onFocus}
              onBlur={writing.onBlur}
              onSelectionChange={({ nativeEvent }) => cursorMoved(sessionId, nativeEvent.selection.end)}
              placeholder={`Message ${cli}…`}
              note={doubtHint(doubt)}
              minHeight={44}
              onSend={submit}
              accessibilityLabel={`Message ${cli}`}
              style={canDictate && styles.besideMicrophone}
            />
            {canDictate ? <DictationButton sessionId={sessionId} /> : null}
          </View>
          {stop ? <StopButton onPress={interrupt} /> : <SendButton onPress={submit} disabled={!canSend} busy={busy || (canAttach && attachments.uploading)} />}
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
  tools: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  // The row's gap goes with them.
  covered: { width: 0, marginEnd: -spacing.sm, overflow: 'hidden' },
  field: { flex: 1, flexDirection: 'row' },
  besideMicrophone: { paddingRight: DICTATION_ROOM },
});
