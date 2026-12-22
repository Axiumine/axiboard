// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The names of files that are likely to hold a secret: the judges of OpenCode do not search them (opencode-folder.ts), the
// reviewers never get their content, and a change to one goes to a person (escalation.ts).

const SECRET_NAMES = [/\.(pem|p12|pfx|key|keystore|jks)$/, /^id_(rsa|dsa|ecdsa|ed25519)(\.|$)/, /^\.(envrc|npmrc|netrc|pypirc|git-credentials)$/, /^credentials\.json$/];
const NOT_SECRET = /\.(example|sample|template|dist)$/;

const isEnvName = (name: string): boolean => name === '.env' || name.startsWith('.env.') || name.endsWith('.env');

/** True for the name of a file that is likely to hold a secret, in any case of its letters (a template such as `.env.example` is not one). */
const isSecretName = (name: string): boolean => {
  const lower = name.toLowerCase();
  return (isEnvName(lower) || SECRET_NAMES.some((pattern) => pattern.test(lower))) && !NOT_SECRET.test(lower);
};

export { isSecretName };
