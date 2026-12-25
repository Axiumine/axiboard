// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which models the app never asks. Ollama runs some on its own servers,
// and passes on what is asked of them: by the end of their name they are refused
// before any call, as even the question of what such a model can do leaves the
// computer. A model made here from one of those may have any name: what Ollama
// says of it shows it (remote_host, remote_model). Others leave on the disk what
// is asked of them: what Ollama says of their format shows it.
import { fieldsOf } from '../../common/unknown-values';

const CLOUD = /(?:^|[:-])cloud$/i;
/** As Ollama names them: the registry and the owner may come before, and a tag after. */
const LETTERS = /^[\w./:-]+$/;
const MAX_CHARS = 200;

export const isCloudName = (name: string): boolean => CLOUD.test(name.trim());
export const isModelName = (name: string): boolean => name.length <= MAX_CHARS && LETTERS.test(name);

/** Whether what Ollama answered is of a model, or by one, that runs elsewhere. */
export function isRemote(answer: unknown): boolean {
  const { remote_host: host, remote_model: model } = fieldsOf(answer);
  return Boolean(host) || Boolean(model);
}

/**
 * Whether what is asked of a model stays in the memory. Ollama has an engine for each format. The one for GGUF is
 * given nowhere to save a conversation. The one for safetensors, MLX, which it takes by itself on a Mac with an Apple
 * chip, writes each of them to ~/Library/Caches/ollama, words included, and keeps it for a day: no request can say no,
 * only a variable of the whole server. Of any other format nothing is known, so it is taken for one that writes.
 */
export const staysInMemory = (listed: unknown): boolean => fieldsOf(fieldsOf(listed).details).format === 'gguf';

const withTag = (name: string): string => (name.lastIndexOf(':') > name.lastIndexOf('/') ? name : `${name}:latest`);
/** Ollama lists a model with its tag, and takes it without when that is "latest". */
export const isSameModel = (one: string, other: string): boolean => withTag(one) === withTag(other);
