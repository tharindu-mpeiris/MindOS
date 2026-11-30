variable "name" { type = string }
variable "vpc_id" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "cluster_security_group_id" { type = string }
variable "kms_key_arn" { type = string }

variable "node_type" {
  type    = string
  default = "cache.r7g.large"
}

variable "multi_az" {
  type    = bool
  default = true
}

variable "transit_encryption" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}
