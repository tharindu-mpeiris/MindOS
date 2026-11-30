# Infrastructure

```
infra/
├── k8s/                    Kubernetes manifests (workloads)
└── terraform/              AWS infrastructure
    ├── modules/            network, kms, eks, rds, elasticache, s3
    └── envs/{staging,prod} composition + tfvars
```

## ⚠️ Verification status

**None of the Terraform in this directory has been validated.** It was written
without a `terraform` binary available and without an AWS account, so it has
not been through `terraform init`, `validate`, `fmt`, or `plan`. Treat it as a
reviewed starting point, not as known-good code.

Before the first apply:

```bash
cd infra/terraform/envs/staging
terraform init
terraform fmt -recursive ../..
terraform validate
terraform plan -var-file=terraform.tfvars
```

Expect to fix things. Provider argument names drift between major versions, and
the `terraform-aws-modules/eks` wrapper in particular changes shape across
releases.

The Kubernetes manifests in `k8s/` **have** been YAML-parsed, but never applied
to a cluster — schema validity is unverified.

## Division of responsibility

Terraform owns **infrastructure**; Helm/manifests own **workloads**. Mixing them
means a manifest tweak requires a `terraform apply`, and rollbacks become slow
and risky exactly when you need them fast.

## The one control everything rests on

`apps/api` performs no authentication and no authorization — every request
resolves to the single local user. There is no credential to steal because there
is no credential.

That is legitimate for a self-hosted single-user system **only if the network
boundary is real**. Anyone who reaches port 4000 has full control of the
knowledge base, can execute every registered tool, and can read every stored
integration credential.

Two things enforce it, and both must hold:

1. `k8s/network-policy.yaml` — ingress restricted to `web` and `voice`, plus a
   `default-deny-ingress` (allow-lists only constrain pods they select), and an
   egress rule blocking RFC1918 and instance metadata.
2. `modules/eks` — `cluster_endpoint_public_access = false`.

**Verify from outside the VPC after every environment build.** This is the
production-readiness gate in
[docs/architecture/12-migration-and-readiness.md](../docs/architecture/12-migration-and-readiness.md).

## Decisions worth knowing

| Decision | Why |
|---|---|
| `db.r6g.xlarge` default | Sized for the pgvector HNSW index fitting in `shared_buffers`, not for row count. If it spills to disk, the p95 RAG budget goes, and with it the voice first-audio budget. |
| One NAT gateway per AZ | A single shared NAT is cheaper but makes egress a cross-AZ dependency. |
| Redis `maxmemory-policy = noeviction` | BullMQ jobs are not cache entries. Evicting under pressure silently drops queued work; `noeviction` fails loudly instead. |
| Separate `voice` node group, tainted | Voice workers are long-lived and session-bound. Isolation stops a general scale-in from evicting a pod with live calls. |
| S3 lifecycle expiry on recordings | The backstop. Never rely solely on an application retention job to delete the most sensitive data in the system. |
| `manage_master_user_password` | No database password in Terraform state or in a variable. |
| Per-environment state + DynamoDB lock | A `terraform apply` against dev must not be able to touch prod, and concurrent applies must not interleave. |

## Not yet written

- Helm chart (manifests in `k8s/` are raw, not templated per environment)
- Observability stack (Prometheus / Grafana / Loki / Jaeger deployments)
- `global/` — Route53, ACM, ECR, GitHub OIDC provider for CI
- IRSA roles for individual service accounts
