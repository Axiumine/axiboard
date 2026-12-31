---
name: debug-triage
description: "Debug outages and post-deploy breaks: find the failing layer and root cause, profile slow code. Use for \"it's down\", 502s, timeouts, latency spikes."
---

# Debug Triage

Use this skill to localize an unknown failing layer or investigate a known component. For an
unknown layer, collect evidence before proposing a fix. For a known component, use the mode below.

The tools used here (kubectl, dig, curl, openssl, ss, journalctl, pg_isready, jq) are optional and
depend on the stack. Query a live system only with the access the user gave for it. If a tool is
missing, say so and ask before installing it.

## When to use

- A known component fails or regresses and needs a reproducible root-cause investigation
- A live service is down or degraded and the failing layer is not yet known ("it's broken", "502s
  started", "pods CrashLooping", "users report timeouts")
- An outage spans multiple layers (DNS, network, ingress, app, data, secrets) and you need to find
  which one before going deep
- Post-deploy or post-change breakage where the blast radius is unclear
- You are about to start guessing fixes - stop and localize first

## When NOT to use

- Auditing repo files for problems that are not a live incident: that is a code review
- Running a standing Kubernetes health checklist when you already know it is a cluster question
- Building the signals you wish you had mid-incident (do that before the next incident, not during this one)
- A security incident with a suspected intrusion: triage the layer, preserve evidence and escalate to
  whoever owns security; this skill localizes, it does not contain

---

## AI Self-Check

Diagnostic work fails in specific ways. Before reporting a localization or running checks, verify:

- [ ] **No fix before localization.** The cause is identified with evidence before any change is
  proposed. A guessed fix on an unknown layer is the failure mode this skill exists to prevent.
  In a live incident, undoing a recent change (rollback, flag off) may be offered as a mitigation before
  the root cause is known: say that it is a mitigation, its risk and how to undo it, and wait for approval.
- [ ] **Failure modes differentiated.** "Unreachable", "permission denied", and "not present" are
  distinct findings with distinct next steps - never collapse them into "missing".
- [ ] **No silent masking.** Diagnostic commands do not hide errors behind `2>/dev/null`. A failed
  check surfaces its reason; an empty result is not read as "all clear".
- [ ] **Cheapest discriminating check first.** Each step is chosen to *exclude* the most layers per
  command, not to confirm a hunch. State what a pass and a fail each rule out.
- [ ] **Evidence, not inference.** Each layer is excluded or implicated by an observed signal
  (command output, metric, log line), not by assumption.
- [ ] **Read-only by default.** Triage observes. Any state-changing command (restart, failover,
  scale, flush) is called out as an action requiring explicit confirmation, not run silently.
- [ ] **Handoff is explicit.** The output names the implicated layer, the evidence, and who or what
  takes the next step.

---

## Known-component mode

1. Capture the observed and expected behavior, environment, recent changes, and a minimal reproducible case. Establish a baseline; identify what remains unverified if reproduction is unavailable.
2. List competing hypotheses and choose the cheapest safe check with outcomes that distinguish them. Run it, record the result, and update or reject each hypothesis; do not treat correlation as cause.
3. Once evidence supports a cause, make the smallest authorized fix. Reproduce the original case and check relevant regressions; if it fails, revisit the hypotheses. Report evidence, change, result, and remaining uncertainty.
4. For CPU, heap, allocation, contention, throughput or latency regressions, use [performance diagnosis](references/performance.md).

## Workflow

For an unknown failing layer:

Run the checks listed for the candidate layers. Do not improvise checks with assumed service names
or paths; if a layer needs coverage not listed here, note it as a gap and ask, do not invent it.

Copy and track:
- [ ] Step 1: Symptom scoped (what, since when, recent change, blast radius, kube context)
- [ ] Step 2: Candidate layers listed (usually 2-4)
- [ ] Step 3: Discriminating checks run; each exclusion backed by evidence
- [ ] Step 4: Implicated layer, evidence, and next step stated

### Step 1: Scope the symptom

Pin the observable failure before touching anything. Capture: what is failing (endpoint, job,
user action), since when, what changed near that time (deploy, config, cert rotation, infra
change), and the blast radius (one service, one node, one region, everything). A recent change is
a useful hypothesis, not proof of causation. Before cluster checks, resolve and state the kube context and namespace from the request or confirmed configuration; carry them on every command.

### Step 2: Form layer hypotheses

Map the symptom to candidate layers (see the layer map). A symptom usually implicates 2-4 layers,
not one. List them; do not commit to a favorite.

### Step 3: Run the cheapest discriminating check

For the candidate layers, run the check that excludes the most layers per command (see the
discriminating-signal table). After each result, eliminate only failure modes the evidence excludes. Stop at a supported localization or report unresolved competing layers; do not force one layer to remain. Report *why* each layer was excluded, with the evidence. If more than one layer remains and a cheaper
discriminating check exists, repeat Step 3; if every candidate is excluded, return to Step 2.

### Step 4: Localize and hand off

State the implicated layer, the evidence that localized it, and who or what takes the next step.
Continue with known-component mode once the component is known.

---

## Layer map

Work outside-in along the request path.

| Layer | Typical symptom | Where the deep dive goes |
|---|---|---|
| DNS resolution | NXDOMAIN, wrong IP, intermittent name failures | resolvers, zone records, caches |
| Network / routing (L3-L4) | timeouts, no route, connection refused | routes, firewalls, listeners |
| TLS / certificates | cert expired, SAN mismatch, handshake failure | certificate chain, expiry, names |
| Load balancer / ingress | 502 (upstream sent an invalid/no reply), 503 (no healthy backend), 504 (upstream timed out) | proxy or ingress/Gateway config and backends |
| Service / pod | CrashLoopBackOff, OOMKilled, readiness failing | events, previous logs, probes, resources |
| App runtime | 500s, exceptions, deadlocks in one component | known-component mode |
| Database/cache | slow queries, connection pool exhaustion, eviction | database waits, pool and memory metrics |
| Message broker | consumer lag, redelivery, dead letters | consumers and broker metrics |
| Identified application bottleneck | CPU, heap, lock contention, latency regression | [performance diagnosis](references/performance.md) |
| Secrets / auth chain | 401/403, token expired, secret store path unreachable | trace from the secret store through infrastructure code to the runtime, without printing values |
| Host / node | disk full, memory pressure, kernel/systemd unit down | host logs, units, disk and memory |
| Config / deploy (GitOps) | broke right after a sync; drift from desired state | the last change and the diff with the live state |

## Discriminating-signal table

Pick the check that splits the candidate set fastest. Detect tools first (`command -v dig curl
openssl ss kubectl`); a missing tool is a coverage gap, not a failed layer. These are starting
points - adapt the service names and paths to the actual stack, and surface errors rather than masking them. Run
reachability checks from the right network vantage point - inside the cluster or namespace for
ClusterIP services and split-horizon DNS, not from a laptop - or a wrong exclusion follows. For a
*degraded* symptom (slow, no errors) the discriminators shift from up/down to fast/slow and
which-fraction; see the last row - read its percentiles first (uniform vs tail vs one slow
replica), then chase only the resource that split implicates.

| Question | Check (adapt to stack) | A pass establishes | A fail suggests |
|---|---|---|---|
| Does the name resolve? | `dig +noall +comments +answer +authority <host>` (or `getent hosts <host>`) | this resolver answered this name at this time; intermittent/split-horizon faults remain open | DNS / upstream resolver |
| Is the port reachable? | `curl -sS -o /dev/null -w '%{http_code}' <url>`; `ss -tnp` | this URL was reachable from this vantage point; other routes and intermittent failures remain open | network, LB, listener, TLS, or HTTP behavior |
| Is TLS valid? | `openssl s_client -connect <host:port> -servername <host> -verify_hostname <host> -verify_return_error </dev/null` | this handshake validates for the supplied hostname and trust store | cert expiry / SAN / chain or reachability |
| Is the pod actually up? | `kubectl --context <context> -n <namespace> get pods -o wide`; `kubectl --context <context> -n <namespace> describe pod <pod>` | inspected readiness and container states; application behavior still needs evidence | scheduling, image, probes, OOM |
| Does the ingress have backends? | `kubectl --context <context> -n <namespace> get endpointslices -l kubernetes.io/service-name=<svc> -o yaml` (empty = nothing to route to) | selected endpoint addresses and conditions; routing and controller configuration remain open | absent or unready backends; correlate with observed proxy response |
| Is the dependency answering? | dependency ping/health (e.g. `pg_isready`, broker health) | server/listener accepts connections; authorization, query latency, locks and pool saturation remain open | DB/cache/queue reachability or server state; inspect the exact error |
| Did something just change? | `kubectl --context <context> -n <namespace> rollout history deployment/<deployment>` / git log of the manifests / deploy log | recorded rollout history only; changes elsewhere remain possible | a candidate recent change; propose a rollback or canary verification, run only with explicit approval |
| Is the host healthy? | `df -h`, `journalctl -p err -b`, unit status (surface errors) | inspected filesystem/unit signals only | disk, memory, a failed unit |
| Slow, not down (no errors)? | latency percentiles per endpoint/pod (p50 vs p99); CPU throttle ratio; application/pool connection-acquisition wait; backend query/wait evidence (`pg_stat_activity`); cache hit/miss ratio | observed latency is healthy in this window; intermittent saturation remains possible | tail latency or one slow replica: CPU throttle, pool exhaustion, slow query, cache-miss shift |

Read metrics for what they measure, not what they seem to say (e.g. K8s HPA `targetCPU` is a
percentage of the CPU *request*, not raw CPU; `df` is allocation, not live content). When a
resource is on a schedule (backups, rotations), judge freshness against that schedule.

## Output Contract

Follow `references/output-contract.md` when asked to write up a triage or post-incident summary;
live triage stays conversational, without it.

## Rules

1. **Localize before fixing.** Identify the failing layer with evidence before proposing any
   change. No guessed fixes on unknown layers.
2. **One layer at a time, cheapest check first.** Choose each check to exclude the most layers per
   command; drop ruled-out layers and state why.
3. **Read-only by default.** Triage observes; any state-changing action (restart, failover, scale,
   flush, apply) is flagged for explicit confirmation, never run silently.
4. **Do not invent service names, namespaces, or paths.** Adapt listed checks to the stack; if a
   needed check is not covered, note the gap and ask.
