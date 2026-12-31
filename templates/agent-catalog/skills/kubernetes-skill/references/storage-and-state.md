# Storage and State

**Directive:** When generating or reviewing any workload that persists data, ALWAYS configure StorageClass, PVC sizing, access modes, and reclaim policies correctly. Data loss from misconfigured storage is irreversible. Default security posture is PSS "restricted" profile.

## PersistentVolume and PersistentVolumeClaim Model

- **PersistentVolume (PV):** A piece of storage provisioned in the cluster, either manually or dynamically.
- **PersistentVolumeClaim (PVC):** A request for storage by a workload. Binds to a PV that satisfies its requirements.
- **Dynamic provisioning** is the default and preferred approach. Manual PV creation is only needed for pre-existing storage (NFS shares, existing cloud disks).

The binding flow: PVC specifies `storageClassName`, size, and access mode. The provisioner for that StorageClass creates a PV automatically and binds it to the PVC.

---

## StorageClass Configuration

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-retain
provisioner: ebs.csi.aws.com          # or pd.csi.storage.gke.io, disk.csi.azure.com
parameters:
  type: gp3                            # cloud-specific volume type
  encrypted: "true"
reclaimPolicy: Retain                  # CRITICAL for production data
volumeBindingMode: WaitForFirstConsumer  # bind PV only when a pod needs it
allowVolumeExpansion: true             # allow PVC resize without recreation
mountOptions:
  - noatime                            # reduce unnecessary metadata writes
```

Key fields:

| Field | Production value | Why |
|---|---|---|
| `reclaimPolicy` | `Retain` | `Delete` (the default!) destroys the underlying volume when the PVC is deleted. Use `Retain` for any data you care about. |
| `volumeBindingMode` | `WaitForFirstConsumer` | `Immediate` (the default) provisions the volume before a pod is scheduled, which can place the volume in a different availability zone than the pod. `WaitForFirstConsumer` provisions in the same zone as the pod. |
| `allowVolumeExpansion` | `true` | Without this, you must delete and recreate the PVC to resize -- causing data loss if `reclaimPolicy` is `Delete`. |

---

## Access Modes

| Mode | Abbreviation | Meaning | Typical support |
|---|---|---|---|
| `ReadWriteOnce` | RWO | One node can mount read-write | All block storage (EBS, PD, Azure Disk) |
| `ReadOnlyMany` | ROX | Many nodes can mount read-only | NFS, CephFS, cloud file storage |
| `ReadWriteMany` | RWX | Many nodes can mount read-write | NFS, CephFS, EFS, Azure Files -- NOT block storage |
| `ReadWriteOncePod` | RWOP | Exactly one pod can mount read-write (k8s 1.29+) | CSI drivers that support it |

Common mistake: requesting `ReadWriteMany` with a block storage provisioner (EBS, GCE PD). Block storage is physically attached to one node -- it cannot be RWX. Use a file storage solution for shared access.

---

## Volume Expansion

To expand a PVC, the StorageClass must have `allowVolumeExpansion: true`. Then patch the PVC:

```bash
kubectl patch pvc data-postgres-0 -n databases \
  -p '{"spec":{"resources":{"requests":{"storage":"100Gi"}}}}'
```

For file systems, expansion happens online. For block storage, some CSI drivers require the pod to be restarted. Always check your CSI driver documentation.

---

## VolumeSnapshot for Backup and Restore

```yaml
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshot
metadata:
  name: postgres-snapshot-2025-03-15
  namespace: databases
spec:
  volumeSnapshotClassName: csi-snapclass
  source:
    persistentVolumeClaimName: data-postgres-0
---
# Restore from snapshot into a new PVC
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: data-postgres-restored
  namespace: databases
spec:
  storageClassName: fast-retain
  dataSource:
    name: postgres-snapshot-2025-03-15
    kind: VolumeSnapshot
    apiGroup: snapshot.storage.k8s.io
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 50Gi
```

**Rule:** Always take a VolumeSnapshot before any destructive operation -- PVC deletion, StorageClass migration, or major application upgrade.

---

## Ephemeral Storage: emptyDir

`emptyDir` volumes are tied to the pod lifecycle -- they are deleted when the pod is removed. Use them for scratch space, caches, and temporary files:

```yaml
volumes:
  - name: tmp
    emptyDir:
      sizeLimit: 100Mi        # ALWAYS set sizeLimit
  - name: cache
    emptyDir:
      medium: Memory           # backed by RAM (tmpfs), counts against memory limits
      sizeLimit: 256Mi
```

**Critical rule:** ALWAYS set `sizeLimit` on `emptyDir` volumes. Without it, a runaway process can fill the node's disk and cause eviction of all pods on that node.

---

## CSI Drivers Overview

| Environment | Default CSI driver | Notes |
|---|---|---|
| AWS EKS | `ebs.csi.aws.com` | Block storage (RWO only). Use EFS CSI for RWX. |
| GKE | `pd.csi.storage.gke.io` | Block storage. Use Filestore CSI for RWX. |
| Azure AKS | `disk.csi.azure.com` | Block storage. Use `file.csi.azure.com` for RWX. |
| Bare metal | Longhorn, Rook-Ceph, OpenEBS | Longhorn is simplest. Rook-Ceph for production-grade distributed storage. |

All major cloud CSI drivers support snapshots, volume expansion, and encryption.

---

## Data Protection Rules

1. **Production StorageClass must use `reclaimPolicy: Retain`.** `Delete` is acceptable only for ephemeral environments (CI, preview deploys).
2. **Take VolumeSnapshots before destructive changes.** PVC deletion, resize, migration.
3. **Test restore procedures regularly.** A backup you have never restored is not a backup.
4. **Encrypt volumes at rest.** Use CSI driver `parameters.encrypted: "true"` or cloud provider defaults.
5. **Use `ReadWriteOncePod` for databases.** Prevents accidental multi-attach that corrupts data.

---

## LLM Mistake Checklist

Before finalizing any storage-related manifest, verify each item:

- [ ] **StorageClass `reclaimPolicy`** is `Retain` for production -- not the default `Delete`.
- [ ] **`volumeBindingMode: WaitForFirstConsumer`** is set to avoid cross-zone volume/pod mismatch.
- [ ] **Access mode matches the CSI driver** -- do not request `ReadWriteMany` from block storage.
- [ ] **`allowVolumeExpansion: true`** is set on the StorageClass to allow future resizing.
- [ ] **`emptyDir` volumes have `sizeLimit`** set -- an unbounded emptyDir can evict all pods on the node.
- [ ] **`fsGroup`** is set in the pod security context so the non-root user can write to mounted volumes.
- [ ] **VolumeSnapshot** is taken before any destructive operation (PVC deletion, migration).
- [ ] **Deployment replicas match access mode** -- do not share one `ReadWriteOnce` PVC between replicas (use per-replica StatefulSet volumes or `ReadWriteMany`); a single-replica Deployment on an RWO volume needs `strategy: Recreate`.
