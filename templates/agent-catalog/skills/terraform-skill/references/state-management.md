# State Management

> **Part of:** [terraform-skill](../SKILL.md)
> **Purpose:** Comprehensive state management patterns and best practices for Terraform/OpenTofu

This document provides detailed guidance on state management, from remote backend configuration to recovery strategies and multi-team isolation patterns.

---

## Table of Contents

1. [Remote State Configuration](#remote-state-configuration)
2. [State Locking](#state-locking)
3. [State Security](#state-security)
4. [State Migration](#state-migration)
5. [Multi-Team State Isolation](#multi-team-state-isolation)
6. [State Recovery & Troubleshooting](#state-recovery--troubleshooting)
7. [State Best Practices Summary](#state-best-practices-summary)
   - [Safe Destroy Protocol](#safe-destroy-protocol)

---

## Remote State Configuration

### Why Remote State?

**Never use local state in teams or production:**
- ❌ No locking → concurrent operations → state corruption
- ❌ No backup → accidental deletion → infrastructure loss
- ❌ No versioning → rollback impossible
- ❌ No collaboration → single point of failure
- ❌ Secrets in plaintext → security risk

**Use remote backends for:**
- ✅ Automatic state locking
- ✅ Encryption at rest and in transit
- ✅ State versioning and backup
- ✅ Team collaboration
- ✅ Audit logging

### Choosing a Remote Backend

| Backend | Use when |
|---------|----------|
| `s3` | AWS workloads, existing AWS state |
| `azurerm` | Azure workloads |
| `gcs` | GCP workloads |
| `cloud` / TF Cloud / HCP | hosted state, run management, policy enforcement |

Locking mechanism per backend: see [Backend Locking Support](#backend-locking-support) below.

### Cross-cloud equivalents

| Concern | AWS | Azure | GCP |
|---------|-----|-------|-----|
| Backend block | `backend "s3" { bucket, key, region, encrypt, use_lockfile }` | `backend "azurerm" { resource_group_name, storage_account_name, container_name, key }` | `backend "gcs" { bucket, prefix }` |
| Access control | IAM policy on bucket/role | RBAC role assignment on storage account/container | IAM binding on the bucket |
| Remote-state data source | `terraform_remote_state` (backend `s3`) | `terraform_remote_state` (backend `azurerm`) | `terraform_remote_state` (backend `gcs`) |

### Bootstrap parity

| Concern | AWS | Azure | GCP |
|---------|-----|-------|-----|
| Versioning | S3 bucket versioning | storage account / blob versioning | GCS object versioning |
| Encryption at rest | explicit: SSE / KMS (`aws_s3_bucket_server_side_encryption_configuration`) | default-on (SSE; optional CMK) | default-on (Google-managed; optional CMEK) |
| Public-access block | `aws_s3_bucket_public_access_block` | `allow_nested_items_to_be_public = false` + private container | uniform bucket-level access + public access prevention |
| Bootstrap auth | IAM / OIDC | RBAC / federated credentials | IAM / Workload Identity Federation |

### AWS S3 Backend (Recommended)

#### S3 with Native Lock-File (Terraform 1.10+, Recommended)

**Simplest setup - no DynamoDB required:**

```hcl
# backend.tf
terraform {
  backend "s3" {
    bucket       = "my-terraform-state"
    key          = "prod/vpc/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true  # Native S3 locking (Terraform 1.10+)
    
    # Optional but recommended
    kms_key_id = "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012"
  }
}
```

Tradeoffs vs DynamoDB locking: no separate table, no DynamoDB charges, state and locks co-located in one bucket.

#### S3 with DynamoDB Locking (Pre-1.10 or Legacy)

Use `dynamodb_table = "terraform-state-lock"` in the backend block instead of `use_lockfile`. The table needs a string hash key named exactly `LockID`; pay-per-request billing is enough.

**Migration note:** `dynamodb_table` is deprecated since Terraform 1.11 (`init` warns "Deprecated Parameter"). It still works. Migrate: set `use_lockfile = true` alongside `dynamodb_table` (both locks are taken), and remove `dynamodb_table` only after every client and pipeline uses `use_lockfile`.

For the state bucket itself (versioning, KMS key, public access block) see [Security & Compliance: Secure State Bucket](security-compliance.md#secure-state-bucket); enable versioning before the first state write and add `lifecycle { prevent_destroy = true }` to the bucket.

### Azure Storage Backend

```hcl
# backend.tf
terraform {
  backend "azurerm" {
    resource_group_name  = "terraform-state-rg"
    storage_account_name = "tfstatestorage"
    container_name       = "tfstate"
    key                  = "prod.terraform.tfstate"
    
    # Optional: Use service principal or managed identity
    use_azuread_auth = true
  }
}
```

**Backend setup** (bootstrap once: storage account with blob versioning, TLS 1.2 minimum, no public blobs, private container):

```hcl
# bootstrap/main.tf
resource "azurerm_resource_group" "terraform_state" {
  name     = "terraform-state-rg"
  location = "East US"
}

resource "azurerm_storage_account" "terraform_state" {
  name                     = "tfstatestorage"
  resource_group_name      = azurerm_resource_group.terraform_state.name
  location                 = azurerm_resource_group.terraform_state.location
  account_tier             = "Standard"
  account_replication_type = "GRS"  # Geo-redundant
  
  # Security settings
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
  
  blob_properties {
    versioning_enabled = true
  }
}

resource "azurerm_storage_container" "terraform_state" {
  name                  = "tfstate"
  storage_account_id    = azurerm_storage_account.terraform_state.id # azurerm 4.9+
  container_access_type = "private"
}
```

### Azure Subscriptions as State Boundaries

| Boundary | Use for | Tradeoff |
|----------|---------|----------|
| Subscription | environment split (prod / non-prod), RBAC scope | one state per subscription per environment; cross-subscription reads via `terraform_remote_state` |
| Resource group | one workload or component inside a subscription | inherits role assignments made at subscription scope |
| State file (`key`) | one root module per component per environment | smallest blast radius; more backends to wire |

```hcl
provider "azurerm" {
  features {}
  subscription_id = var.subscription_id # required on azurerm 4.0+ (or ARM_SUBSCRIPTION_ID)
}

provider "azurerm" {
  alias           = "connectivity" # second subscription in the same root
  features {}
  subscription_id = var.connectivity_subscription_id
}
```

- ✅ Set `subscription_id` explicitly per provider block; azurerm 4.0+ errors without it or `ARM_SUBSCRIPTION_ID`
- ❌ Relying on the active `az` CLI subscription (read since azurerm 4.60.0) in CI: the login context picks the target
- ✅ Encode subscription and environment in `key`: `<subscription>/<env>/<component>.tfstate`
- ✅ Backend `subscription_id` is only needed for access-key lookup or `lookup_blob_endpoint`; with `use_azuread_auth = true` omit it

### Google Cloud Storage Backend

```hcl
# backend.tf
terraform {
  backend "gcs" {
    bucket = "my-terraform-state"
    prefix = "prod/vpc"

    # For customer-managed encryption, configure the bucket itself with
    # `default_kms_key_name` (see bootstrap below) rather than the backend.
    # The backend's `encryption_key` attribute is for CSEK (a base64-encoded
    # 32-byte AES-256 key), NOT a Cloud KMS resource name.
  }
}
```

Bootstrap the bucket once with object versioning, uniform bucket-level access, public access prevention and, if required, a Cloud KMS `default_kms_key_name`.

### Terraform Cloud/Enterprise Backend

```hcl
# backend.tf
terraform {
  cloud {
    organization = "my-org"
    
    workspaces {
      name = "prod-infrastructure"
      # Or use tags for dynamic workspace selection
      # tags = ["prod", "networking"]
    }
  }
}

# Alternative: Terraform Enterprise with custom hostname
terraform {
  cloud {
    hostname     = "terraform.company.com"
    organization = "my-org"
    
    workspaces {
      name = "prod-infrastructure"
    }
  }
}
```

Terraform Cloud provides: built-in state management and locking, remote execution, Sentinel policy enforcement, cost estimation, private module registry, VCS integration — no backend infra to manage.

### Backend Configuration Best Practices

✅ **DO:**
- Use separate state files per logical component
- Enable versioning on state storage
- Use encryption at rest (KMS)
- Configure state locking
- Use separate backends per environment
- Store backend config in version control
- Use partial configuration for sensitive values

❌ **DON'T:**
- Use local state for teams or production
- Share state files across unrelated resources
- Hardcode credentials in backend config
- Disable versioning
- Skip encryption
- Use same state for all environments

**Partial backend configuration:**

```hcl
# backend.tf - No sensitive values
terraform {
  backend "s3" {
    bucket = "my-terraform-state"
    region = "us-east-1"
    # key, dynamodb_table specified via -backend-config
  }
}
```

```bash
# Pass sensitive config at init time
terraform init \
  -backend-config="key=prod/vpc/terraform.tfstate" \
  -backend-config="use_lockfile=true"

# Or use a file
terraform init -backend-config=backend-prod.hcl
```

---

## State Locking

### Backend Locking Support

| Backend | Locking | Lock Mechanism |
|---------|---------|----------------|
| **S3** (Terraform 1.10+) | ✅ Native | Lock files |
| **S3** (Pre-1.10) | ✅ With DynamoDB | DynamoDB table |
| **Azure Storage** | ✅ Native | Blob lease |
| **GCS** | ✅ Native | Lock object |
| **Terraform Cloud** | ✅ Native | Built-in |
| **Consul** | ✅ Native | Consul KV |
| **Postgres** | ✅ Native | Advisory locks |
| **Local** | ❌ None | N/A |

### Handling Lock Conflicts

#### Scenario 1: Lock Already Held

**Symptom:**
```
Error: Error acquiring the state lock

Lock Info:
  ID:        a1b2c3d4-e5f6-7890-abcd-ef1234567890
  Path:      bucket/prod/terraform.tfstate
  Operation: OperationTypeApply
  Who:       user@host
  Created:   2026-01-20 12:00:00.123456789 +0000 UTC
```

**Solutions:**

1. **Wait for operation to complete** (recommended)
   ```bash
   # Just wait - the other operation will release the lock
   ```

2. **Check if operation is actually running**
   ```bash
   # If user@host is accessible, check if terraform is running
   ssh user@host "ps aux | grep terraform"
   ```

3. **Force unlock if operation crashed** (DANGEROUS)
   ```bash
   # Only if you're CERTAIN the lock is stale
   terraform force-unlock a1b2c3d4-e5f6-7890-abcd-ef1234567890
   ```

#### Scenario 2: Stale Lock (Operation Crashed)

**When to force-unlock:**
- ✅ Process crashed/killed
- ✅ Network interruption
- ✅ CI/CD job terminated
- ✅ You verified no operation is running

**When NOT to force-unlock:**
- ❌ Just because you're impatient
- ❌ Without checking if operation is running
- ❌ In automation (should fail instead)

**Safe force-unlock workflow:**

```bash
# 1. Verify lock exists
terraform plan
# Note the Lock ID from error message

# 2. Check if operation is actually running
# - SSH to the host if accessible
# - Check CI/CD job status
# - Ask team members

# 3. Only if confirmed stale, force unlock
terraform force-unlock LOCK_ID

# 4. Document why you force-unlocked
git commit -m "Force-unlocked state after CI job termination"
```

### Lock Timeout

Every backend with locking: wait for the lock with `-lock-timeout`. The default, `0s`, fails at once.

```bash
terraform plan  -lock-timeout=5m -out=tfplan
terraform apply -lock-timeout=5m tfplan
```

- ❌ Never wrap `apply` in `timeout`: it kills an apply that already holds the lock and leaves resources tainted

### State Locking in CI/CD

**Prevent concurrent runs:**

```yaml
# GitHub Actions - Use concurrency control
concurrency:
  group: terraform-${{ github.ref }}
  cancel-in-progress: false  # Don't cancel, wait instead

jobs:
  terraform:
    runs-on: ubuntu-latest
    steps:
      - name: Terraform Apply
        run: terraform apply tfplan   # the reviewed plan artifact
```

**GitLab CI:**

```yaml
# .gitlab-ci.yml
terraform-apply:
  script:
    - terraform apply tfplan   # the reviewed plan artifact
  resource_group: terraform-prod  # Only one job at a time
```

---

## State Security

State holds resource attributes, variables and outputs, secrets included: encrypt it, require TLS, log access and limit who can read it. Encryption, bucket policy and secret handling: [Security & Compliance](security-compliance.md#state-file-security).

### Access Control Patterns

#### IAM Policy for S3 Backend (AWS)

**Minimal permissions:**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket"
      ],
      "Resource": "arn:aws:s3:::my-terraform-state"
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject"
      ],
      "Resource": "arn:aws:s3:::my-terraform-state/prod/*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "dynamodb:DescribeTable",
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:DeleteItem"
      ],
      "Resource": "arn:aws:dynamodb:us-east-1:*:table/terraform-state-lock"
    },
    {
      "Effect": "Allow",
      "Action": [
        "kms:DescribeKey",
        "kms:Decrypt",
        "kms:Encrypt",
        "kms:GenerateDataKey"
      ],
      "Resource": "arn:aws:kms:us-east-1:*:key/*"
    }
  ]
}
```

**Read-only policy (for auditing):**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket",
        "s3:GetObject"
      ],
      "Resource": [
        "arn:aws:s3:::my-terraform-state",
        "arn:aws:s3:::my-terraform-state/*"
      ]
    },
    {
      "Effect": "Allow",
      "Action": "kms:Decrypt",
      "Resource": "arn:aws:kms:us-east-1:*:key/*"
    }
  ]
}
```

## State Migration

### Migrating Between Backends

#### Local → S3 Migration

**Step 1: Set up S3 backend infrastructure**

```bash
# In bootstrap directory
terraform init
terraform apply
```

**Step 2: Add backend config to your Terraform code**

```hcl
# backend.tf - Add this file
terraform {
  backend "s3" {
    bucket         = "my-terraform-state"
    key            = "prod/vpc/terraform.tfstate"
    region         = "us-east-1"
    encrypt        = true
    dynamodb_table = "terraform-state-lock"
  }
}
```

**Step 3: Initialize with migration**

```bash
# Backup local state first
cp terraform.tfstate terraform.tfstate.backup

# Migrate to S3
terraform init -migrate-state

# Terraform will ask: "Do you want to copy existing state to the new backend?"
# Answer: yes

# Verify migration
terraform plan  # Should show no changes

# Verify state in S3
aws s3 ls s3://my-terraform-state/prod/vpc/
```

**Step 4: Clean up local state** (AFTER verifying S3 works)

```bash
# Remove local state files (only after the user has said yes)
rm terraform.tfstate*

# Commit backend config
git add backend.tf
git commit -m "Migrate state to S3 backend"
```

#### S3 → Terraform Cloud Migration

Run `terraform login`, replace the `backend "s3"` block with a `cloud {}` block, then `terraform init -migrate-state` and check `terraform state list`. Do not use `terraform workspace new` for this: CLI workspaces are a different concept. Keep the old S3 state for 30-90 days.

### State Refactoring with `terraform state mv`

**Use cases:**
- Renaming resources
- Moving resources between modules
- Reorganizing state structure
- Splitting monolithic state

#### Renaming a Resource

```bash
# Before: aws_instance.server
# After:  aws_instance.web_server

terraform state mv aws_instance.server aws_instance.web_server

# Update code to match
# In main.tf: resource "aws_instance" "web_server" { ... }

# Verify
terraform plan  # Should show no changes
```

#### Moving Resource to Module

```bash
# Before: aws_s3_bucket.logs (in root module)
# After:  module.logging.aws_s3_bucket.logs

# Step 1: Create module with resource
# Step 2: Move state
terraform state mv aws_s3_bucket.logs module.logging.aws_s3_bucket.logs

# Step 3: Remove old resource from root module
# Step 4: Add module call
# Step 5: Verify
terraform plan  # Should show no changes
```

#### Moving Resource Between Modules

```bash
# Move from module.old to module.new
terraform state mv \
  module.old.aws_instance.app \
  module.new.aws_instance.app
```

#### Moving Resource to Different State File

**Scenario:** Splitting state into separate files

**Note:** `terraform state mv` only works within the same state file. To move resources between different state files, use the approach below.

**Recommended approach: Use `terraform state rm` and `import`**

```bash
# In source state - remove resource
terraform state rm aws_rds_cluster.main

# In destination state - import resource
terraform import aws_rds_cluster.main cluster-identifier
```

### State Push/Pull Operations

**Pull state (download):**

```bash
# View current state
terraform state pull

# Save to file
terraform state pull > terraform.tfstate.backup

# View specific resource
terraform state show aws_instance.web
```

**Push state (upload):**

```bash
# Restore from backup (add -force if remote serial is higher; check lineage first)
terraform state push terraform.tfstate.backup

# DANGEROUS: Overwrites remote state
# Only use for disaster recovery
```

**When to use push/pull:**
- ✅ Creating backups
- ✅ Disaster recovery
- ✅ Debugging state issues
- ✅ Manual state surgery (advanced)
- ❌ Regular operations (use terraform commands)
- ❌ Concurrent team access

### State Backups

Turn on object versioning on the state storage, and take a copy before state surgery: `terraform state pull > backup-$(date +%Y%m%d-%H%M%S).tfstate`. The copy holds secrets in cleartext: keep it out of git and delete it when done. Restore steps: [Recovering from State Corruption](#recovering-from-state-corruption).

### Provider Removal

Terraform calls the provider plugin's `Destroy` RPC during apply. Keep the provider installed until every resource for that provider is destroyed or removed from state.

| Goal | Use | Tradeoff |
|------|-----|----------|
| Remove provider and destroy the real resource | Two-phase removal (default) | Safe; requires `apply` |
| Remove provider and keep the real resource | `removed` block (Terraform 1.7+, OpenTofu 1.7+) | Declarative; real resource stays but becomes unmanaged |
| Remove from state manually | `terraform state rm <addr>` | Orphans the real resource; use only when intentionally abandoning |

**Two-phase removal**

1. **Phase 1 — destroy resources, keep provider:** Delete resource blocks from config (or mark for destruction). Keep the `provider` block and `required_providers` entry. Run `terraform plan` and confirm target resources show `destroy`. Run `terraform apply`. Run `terraform state list` and verify no resources remain for that provider.
2. **Phase 2 — remove provider:** Remove the `provider` block and the `required_providers` entry. Run `terraform init`. Run `terraform plan` and expect no changes and no errors.

**`removed` block**

```hcl
removed {
  from = vault_policy.ops

  lifecycle {
    destroy = false
  }
}
```

**Rules**

- ❌ Remove the provider block first: plan cannot resolve the resource type → hard error.
- ✅ Same rule applies to provider aliases and multi-provider modules.
- ✅ Plain `terraform init` after removal; `-upgrade` is for bumping existing providers, not required here.

---

## Multi-Team State Isolation

### State Organization Patterns

| Pattern | Layout | Trade-off |
|---------|--------|-----------|
| Per environment | `prod/networking/`, `staging/networking/` | clear isolation and IAM per environment; code must be kept in step |
| Per team/component | `networking-team/prod-vpc/` | clear ownership; cross-team dependencies need data sharing |
| Hybrid (recommended for most) | `prod/01-networking/`, `prod/02-platform/` | isolation by environment and component; numbers show the order |

Sharing values across states: see [Module Patterns: terraform_remote_state](module-patterns.md#3-use-terraform_remote_state-sparingly--only-at-true-ownership-boundaries). Cloud-native stores (such as SSM Parameter Store) are an alternative with finer access control.

### When to Split vs Combine State

#### Split State When:

✅ **Different lifecycles:**
- VPC (rarely changes) vs EC2 instances (frequently updated)

✅ **Different teams own components:**
- Networking team manages VPC
- Platform team manages Kubernetes
- App teams manage applications

✅ **Different risk profiles:**
- Critical infrastructure vs experimental features

✅ **Large state files:**
- State operations becoming slow (>1000 resources — rough heuristic, depends on provider refresh time)

✅ **Independent deployment cadence:**
- Database needs weekly updates
- Application needs daily updates

#### Combine State When:

✅ **Tightly coupled resources:**
- EC2 instance + EBS volume + ENI

✅ **Same lifecycle:**
- All resources created/destroyed together

✅ **Simple, small project:**
- < 100 resources
- Single team ownership

✅ **Resources reference each other frequently:**
- Security groups that reference each other

## State Recovery & Troubleshooting

### Recovering from State Corruption

#### Scenario 1: State File Corrupted

**Symptoms:**
```
Error: state snapshot was created by Terraform v1.8.0,
       which is newer than current v1.6.0
```

**Solutions:**

**A) Restore from backup:**

```bash
# S3 versioning
aws s3api list-object-versions \
  --bucket my-terraform-state \
  --prefix prod/terraform.tfstate

aws s3api get-object \
  --bucket my-terraform-state \
  --key prod/terraform.tfstate \
  --version-id PREVIOUS_VERSION \
  terraform.tfstate.restored

# Back up current state and confirm lineage matches before overwriting
terraform state pull > pre-restore-backup.tfstate
old=$(jq -er .lineage terraform.tfstate.restored) && cur=$(jq -er .lineage pre-restore-backup.tfstate) \
  && [ "$old" = "$cur" ] || { echo "lineage mismatch or unreadable state"; exit 1; }

# -force required: the restored version has a lower serial than remote
terraform state push -force terraform.tfstate.restored
```

**B) Upgrade Terraform:**

```bash
# Download newer version
tfenv install 1.8.0
tfenv use 1.8.0

# Verify
terraform version
```

#### Scenario 2: State Completely Lost

**If no backup exists:**

1. **Recreate state from existing infrastructure:**

```bash
# List all resources to import
# (You'll need to know what was managed)

# Import resources one by one
terraform import aws_vpc.main vpc-12345678
terraform import aws_subnet.private[0] subnet-abcd1234
terraform import aws_subnet.private[1] subnet-efgh5678
# ... continue for all resources ...

# Verify
terraform plan  # Should eventually show no changes
```

2. **Use import blocks (Terraform 1.5+):**

```hcl
# import.tf
import {
  to = aws_vpc.main
  id = "vpc-12345678"
}

import {
  to = aws_subnet.private[0]
  id = "subnet-abcd1234"
}
```

```bash
terraform plan -generate-config-out=generated.tf
# Review generated.tf and merge with existing config
terraform apply
```

### State Refresh and Reconciliation

**State drift:** State doesn't match reality

**Detect drift:**

```bash
# Terraform 0.15.4+
terraform plan -refresh-only

# Shows what's changed in infrastructure vs state
```

**Reconcile drift:**

```bash
# Update state to match reality (no infrastructure changes)
terraform apply -refresh-only

# Or during regular plan/apply
terraform plan   # Includes refresh
terraform apply  # Updates state
```

**Common drift causes:**
- Manual changes in AWS console
- Changes by other tools (aws cli, CDK)
- Resource deletion outside Terraform
- Provider API changes

**Prevent drift:**
- ✅ Use CloudTrail to monitor manual changes
- ✅ Implement policy to block manual changes
- ✅ Use drift detection tools (Terraform Cloud drift detection, driftctl)
- ✅ Regular `terraform plan` in CI/CD
- ✅ Enable termination protection on critical resources

### Import for State Recovery

**When to use import:**
- Resources created manually, now want Terraform to manage
- Recovering from state loss
- Adopting existing infrastructure
- Migrating from other IaC tools

**Import workflow:**

**1. Write resource configuration:**

```hcl
# main.tf
resource "aws_instance" "web" {
  ami           = "ami-12345678"
  instance_type = "t3.micro"
  # ... other attributes ...
}
```

**2. Import existing resource:**

```bash
# Find resource ID
aws ec2 describe-instances --filters "Name=tag:Name,Values=web-server"

# Import
terraform import aws_instance.web i-1234567890abcdef0
```

**3. Reconcile configuration:**

```bash
# Plan will show attributes that don't match
terraform plan

# Update main.tf to match actual resource
# Or update resource to match main.tf
```

**4. Verify:**

```bash
terraform plan  # Should show no changes
```

**Terraform 1.5+ import blocks:**

```hcl
# Generate configuration from imports
import {
  to = aws_instance.web
  id = "i-1234567890abcdef0"
}

import {
  to = aws_security_group.web
  id = "sg-0123456789abcdef"
}
```

```bash
# Generate configuration
terraform plan -generate-config-out=imported.tf

# Review and merge
terraform apply
```

---

## State Best Practices Summary

### Safe Destroy Protocol

A targeted destroy can cascade far beyond its targets via implicit dependencies. Always follow this sequence:

1. Run `terraform plan -destroy [-target=...]` - never skip straight to destroy
2. Read **every** resource under "will be destroyed", not just the targeted ones
3. ⚠️ Watch for `for_each` resources fed by a local that references a targeted resource - all instances become implicit dependents (e.g. targeting an `aws_eip` that is referenced in a `locals {}` block used by a `for_each` record resource will destroy **all** those records)
4. Get explicit user confirmation of the full list before proceeding
5. ❌ Never use `-auto-approve` on destroy in production

### LLM Mistake Checklist — State Management

Common model mistakes to correct before returning state-related recommendations:

- recommends local state in team/production contexts
- proposes one monolithic root state for "convenience"
- suggests `rm .terraform.tfstate.lock.info` or `force-unlock` without investigating why the lock exists
- edits `terraform.tfstate` manually instead of using `terraform state mv/rm/import`
- commits `*.tfstate` to git
- mixes prod and non-prod in the same backend key
- recommends workspace-only isolation as a substitute for backend-level IAM separation
- writes DynamoDB-lock configuration on Terraform 1.10+ instead of using `use_lockfile = true` on the S3 backend
- runs `terraform destroy -auto-approve` or skips `plan -destroy` before a targeted destroy - missing implicit dependents pulled in via shared locals
- reads via `terraform_remote_state` within a single team's stack instead of using module outputs (see [module-patterns.md](module-patterns.md#3-use-terraform_remote_state-sparingly--only-at-true-ownership-boundaries))
- omits the rollback/recovery note for destructive state operations

_Changed from the original: see LICENSE.txt._
