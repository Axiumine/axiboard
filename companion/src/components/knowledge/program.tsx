// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';

import { KButton, KError, kstyles } from '@/components/knowledge/parts';
import { FileBrowser } from '@/components/pick/FileBrowser';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { knowledgeAction, SLOW_TIMEOUT_MS } from '@/knowledge/queries';
import { request, useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { KnowledgeBinary, KnowledgeProgram } from '@axiboard/shared/remote/dto-review';
import { downloadStep, programLabel } from '@axiboard/shared/knowledge-config-model';

// The codebase-memory-mcp the computer runs, managed from here as on the
// desktop's Node Knowledge tab and Settings: install or update it, choose among
// the programs found there, start it again, set it up for the agents.

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Whether the computer lets a device manage the program (an older Axiboard does not). */
export function useProgramManaged(): boolean {
  return useCapability('knowledge-download-binary');
}

/** Run one action at a time, saying why it failed. */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (name: string, title: string, job: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await job();
    } catch (err) {
      Alert.alert(title, message(err));
    }
    setBusy(null);
  };
  return { busy, run };
}

/** The buttons under the program: download, choose, default, start again, the agents, the releases. */
export function ProgramActions({ bin }: { bin: KnowledgeBinary }) {
  const { busy, run } = useAction();
  const [choosing, setChoosing] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const canBrowse = useCapability('use-knowledge-program-file');
  const [programs, setPrograms] = useState<KnowledgeProgram[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const found = bin.found;
  const download = bin.download;
  const step = downloadStep(download);

  const get = () => run('download', 'Not installed', () => knowledgeAction('knowledge-download-binary', [], { timeoutMs: SLOW_TIMEOUT_MS }));
  const choose = () =>
    run('choose', 'No programs to show', async () => {
      setPrograms((await request('list-knowledge-programs')).programs);
      setChoosing(true);
    });
  const pick = (file: string) => run('choose', 'Not changed', () => knowledgeAction('use-knowledge-program', [file]));
  const pickFile = (file: string) => {
    setBrowsing(false);
    void run('choose', 'Not changed', () => knowledgeAction('use-knowledge-program-file', [file]));
  };
  const another: SheetOption[] = canBrowse ? [{ label: 'Another file of the computer…', onPress: () => setBrowsing(true) }] : [];
  const restart = () => run('restart', 'Not restarted', () => knowledgeAction('knowledge-restart', []));
  const showChanges = () =>
    run('agents', 'Not set up', async () => {
      // The dry run's own output is shown even when it ends with an error, as on the desktop.
      const result = await request('knowledge-install-agents', [{ dryRun: true }], { timeoutMs: SLOW_TIMEOUT_MS });
      if (result.error && !result.output) throw new Error(result.error);
      setPreview(result.output || 'Nothing to change.');
    });
  const install = () =>
    run('agents', 'Not set up', async () => {
      const result = await knowledgeAction('knowledge-install-agents', [{ dryRun: false }], { timeoutMs: SLOW_TIMEOUT_MS });
      Alert.alert('Set up', 'codebase-memory-mcp is set up for your agents. Restart them to load it.');
      return result;
    });

  return (
    <View style={styles.box}>
      {bin.canDownload && !found ? <Text style={kstyles.help}>The download is checked against the release&apos;s checksums and installed on the computer into {bin.installDir}, without changing any agent&apos;s configuration.</Text> : null}
      {download?.error ? <KError error={download.error} /> : null}
      <View style={styles.row}>
        {step ? <Text style={kstyles.help}>{step}</Text> : bin.canDownload && !found?.ok ? <KButton label={`${found ? 'Update to' : 'Download and install'} ${bin.pinned}`} primary busy={busy === 'download'} onPress={get} /> : null}
        <KButton label="Choose the program…" busy={busy === 'choose'} onPress={choose} />
        {found?.source === 'settings' ? <KButton label="Use the default" onPress={() => pick('')} /> : null}
        {found?.ok ? <KButton label="Restart" busy={busy === 'restart'} onPress={restart} /> : null}
        {found?.ok ? <KButton label="Set up for your agents…" busy={busy === 'agents'} onPress={showChanges} /> : null}
        {bin.releasePage ? (
          <KButton
            label="Releases"
            onPress={() => {
              Linking.openURL(bin.releasePage!).catch(() => {});
            }}
          />
        ) : null}
      </View>
      <Sheet visible={choosing} title="The program the computer runs" onClose={() => setChoosing(false)} footer={programs.length ? undefined : 'The computer has no codebase-memory-mcp.'} options={[...programs.map((p) => ({ label: programLabel(p), hint: p.path, onPress: () => pick(p.path) })), ...another]} />
      <Sheet visible={browsing} title="Choose codebase-memory-mcp" onClose={() => setBrowsing(false)}>
        <FileBrowser onPick={pickFile} />
      </Sheet>
      <Sheet visible={preview !== null} title="Set up codebase-memory-mcp for your agents" onClose={() => setPreview(null)} options={[{ label: 'Install', onPress: install }]}>
        <Text style={styles.text}>codebase-memory-mcp&apos;s installer registers its MCP server with every coding agent it finds on the computer, and adds its skill, its hooks (context only: they never block a tool) and its graph agents. This is what it would change:</Text>
        <Text style={styles.output} selectable>
          {preview}
        </Text>
        <Text style={styles.text}>Without it, Axiboard still gives this project&apos;s Claude and Codex sessions the server, on their own command line.</Text>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 18, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  output: { color: colors.text, fontFamily: 'monospace', fontSize: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
});
