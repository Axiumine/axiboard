// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { FileView } from '@/components/files/FileView';
import { HeaderButton } from '@/components/HeaderButton';
import { MAX_TEXT_BYTES } from '@/files/file-source';
import { noteOpened } from '@/files/incoming';
import { findLocalOpened, rememberLocalDocument } from '@/files/local-opened';
import { colors, spacing } from '@/theme';
import { describeDocument, readDocumentText } from '../../modules/axiboard-documents';

/**
 * A Markdown file another app opened Axiboard with ("Open with" on Android,
 * the Files app or the share sheet on iOS), or one of the Files tab's "On this
 * phone": formatted, raw, or edited, and saved to the original when the system
 * allows it (otherwise as a copy). It needs no computer. Opening it puts it at
 * the top of the history, with a copy of its text.
 */
export default function LocalFileScreen() {
  const { uri } = useLocalSearchParams<{ uri: string }>();
  const [state, setState] = useState<{ uri: string; error: string | null } | null>(null);

  useEffect(() => {
    if (!uri) return;
    noteOpened(uri, Date.now());
    let cancelled = false;
    (async () => {
      let error: string | null = null;
      try {
        const document = await describeDocument(uri);
        const text = await readDocumentText(uri, MAX_TEXT_BYTES);
        await rememberLocalDocument(document, text, new Date());
      } catch (err: any) {
        // Out of reach now: one of the history still opens from its copy.
        if (!findLocalOpened(uri)) error = err?.code === 'TOO_LARGE' ? 'The file is larger than 2 MB.' : err?.message || 'Could not open the file.';
      }
      if (!cancelled) setState({ uri, error });
    })();
    return () => {
      cancelled = true;
    };
  }, [uri]);

  // Opened from another app, there may be nothing to go back to: the Files tab then.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/opened' as Href));

  let body;
  if (!state || state.uri !== uri) body = <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} />;
  else if (state.error) body = <Text style={styles.error}>{state.error}</Text>;
  else body = <FileView key={uri} source={{ kind: 'local', uri }} />;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerLeft: () => <HeaderButton icon="chevron-back" accessibilityLabel="Back" onPress={back} /> }} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  error: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
