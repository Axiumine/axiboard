# Network Exposure

**USE THIS GUIDE** when generating or reviewing any Kubernetes networking resource:
Services, Ingress, Gateway, NetworkPolicy, or any manifest involving cross-pod communication.
Default posture: **deny all traffic** and explicitly allow only what is required.

---

## Prevention Rules

### Default-Deny NetworkPolicy

Apply to every namespace before deploying any workload. Without this, all traffic is permitted.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-all
  namespace: production
spec:
  podSelector: {}          # Matches ALL pods in the namespace
  policyTypes:
    - Ingress
    - Egress
  # No ingress or egress rules = deny everything
```

After applying default-deny, explicitly allow required traffic with additional policies.

### Allowing Specific Ingress Traffic

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-api-ingress
  namespace: production
spec:
  podSelector:
    matchLabels:
      app: api-server
  policyTypes:
    - Ingress
  ingress:
    - from:
        # Allow from pods in the same namespace with specific label
        - podSelector:
            matchLabels:
              role: frontend
        # Allow from pods in another namespace
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: monitoring
          podSelector:
            matchLabels:
              app: prometheus
      ports:
        - protocol: TCP
          port: 8080
```

Important: `namespaceSelector` and `podSelector` in the same `from` entry are AND-ed.
Separate `from` entries are OR-ed. This is the most common NetworkPolicy mistake:

```yaml
# AND logic -- pods matching BOTH conditions:
ingress:
  - from:
      - namespaceSelector:
          matchLabels:
            env: staging
        podSelector:             # Same list item = AND
          matchLabels:
            app: client

# OR logic -- pods matching EITHER condition:
ingress:
  - from:
      - namespaceSelector:
          matchLabels:
            env: staging
      - podSelector:             # Separate list item = OR
          matchLabels:
            app: client
```

### Egress Policies: DNS, External APIs, Cross-Namespace

Always allow DNS (port 53) in egress policies or all name resolution breaks:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-server-egress
  namespace: production
spec:
  podSelector:
    matchLabels:
      app: api-server
  policyTypes:
    - Egress
  egress:
    # Allow DNS resolution (kube-dns / CoreDNS)
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
    # Allow traffic to the database in the same namespace
    - to:
        - podSelector:
            matchLabels:
              app: postgres
      ports:
        - protocol: TCP
          port: 5432
    # Allow HTTPS to external APIs (CIDR-based)
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
            except:
              - 10.0.0.0/8
              - 172.16.0.0/12
              - 192.168.0.0/16
      ports:
        - protocol: TCP
          port: 443
```

### Service Types

| Type           | Exposure          | When to use                                      |
|----------------|-------------------|--------------------------------------------------|
| `ClusterIP`    | Internal only     | **Default.** All inter-service communication.    |
| `NodePort`     | Every node IP     | Avoid in production. Debugging only.             |
| `LoadBalancer`  | External via LB   | Only when direct external access is required.   |
| `ExternalName` | DNS CNAME alias   | Bridging to external services. No proxying.      |

Always explicitly set `type: ClusterIP` rather than relying on the default -- it documents intent.

### Service Selector Matching: The Silent Failure

The number one networking debugging issue. Service `selector` must exactly match pod `labels`:

```yaml
# Deployment labels
template:
  metadata:
    labels:
      app: api-server        # <-- This label
      version: v2

# Service selector -- MUST match
spec:
  selector:
    app: api-server          # <-- Must be identical
  # Do NOT include 'version: v2' unless you want to select only v2 pods
```

If the selector matches zero pods, the Service gets zero Endpoints. There is no error, no warning,
no log entry. Traffic simply vanishes. Always verify with `kubectl get endpoints <svc-name>`.

### Ingress and IngressClass

The community `ingress-nginx` controller was retired in March 2026 and receives no more fixes. Do not propose it for a new cluster: use Gateway API or a maintained controller. The nginx annotations below apply to existing installations and to check against whatever controller the cluster runs.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api-ingress
  namespace: production
  annotations:
    # Controller-specific annotations (nginx example)
    nginx.ingress.kubernetes.io/ssl-redirect: "true"
    nginx.ingress.kubernetes.io/force-ssl-redirect: "true"
spec:
  ingressClassName: nginx          # Required -- do not omit
  tls:
    - hosts:
        - api.example.com
      secretName: api-tls-cert     # Must exist as a TLS Secret in the same namespace
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /
            pathType: Prefix       # Prefix, Exact, or ImplementationSpecific
            backend:
              service:
                name: api-server   # Must match a Service in the same namespace
                port:
                  number: 80       # Must match a port on the Service (not the pod)
```

### Gateway API (Modern Alternative to Ingress)

Gateway API provides richer routing, better role separation, and is the future direction:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: api-route
  namespace: production
spec:
  parentRefs:
    - name: production-gateway
      namespace: gateway-infra
  hostnames:
    - api.example.com
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /v1
      backendRefs:
        - name: api-server
          port: 80
```

### DNS Considerations

**ndots setting**: Kubernetes default is `ndots: 5`, meaning any name with fewer than 5 dots
gets the search domains appended first. For external names like `api.stripe.com` (2 dots),
the resolver tries `api.stripe.com.production.svc.cluster.local` and several others before
resolving the real address. Fix with a trailing dot or lower ndots:

```yaml
spec:
  dnsConfig:
    options:
      - name: ndots
        value: "2"           # Reduces unnecessary search domain lookups
```

**Cross-namespace DNS**: always use the full form `<service>.<namespace>.svc.cluster.local`
or at minimum `<service>.<namespace>`. Never rely on short names across namespaces.

**Headless Services for StatefulSets**: required for stable per-pod DNS:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: postgres
  namespace: production
spec:
  clusterIP: None              # Headless -- returns pod IPs directly
  selector:
    app: postgres
  ports:
    - port: 5432
```

Each pod gets a DNS record: `postgres-0.postgres.production.svc.cluster.local`.

---

## LLM Mistake Checklist

Before emitting any networking manifest, verify every item:

- [ ] **Default-deny NetworkPolicy exists in the target namespace** -- or is included in the output.
- [ ] **Both `policyTypes: [Ingress, Egress]` specified** -- ingress-only policies still allow all egress.
- [ ] **DNS egress (port 53 UDP+TCP to kube-system) explicitly allowed** -- or all name resolution breaks.
- [ ] **Service type is `ClusterIP`** unless external access is explicitly required and justified.
- [ ] **Service `selector` exactly matches pod template `labels`** -- verify spelling, casing, key names.
- [ ] **Service `targetPort` matches the container `containerPort`** -- not the Service `port`.
- [ ] **Ingress specifies `ingressClassName`** -- omitting it relies on a default class that may not exist.
- [ ] **Ingress TLS block includes both `hosts` and `secretName`** -- and the Secret exists.
- [ ] **Ingress backend `service.port.number` matches the Service `port`** -- not the pod `targetPort`.
- [ ] **Cross-namespace DNS uses full form** `<svc>.<ns>.svc.cluster.local` -- a bare service name does not resolve from another namespace.
- [ ] **NetworkPolicy `namespaceSelector` + `podSelector` AND/OR logic is correct** -- same item = AND, separate items = OR.
- [ ] **No `hostNetwork: true`** unless explicitly required -- NetworkPolicy usually does not apply to such pods.

---

## Verification Commands

```bash
# Check if any NetworkPolicy exists in the namespace
kubectl get networkpolicy -n production

# Verify Service has endpoints (non-zero)
kubectl get endpoints api-server -n production
# If ENDPOINTS column shows <none>, selector does not match any pods

# Compare Service selector with pod labels
kubectl get svc api-server -n production -o jsonpath='{.spec.selector}' | jq .
kubectl get pods -n production -l app=api-server -o name

# Test DNS resolution from inside a pod
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup api-server.production.svc.cluster.local

# Test connectivity between pods (with NetworkPolicy)
kubectl run nettest --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- --timeout=3 http://api-server.production:80/healthz

# List all Services of type NodePort or LoadBalancer (potential exposure)
kubectl get svc -A -o json | jq -r '.items[] | select(.spec.type == "NodePort" or .spec.type == "LoadBalancer") | "\(.metadata.namespace)/\(.metadata.name): \(.spec.type)"'

# Check Ingress status and assigned addresses
kubectl get ingress -n production -o wide

# Verify TLS Secret exists and is valid
kubectl get secret api-tls-cert -n production -o jsonpath='{.type}'
# Should output: kubernetes.io/tls

# Inspect NetworkPolicy rules for a specific pod
kubectl get networkpolicy -n production -o json | jq '.items[] | select(.spec.podSelector.matchLabels.app == "api-server")'

# Check for pods using hostNetwork (bypasses NetworkPolicy)
kubectl get pods -A -o json | jq -r '.items[] | select(.spec.hostNetwork == true) | "\(.metadata.namespace)/\(.metadata.name)"'

# Validate manifests
kubeconform -strict -kubernetes-version <cluster-version> manifest.yaml
```
