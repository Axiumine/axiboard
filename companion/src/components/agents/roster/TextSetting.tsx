// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text of an agent's settings, saved when the field is left or Return is pressed, when another choice of the tab is
// made, and when the screen is left. A refusal is told under it, or in an alert once the field is gone, and what was
// typed stays.

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Alert, type TextInputProps } from 'react-native';

import { askAgents, readAgentsAgain } from '@/agents/api';
import { ErrorText, Field } from '@/components/form';
import type { AgentDraft } from '@axiboard/shared/agent-profile';

/** The texts of the tab that may hold something not sent: a choice sends them first, as a click leaves a field. */
export const PendingTexts = createContext<Set<() => void>>(new Set());

type Props = TextInputProps & { profileId: string; value: string; label: string; draftOf: (text: string) => AgentDraft };

/** Saves one text; a refusal is kept for the field, or told in an alert when the field is gone. */
function useTextSave(label: string) {
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async (profileId: string, draft: AgentDraft): Promise<boolean> => {
    setError(null);
    try {
      await askAgents('update-agent-profile', [profileId, draft], { timeoutMs: 120_000 });
      return true;
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (mounted.current) setError(why);
      else Alert.alert(`${label} was not saved`, why);
      return false;
    } finally {
      readAgentsAgain();
    }
  };
  return { error, run, clear: () => setError(null) };
}

function useSavedText({ profileId, value, label, draftOf }: Pick<Props, 'profileId' | 'value' | 'label' | 'draftOf'>) {
  const [typed, setTyped] = useState<string | null>(null);
  const { error, run, clear } = useTextSave(label);
  const texts = useContext(PendingTexts);
  /** What was typed and not saved yet, what is on its way, and what the computer refused last. */
  const pending = useRef<string | null>(null);
  const sent = useRef<string | null>(null);
  const refused = useRef<string | null>(null);
  const flush = useRef(() => {});
  useEffect(() => {
    flush.current = () => {
      const text = pending.current;
      if (text === null || text === sent.current) return;
      if (text === value) {
        pending.current = null;
        setTyped(null);
        return;
      }
      sent.current = text;
      void run(profileId, draftOf(text)).then((saved) => {
        sent.current = null;
        if (!saved) refused.current = text;
        if (!saved || pending.current !== text) return;
        pending.current = null;
        setTyped(null);
      });
    };
  });
  useEffect(() => {
    // A refused text is not sent again by leaving: after another CLI was picked it would be that CLI's.
    const send = () => {
      if (pending.current !== refused.current) flush.current();
    };
    texts.add(send);
    return () => {
      texts.delete(send);
      send();
    };
  }, [texts]);
  const change = (text: string) => {
    pending.current = text;
    refused.current = null;
    setTyped(text);
    clear();
  };
  return { text: typed ?? value, change, save: () => flush.current(), error };
}

export function TextSetting({ profileId, value, label, draftOf, ...input }: Props) {
  const { text, change, save, error } = useSavedText({ profileId, value, label, draftOf });
  return (
    <>
      <Field {...input} value={text} onChangeText={change} onBlur={save} onSubmitEditing={save} returnKeyType="done" accessibilityLabel={label} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
