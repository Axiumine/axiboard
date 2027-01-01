// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squad being written as rows of its editor, and what a change of one of them makes of it.
import { SQUAD_MEMBERS_MAX, type SquadMemberRow } from '@axiboard/shared/agent-squads';
import { memberId, movedMember, SQUADS_WORDS, type SquadDraft } from '@axiboard/shared/agents-squads-text';
import { plainText, type ListRow } from '../../ui/kit';

export type EditorRow =
  | { readonly kind: 'field'; readonly key: 'name' | 'purpose' | 'how'; readonly row: ListRow; readonly help: string }
  | { readonly kind: 'member'; readonly key: string; readonly at: number; readonly member: SquadMemberRow; readonly row: ListRow; readonly help: string }
  | { readonly kind: 'add' | 'note'; readonly key: string; readonly row: ListRow; readonly help: string };

const EMPTY = '(empty)';

function fieldRow(key: 'name' | 'purpose' | 'how', title: string, { value, help }: { value: string; help: string }): EditorRow {
  const text = plainText(value);
  return { kind: 'field', key, row: { title, detail: text.replace(/\s+/g, ' ') || EMPTY }, help: text ? `${help}\n${text}` : help };
}

function memberRow(member: SquadMemberRow, at: number): EditorRow {
  const title = plainText(`${at + 1}. ${member.name}`);
  const marks: Partial<ListRow> = member.problem ? { mark: '!', tone: 'warning' } : {};
  const help = [member.role, member.part, member.problem].filter(Boolean).join('\n');
  return { kind: 'member', key: `member:${memberId(member)}`, at, member, row: { title, detail: plainText(member.part || member.role), indent: 2, ...marks }, help: plainText(help) };
}

export function editorRows({ name, purpose, how, members }: SquadDraft): EditorRow[] {
  const full = members.length >= SQUAD_MEMBERS_MAX;
  const add: EditorRow = { kind: full ? 'note' : 'add', key: 'add', row: { title: full ? SQUADS_WORDS.full : SQUADS_WORDS.addMember, indent: 2, tone: full ? 'muted' : 'accent' }, help: '' };
  return [
    fieldRow('name', SQUADS_WORDS.name, { value: name, help: '' }),
    fieldRow('purpose', SQUADS_WORDS.purpose, { value: purpose, help: SQUADS_WORDS.purposeHint }),
    { kind: 'note', key: 'members', row: { title: SQUADS_WORDS.members, tone: 'accent' }, help: '' },
    ...members.map(memberRow),
    add,
    fieldRow('how', SQUADS_WORDS.how, { value: how, help: SQUADS_WORDS.howHint }),
  ];
}

export const moved = (draft: SquadDraft, at: number, by: -1 | 1): SquadDraft => ({ ...draft, members: movedMember(draft.members, at, by) });

export const without = (draft: SquadDraft, at: number): SquadDraft => ({ ...draft, members: draft.members.filter((_, place) => place !== at) });

export const withPart = (draft: SquadDraft, at: number, part: string): SquadDraft => ({ ...draft, members: draft.members.map((member, place) => (place === at ? { ...member, part } : member)) });
