// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of a squad being written: their parts and their order, and who else can join, found by name, by what they do
// or by area.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Field, Hint, Label } from '@/components/form';
import { InfoRow } from '@/components/project/Section';
import { Sheet } from '@/components/Sheet';
import { QuietButton } from '@/components/agents/learn/LearnPage';
import { colors, spacing } from '@/theme';
import { SQUAD_MEMBERS_MAX, SQUAD_PART_MAX, type SquadMemberRow } from '@axiboard/shared/agent-squads';
import { SQUADS_WORDS, matchingMembers, memberId, movedMember, type MemberGroup } from '@axiboard/shared/agents-squads-text';

type Props = { members: SquadMemberRow[]; groups: readonly MemberGroup[]; onChange: (members: SquadMemberRow[]) => void };

export function SquadMembers({ members, groups, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const isFull = members.length >= SQUAD_MEMBERS_MAX;
  const add = (member: SquadMemberRow) => {
    setAdding(false);
    onChange([...members, member]);
  };
  return (
    <>
      {members.map((member, at) => (
        <Member
          key={memberId(member)}
          member={member}
          onUp={at > 0 ? () => onChange(movedMember(members, at, -1)) : null}
          onDown={at < members.length - 1 ? () => onChange(movedMember(members, at, 1)) : null}
          onRemove={() => onChange(members.filter((one) => one !== member))}
          onPart={(part) => onChange(members.map((one) => (one === member ? { ...one, part } : one)))}
        />
      ))}
      {isFull ? <Hint>{SQUADS_WORDS.full}</Hint> : <QuietButton label={SQUADS_WORDS.addMember} disabled={!groups.length} onPress={() => setAdding(true)} />}
      <Sheet visible={adding} title={SQUADS_WORDS.addMember} onClose={() => setAdding(false)}>
        <Candidates groups={groups} onPick={add} />
      </Sheet>
    </>
  );
}

function Candidates({ groups, onPick }: { groups: readonly MemberGroup[]; onPick: (member: SquadMemberRow) => void }) {
  const [query, setQuery] = useState('');
  const found = matchingMembers(groups, query);
  return (
    <View style={styles.candidates}>
      <Field value={query} onChangeText={setQuery} placeholder="Search agents and squads" accessibilityLabel="Search agents and squads" returnKeyType="search" />
      {found.length ? null : <Hint>{SQUADS_WORDS.noAgent}</Hint>}
      {found.map(({ name, members }) => (
        <View key={name}>
          <Label>{name}</Label>
          {members.map((member) => (
            <InfoRow key={memberId(member)} title={member.name} meta={member.problem || member.role} onPress={() => onPick(member)} />
          ))}
        </View>
      ))}
    </View>
  );
}

type MemberProps = { member: SquadMemberRow; onUp: (() => void) | null; onDown: (() => void) | null; onRemove: () => void; onPart: (part: string) => void };

function Member({ member, onUp, onDown, onRemove, onPart }: MemberProps) {
  return (
    <View style={styles.member}>
      <View style={styles.head}>
        <Text style={styles.name}>{member.name}</Text>
        <Tool icon="chevron-up" label={`Move ${member.name} up`} onPress={onUp} />
        <Tool icon="chevron-down" label={`Move ${member.name} down`} onPress={onDown} />
        <Tool icon="close" label={`Remove ${member.name}`} onPress={onRemove} />
      </View>
      {member.problem ? <Text style={styles.problem}>{member.problem}</Text> : null}
      <Field value={member.part} onChangeText={onPart} placeholder={SQUADS_WORDS.part} maxLength={SQUAD_PART_MAX} multiline accessibilityLabel={`${SQUADS_WORDS.part}: ${member.name}`} />
    </View>
  );
}

function Tool({ icon, label, onPress }: { icon: 'chevron-up' | 'chevron-down' | 'close'; label: string; onPress: (() => void) | null }) {
  return (
    <Pressable onPress={() => onPress?.()} disabled={!onPress} style={[styles.tool, !onPress && styles.off]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  member: { gap: spacing.xs, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15 },
  problem: { color: colors.attention, fontSize: 13 },
  tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.3 },
  candidates: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
});
