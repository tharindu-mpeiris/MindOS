output "cluster_name" {
  value = module.eks.cluster_name
}

output "cluster_endpoint" {
  value = module.eks.cluster_endpoint
}

output "node_security_group_id" {
  description = "Attached to nodes; RDS and ElastiCache allow ingress from this"
  value       = module.eks.node_security_group_id
}

output "oidc_provider_arn" {
  description = "For IRSA role trust policies"
  value       = module.eks.oidc_provider_arn
}
