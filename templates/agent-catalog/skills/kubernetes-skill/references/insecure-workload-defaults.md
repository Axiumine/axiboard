# Insecure Workload Defaults

**USE THIS GUIDE** when generating or reviewing any Kubernetes workload manifest
(Deployment, StatefulSet, DaemonSet, Job, CronJob, or bare Pod).
Default security posture: **PSS "restricted" profile** unless the user explicitly
requests otherwise and provides justification.

---

## Pod Security Standards Quick Reference

| Level        | When to use                                                        |
|--------------|--------------------------------------------------------------------|
| `restricted` | **Default for all workloads.** Enforces non-root, drops caps, etc. |
| `baseline`   | Minimum acceptable floor. Use only when restricted is impossible.  |
| `privileged` | CNI plugins, storage drivers, node-level agents. Never for apps.   |

Label namespaces to enforce:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: production
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/warn: restricted
```

---

## Prevention Rules

### Container Security Context Baseline

Every container MUST include this block unless a specific, documented deviation is required (`readOnlyRootFilesystem` goes beyond what PSS restricted demands, the rest is required by it):

```yaml
securityContext:
  runAsNonRoot: true
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop:
      - ALL
  seccompProfile:
    type: RuntimeDefault
```

### Pod-Level vs Container-Level Security Context

Pod-level fields apply to ALL containers including init containers:

```yaml
spec:
  securityContext:            # Pod-level
    runAsNonRoot: true
    runAsUser: 10000
    runAsGroup: 10000
    fsGroup: 10000
    seccompProfile:
      type: RuntimeDefault
  containers:
    - name: app
      securityContext:        # Container-level (overrides/supplements pod-level)
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities:
          drop:
            - ALL
```

Key distinctions:
- `runAsUser`, `runAsGroup`, `fsGroup`, `seccompProfile` belong at pod level.
- `allowPrivilegeEscalation`, `readOnlyRootFilesystem`, `capabilities` belong at container level.
- `runAsNonRoot` can be set at either level; pod level is preferred for consistency.

### When Deviations Are Acceptable

Init containers sometimes need narrow capabilities. Always document the reason:

```yaml
initContainers:
  - name: fix-permissions
    # DEVIATION: requires CAP_CHOWN to set volume ownership before app starts.
    # Pod-level runAsNonRoot is still true; this container runs as root briefly.
    securityContext:
      runAsNonRoot: false
      runAsUser: 0
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities:
        drop:
          - ALL
        add:
          - CHOWN
```

### Host Namespace Access

These fields MUST be `false` (or omitted, since false is the default) for application workloads:

```yaml
spec:
  hostNetwork: false   # Exposes pod to node network stack
  hostPID: false       # Allows seeing all node processes
  hostIPC: false       # Allows shared memory with node processes
```

`hostUsers` is different: it defaults to `true`. Setting `hostUsers: false` runs the pod in its own user namespace, an extra hardening measure where the cluster version and runtime support it.

### AppArmor and Seccomp

Seccomp `RuntimeDefault` is mandatory under PSS restricted. For additional confinement:

```yaml
spec:
  securityContext:
    appArmorProfile:          # field since k8s 1.30; older clusters use the beta annotation
      type: RuntimeDefault
    seccompProfile:
      type: RuntimeDefault    # Or Localhost with a custom profile
```

---

## LLM Mistake Checklist

Before emitting any workload manifest, verify every item:

- [ ] **securityContext present at BOTH pod and container level** -- not just one.
- [ ] **`runAsNonRoot: true`** set at pod level (not just assumed from the image).
- [ ] **`allowPrivilegeEscalation: false`** on every container including init containers.
- [ ] **`capabilities.drop: [ALL]`** on every container -- never omitted, never partial.
- [ ] **`readOnlyRootFilesystem: true`** with `emptyDir` mounts for `/tmp` and write paths.
- [ ] **`seccompProfile.type: RuntimeDefault`** at pod level.
- [ ] **`automountServiceAccountToken: false`** unless the workload calls the Kubernetes API.
- [ ] **Image uses a digest or immutable tag** -- never `:latest` or bare image names.
- [ ] **No `hostPath` volumes** unless explicitly requested with justification.
- [ ] **No `hostNetwork`, `hostPID`, `hostIPC`** unless explicitly requested.
- [ ] **No `privileged: true`** unless explicitly requested for infrastructure components.
- [ ] **`runAsUser`/`runAsGroup` set to non-zero values** -- do not leave them unset.

---

## Verification Commands

```bash
# Server-side dry-run; Pod Security enforces on Pods, on a Deployment it only warns
kubectl apply --dry-run=server -f manifest.yaml

# Inspect running pod security contexts
kubectl get pod <pod> -o jsonpath='{.spec.securityContext}' | jq .
kubectl get pod <pod> -o jsonpath='{.spec.containers[*].securityContext}' | jq .

# Validate manifest schema
kubeconform -strict -kubernetes-version <cluster-version> manifest.yaml

# Scan with kubesec (static analysis)
kubesec scan manifest.yaml

# Check namespace PSS enforcement labels
kubectl get namespace <ns> -o jsonpath='{.metadata.labels}' | jq .

# Audit running workloads for security issues
kubectl get pods -A -o json | jq '.items[] | select(.spec.securityContext.runAsNonRoot != true and any(.spec.containers[]; .securityContext.runAsNonRoot != true)) | .metadata.name'

# Check for privileged containers cluster-wide
kubectl get pods -A -o json | jq '.items[] | select(.spec.containers[].securityContext.privileged == true) | "\(.metadata.namespace)/\(.metadata.name)"'

# Verify no hostPath volumes in use
kubectl get pods -A -o json | jq '.items[] | select(.spec.volumes[]?.hostPath != null) | "\(.metadata.namespace)/\(.metadata.name)"'
```
