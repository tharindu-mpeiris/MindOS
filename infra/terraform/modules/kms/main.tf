terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

# Single CMK for RDS, ElastiCache, S3 and Secrets Manager. Rotation is
# automatic; `Credential.keyId` in the database records which key version
# encrypted each row so re-encryption can happen lazily rather than as a
# stop-the-world migration.
resource "aws_kms_key" "main" {
  description             = "${var.name} data encryption"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  tags                    = var.tags
}

resource "aws_kms_alias" "main" {
  name          = "alias/${var.name}"
  target_key_id = aws_kms_key.main.key_id
}
