variable "name" { type = string }
variable "cidr" { type = string }
variable "availability_zones" { type = list(string) }

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "tags" {
  type    = map(string)
  default = {}
}
