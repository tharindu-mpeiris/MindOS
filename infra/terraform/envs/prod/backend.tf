terraform {
  required_version = ">= 1.9"

  # One state file per environment, never shared. A `terraform apply` against
  # dev must not be able to touch prod — separate keys plus separate IAM roles
  # are what make that structurally impossible rather than merely discouraged.
  backend "s3" {
    bucket = "mindos-tfstate"
    key    = "envs/prod/terraform.tfstate"
    region = "us-east-1"

    # State locking. Without it, two concurrent applies can interleave and
    # corrupt state — recovering from that is far worse than waiting.
    dynamodb_table = "mindos-tflock"
    encrypt        = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = "mindos"
      Environment = "prod"
      ManagedBy   = "terraform"
    }
  }
}
