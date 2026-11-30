variable "environment" {
  type    = string
  default = "prod"
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "availability_zones" {
  type    = list(string)
  default = ["us-east-1a", "us-east-1b", "us-east-1c"]
}

variable "kubernetes_version" {
  type    = string
  default = "1.30"
}

variable "db_instance_class" {
  type    = string
  default = "db.r6g.xlarge"
}

variable "db_allocated_storage" {
  type    = number
  default = 200
}

variable "redis_node_type" {
  type    = string
  default = "cache.r7g.large"
}

variable "recording_retention_days" {
  type        = number
  default     = 30
  description = "Lifecycle expiry for call recordings"
}
