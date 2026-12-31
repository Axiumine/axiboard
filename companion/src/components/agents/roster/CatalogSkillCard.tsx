// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A skill an agent of the catalog comes with: what it is for, where it was taken from, and its SKILL.md and other files,
// each asked of the computer only when it is opened.

import Ionicons from '@expo/vector-icons/Ionicons';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { mono } from '@/components/git/diff-style';
import { colors, spacing } from '@/theme';
import type { CatalogSkill } from '@axiboard/shared/agent-catalog';
import { originText } from '@axiboard/shared/agents-catalog-list';
import { fileSize, filesTitle } from '@axiboard/shared/agents-knowledge-skills';

/** Where a text comes from; a web address opens in the browser. */
export function Origin({ source, license }: { source: string; license: string }) {
  const text = originText({ source, license });
  if (!source) return <Text style={styles.dim}>{text}</Text>;
  return (
    <Pressable onPress={() => void Linking.openURL(source).catch(() => {})} style={styles.fold} accessibilityRole="link">
      <Text style={styles.link}>{text}</Text>
    </Pressable>
  );
}

/** A title that opens what is under it; what is closed is not built. */
function Fold({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(!isOpen)} style={styles.fold} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: isOpen }}>
        <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
        <Text style={styles.foldText}>{title}</Text>
      </Pressable>
      {isOpen ? children : null}
    </>
  );
}

/** A text of the computer: its words, why it could not be read, or that it is on its way. */
function Read({ text, error }: { text: string | undefined; error: Error | null }) {
  return (
    <Text style={styles.body} selectable>
      {text ?? error?.message ?? 'Reading…'}
    </Text>
  );
}

function SkillBody({ name }: { name: string }) {
  const read = useAgentRead('get-catalog-skill', [name]);
  return <Read text={read.data?.body} error={read.error} />;
}

function FileText({ name, path }: { name: string; path: string }) {
  const read = useAgentRead('get-catalog-skill-file', [name, path]);
  return <Read text={read.data?.text} error={read.error} />;
}

export function CatalogSkillCard({ skill }: { skill: CatalogSkill }) {
  const { name, description, source, license, files } = skill;
  return (
    <View style={styles.card}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.text}>{description}</Text>
      <Origin source={source} license={license} />
      <Fold title="SKILL.md" label={`SKILL.md of ${name}`}>
        <SkillBody name={name} />
      </Fold>
      {files.length ? (
        <Fold title={filesTitle(files.length)} label={`Files of ${name}`}>
          {files.map((file) => (
            <Fold key={file.path} title={`${file.path} · ${fileSize(file.size)}`} label={`${file.path} of ${name}`}>
              <FileText name={name} path={file.path} />
            </Fold>
          ))}
        </Fold>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, gap: spacing.xs, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  name: { color: colors.text, fontSize: 14, fontFamily: mono },
  text: { color: colors.textDim, fontSize: 13 },
  dim: { color: colors.textFaint, fontSize: 12 },
  link: { color: colors.accent, fontSize: 12 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  foldText: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  body: { color: colors.text, fontFamily: mono, fontSize: 12, lineHeight: 17 },
});
