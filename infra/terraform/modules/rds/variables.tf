variable "name" {
  type        = string
  description = "Instance identifier, e.g. mindos-prod"
}

variable "vpc_id" {
  type = string
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnets; the database is never publicly routable"
}

variable "cluster_security_group_id" {
  type        = string
  description = "EKS node security group allowed to reach Postgres"
}

variable "kms_key_arn" {
  type = string
}

variable "instance_class" {
  type = string
  # r6g: memory-optimised. The HNSW index needs to sit in shared_buffers, so
  # memory matters far more than vCPU here.
  default     = "db.r6g.xlarge"
  description = "Size for the vector index, not for row count"
}

variable "allocated_storage" {
  type    = number
  default = 100
}

variable "multi_az" {
  type    = bool
  default = true
}

variable "backup_retention_days" {
  type    = number
  default = 7
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}
