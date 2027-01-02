// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What only some may do to a whole issue: lock its conversation, pin it, delete it. One button that opens the choices;
// deleting is asked first, in the desktop's words.
import { useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { deleteIssueText } from '@axiboard/shared/issues-model';
import type { IssueButton } from './IssuePageView';

/** A choice of the menu: a change to send, or more choices in its place. */
export type AdminChoice = { label: string } & ({ doing: string; params: Record<string, unknown> } | { title: string; choices: readonly AdminChoice[] });

type Props = {
  service: 'GitHub' | 'GitLab';
  number: number;
  choices: readonly AdminChoice[];
  onChange: (doing: string, params: Record<string, unknown>) => void;
  /** Without it the account may not delete the issue. */
  onDelete?: () => void;
};

export function useIssueAdmin({ service, number, choices, onChange, onDelete }: Props): { buttons: IssueButton[]; sheet: ReactNode } {
  // Closed, the whole menu, or what one of its lines opened.
  const [at, setAt] = useState<null | 'menu' | { label: string }>(null);
  const inner = at && at !== 'menu' ? choices.find((choice) => choice.label === at.label) : undefined;
  const open = inner && 'choices' in inner ? inner : null;
  const optionOf = (choice: AdminChoice): SheetOption => ('params' in choice ? { label: choice.label, onPress: () => onChange(choice.doing, choice.params) } : { label: choice.label, stay: true, onPress: () => setAt({ label: choice.label }) });
  const remove: SheetOption[] = onDelete
    ? [
        {
          label: 'Delete issue',
          destructive: true,
          onPress: () =>
            Alert.alert('Delete issue', deleteIssueText(number, service), [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: onDelete },
            ]),
        },
      ]
    : [];
  return {
    buttons: choices.length || onDelete ? [{ label: 'More…', onPress: () => setAt('menu') }] : [],
    sheet: <Sheet visible={at !== null} title={open?.title ?? `#${number}`} options={open ? open.choices.map(optionOf) : [...choices.map(optionOf), ...remove]} onClose={() => setAt(null)} />,
  };
}
