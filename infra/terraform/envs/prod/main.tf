# ─────────────────────────────────────────────────────────────────────────────
# Production composition.
#
# Terraform owns INFRASTRUCTURE only. Kubernetes workloads live in
# infra/k8s (and Helm) — mixing them means a manifest tweak requires a
# `terraform apply`, and rollbacks become slow and risky exactly when you need
# them to be fast.
#
# Environments differ only in terraform.tfvars. If they diverge structurally,
# staging stops predicting prod, which is the entire point of having it.
# ─────────────────────────────────────────────────────────────────────────────

locals {
  name = "mindos-${var.environment}"
  tags = {
    Project     = "mindos"
    Environment = var.environment
  }
}

module "network" {
  source = "../../modules/network"

  name               = local.name
  cidr               = var.vpc_cidr
  availability_zones = var.availability_zones
  region             = var.region
  tags               = local.tags
}

module "kms" {
  source = "../../modules/kms"

  name = local.name
  tags = local.tags
}

module "eks" {
  source = "../../modules/eks"

  name               = local.name
  kubernetes_version = var.kubernetes_version
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids

  node_groups = {
    # General workloads: api, web, ai, worker.
    general = {
      instance_types = ["m6i.large"]
      min_size       = 2
      max_size       = 10
      desired_size   = 3
    }
    # Voice workers are long-lived and session-bound. Isolating them stops a
    # scale-in of general workloads from evicting a pod with live calls, and
    # lets the 15-minute drain apply only where it is needed.
    voice = {
      instance_types = ["c6i.xlarge"]
      min_size       = 1
      max_size       = 20
      desired_size   = 2
      labels         = { workload = "voice" }
      taints = [{
        key    = "workload"
        value  = "voice"
        effect = "NO_SCHEDULE"
      }]
    }
  }

  tags = local.tags
}

module "rds" {
  source = "../../modules/rds"

  name                      = local.name
  vpc_id                    = module.network.vpc_id
  private_subnet_ids        = module.network.private_subnet_ids
  cluster_security_group_id = module.eks.node_security_group_id
  kms_key_arn               = module.kms.key_arn

  instance_class        = var.db_instance_class
  allocated_storage     = var.db_allocated_storage
  multi_az              = true
  backup_retention_days = 7
  deletion_protection   = true

  tags = local.tags
}

module "elasticache" {
  source = "../../modules/elasticache"

  name                      = local.name
  vpc_id                    = module.network.vpc_id
  private_subnet_ids        = module.network.private_subnet_ids
  cluster_security_group_id = module.eks.node_security_group_id
  kms_key_arn               = module.kms.key_arn

  node_type          = var.redis_node_type
  multi_az           = true
  transit_encryption = true

  tags = local.tags
}

module "storage" {
  source = "../../modules/s3"

  name        = local.name
  kms_key_arn = module.kms.key_arn

  # Call recordings are the highest-sensitivity data in the system. The
  # lifecycle rule is the backstop that guarantees expiry even if the
  # application-side retention job never runs.
  recording_retention_days = var.recording_retention_days

  tags = local.tags
}
