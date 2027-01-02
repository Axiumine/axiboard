// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { isLowWindow, useWindowHeight } from '@/layout/size';
import { uploadHint } from '@/sessions/attachments';
import { getDraft, lineOf, setDraftText, useDraft } from '@/sessions/drafts';
import type { Session, SessionState } from '@/sessions/model';
import { doubtHint, sendOrAsk, typeLine } from '@/sessions/type-in';
import { appendToLine, applyToDraft } from '@axiboard/shared/command-catalog-model';
import { useTouchKeys } from '@/shell/touch';
import { request, useCapability, useConnection } from '@/store/connection';
import { encode, holdsAny, insertedText, type Modifiers } from '@/terminal/keys';
import { TERMINAL_BUTTONS } from '@/terminal/terminal-buttons.generated';
import { colors, spacing } from '@/theme';
import { AttachButton } from './AttachButton';
import { AttachmentStrip } from './AttachmentStrip';
import { useCommandsPanel } from './CommandsButton';
import { CommandSuggestions } from './CommandSuggestions';
import { ComposerField } from './ComposerField';
import { useImproveButton } from './ImproveButton';
import { KeysButton } from './KeysButton';
import { SendButton } from './SendButton';
import { TerminalKeys } from './TerminalKeys';
import { useAttachments } from './useAttachments';

/**
 * The terminal's bottom block: the key bar, the attachments, then a field
 * whose Send types the text, pastes the attachments' paths on the computer
 * and presses Enter; what does not get to the computer stays in the field, and
 * the user is told. After a Send with no answer, the next one asks before it
 * types (sendOrAsk). While a modifier of the bar is lit, the next character
 * typed in the field goes straight to the terminal with it (Ctrl and c is
 * Ctrl+C) instead of into the field. "/" beside Attach lists the CLI's
 * commands: a pick fills the field (at the end of a shell's line); in a CLI's
 * session a command being typed shows the ones that complete it, and the
 * button after it improves the field's prompt (ImproveButton). In a low window
 * (a phone on its side) the key bar would leave the terminal no room: a button
 * shows it.
 */
export function TerminalComposer({
  sessionId,
  send,
  session,
  state = 'idle',
  placeholder = 'Type a command or reply…',
}: {
  sessionId: string;
  send: (data: string) => void;
  /** The session, for its CLI's command catalog. */
  session?: Pick<Session, 'type' | 'runtime'> | null;
  state?: SessionState;
  placeholder?: string;
}) {
  // Kept with the drafts: the composer leaves the page while the computer is away.
  const line = lineOf(sessionId);
  const { text, sending } = useDraft(line);
  // The chat's own draft: what may wait at the prompt, and a message of the chat on its way.
  const { doubt, sending: chatSending } = useDraft(sessionId);
  const setText = (next: string) => setDraftText(line, next);
  const [held, setHeld] = useState<Modifiers>({});
  // A computer's keyboard has them all.
  const touchKeys = useTouchKeys();
  const low = isLowWindow(useWindowHeight());
  const [keysOpen, setKeysOpen] = useState(false);
  const keysShown = touchKeys && (!low || keysOpen);
  const attachments = useAttachments(sessionId);
  // An older computer cannot take files from the phone.
  const canAttach = useCapability('save-session-attachment');
  const computer = useConnection((s) => s.desktop?.name);
  const paths = canAttach ? attachments.paths : [];
  // Only what is shown holds Send back.
  const uploading = canAttach && attachments.uploading;
  // A write in doubt can be run with nothing in the field.
  const busy = !!sending || !!chatSending || !!doubt?.pressing;
  const canSend = !busy && (!!text || paths.length > 0 || !!doubt) && !uploading && !(canAttach && attachments.failed);
  const commands = useCommandsPanel({
    sessionId,
    session,
    state,
    // Waited for: a command that does not run says so.
    write: (data) => request('terminal-input', [sessionId, data]),
    onInsert: (pick) => setText(session?.type === 'terminal' ? appendToLine(getDraft(line).text, pick) : applyToDraft(getDraft(line).text, pick)),
  });

  const improve = useImproveButton({ sessionId, draftId: line, session, text, getText: () => getDraft(line).text, setText });

  const empty = () => !getDraft(line).text && !(canAttach && getDraft(sessionId).attachments.length);
  const submit = () => {
    if (canSend) sendOrAsk(sessionId, empty, () => void typeLine(sessionId, canAttach));
  };

  // A modifier lit in a bar that is gone would change the next letter with no word.
  const toggleKeys = () => {
    setKeysOpen(!keysOpen);
    setHeld({});
  };

  const onChangeText = (next: string) => {
    const typed = holdsAny(held) ? insertedText(text, next) : null;
    if (typed) {
      send(encode({ kind: 'text', text: typed, mods: {} }, held, TERMINAL_BUTTONS.fn));
      setHeld({});
    } else {
      setText(next);
    }
  };

  return (
    <View style={styles.container}>
      {keysShown ? <TerminalKeys sessionId={sessionId} send={send} held={held} onHeldChange={setHeld} /> : null}
      {canAttach ? <AttachmentStrip attachments={attachments} hint={uploadHint(attachments.items, computer)} /> : null}
      <CommandSuggestions sessionId={sessionId} session={session} text={text} onPick={setText} />
      {/* The Commands panel pinned in the page, over the row it types into. */}
      {commands.dock}
      <View style={[styles.row, !keysShown && styles.rowAlone]}>
        {canAttach ? <AttachButton attachments={attachments} /> : null}
        {commands.button}
        {improve}
        {touchKeys && low ? <KeysButton shown={keysOpen} onPress={toggleKeys} /> : null}
        <ComposerField value={text} onChangeText={onChangeText} placeholder={placeholder} note={doubtHint(doubt)} minHeight={48} onSend={submit} />
        <SendButton onPress={submit} disabled={!canSend} busy={busy || uploading} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  // With no key bar over it.
  rowAlone: { paddingTop: spacing.sm },
});
