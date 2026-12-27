// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// github-alerts.ts: the Dependabot alerts of a repository that are serious and have a fix. Their words end in a todo, so each is taken only in the
// form such a name has.
import { fieldsOf, keysOf } from '../../common/unknown-values';
import { str } from '../gql-read';
import { fields, list, ok, parse, target } from './gh-call';
import type { RunGh } from './gh-call';

interface SecurityAlert {
  number: number;
  name: string;
  /** The file that asks for the package. */
  manifest: string;
  fixedIn: string;
  severity: string;
  advisory: string;
}

const FORMS = { name: /^[\w.@/:-]{1,120}$/, manifest: /^[\w.@/ -]{1,200}$/, fixedIn: /^[\w.+-]{1,60}$/, severity: /^(?:high|critical)$/, advisory: /^GHSA-\w{4}-\w{4}-\w{4}$/ };

/** The open alerts that are high or critical and have a fixed version, the oldest first. */
async function securityAlerts(run: RunGh, repo: string): Promise<SecurityAlert[]> {
  const t = target(repo);
  const args = ['api', `${t.apiBase}/dependabot/alerts?state=open&severity=high,critical&per_page=100`, ...t.hostArgs];
  const alerts = list(parse(await ok(run, args), 'the Dependabot alerts'))
    .map(fields)
    .map((alert) => {
      const dependency = fieldsOf(alert.dependency);
      const advisory = fieldsOf(alert.security_advisory);
      const words = {
        name: str(fieldsOf(dependency.package).name),
        manifest: str(dependency.manifest_path),
        severity: str(advisory.severity),
        advisory: str(advisory.ghsa_id),
        fixedIn: str(fieldsOf(fieldsOf(alert.security_vulnerability).first_patched_version).identifier),
      };
      return { number: Number(alert.number), ...words };
    });
  const known = alerts.filter((alert) => keysOf(FORMS).every((key) => FORMS[key].test(alert[key])));
  known.sort((a, b) => a.number - b.number);
  return known;
}

export { securityAlerts };
