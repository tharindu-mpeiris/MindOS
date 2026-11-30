terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

# ─────────────────────────────────────────────────────────────────────────────
# EKS via the upstream community module.
#
# Hand-rolling a control plane, OIDC provider, node groups and the addon
# lifecycle is a large amount of code that the community module already
# maintains correctly. Wrapping it keeps our surface to the decisions that are
# actually ours: node group shapes, IRSA roles, and the voice taint.
# ─────────────────────────────────────────────────────────────────────────────

module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 20.0"

  cluster_name    = var.name
  cluster_version = var.kubernetes_version

  vpc_id     = var.vpc_id
  subnet_ids = var.private_subnet_ids

  # The API server endpoint is private. Combined with the NetworkPolicy in
  # infra/k8s, this is what keeps an auth-less API off the public internet.
  cluster_endpoint_public_access  = var.public_endpoint
  cluster_endpoint_private_access = true

  # IRSA: pods assume IAM roles via the OIDC provider. No static AWS
  # credentials anywhere in the cluster.
  enable_irsa = true

  cluster_addons = {
    coredns                = { most_recent = true }
    kube-proxy             = { most_recent = true }
    vpc-cni                = { most_recent = true }
    aws-ebs-csi-driver     = { most_recent = true }
  }

  eks_managed_node_groups = {
    for name, cfg in var.node_groups : name => {
      instance_types = cfg.instance_types
      min_size       = cfg.min_size
      max_size       = cfg.max_size
      desired_size   = cfg.desired_size
      labels         = try(cfg.labels, {})
      taints         = try(cfg.taints, [])

      # Nodes are cattle: replace rather than patch in place.
      ami_type = "AL2023_x86_64_STANDARD"
    }
  }

  tags = var.tags
}
