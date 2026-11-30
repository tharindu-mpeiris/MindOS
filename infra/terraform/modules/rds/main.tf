terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

# ─────────────────────────────────────────────────────────────────────────────
# PostgreSQL 16 + pgvector.
#
# Sizing is driven by the HNSW index, not by row count. The index must fit in
# shared_buffers or every retrieval hits disk and the p95 RAG budget (150ms,
# docs/architecture/11-standards.md) is blown — which in turn blows the voice
# first-audio budget, because retrieval sits on the turn's critical path.
# ─────────────────────────────────────────────────────────────────────────────

resource "aws_db_parameter_group" "main" {
  name_prefix = "${var.name}-pg16-"
  family      = "postgres16"

  parameter {
    name  = "shared_buffers"
    value = "{DBInstanceClassMemory/4096}" # ~25% of instance memory, in 8kB pages
    apply_method = "pending-reboot"
  }

  parameter {
    name         = "maintenance_work_mem"
    value        = "2097152" # 2GB — HNSW index builds are memory-hungry
    apply_method = "pending-reboot"
  }

  parameter {
    name  = "effective_cache_size"
    value = "{DBInstanceClassMemory*3/4096}"
  }

  # pgvector must be preloaded for some operations; pg_stat_statements is how
  # you find the slow query when retrieval latency regresses.
  parameter {
    name         = "shared_preload_libraries"
    value        = "pg_stat_statements"
    apply_method = "pending-reboot"
  }

  # Anything slower than the RAG budget is worth seeing in the logs.
  parameter {
    name  = "log_min_duration_statement"
    value = "150"
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_subnet_group" "main" {
  name       = "${var.name}-db"
  subnet_ids = var.private_subnet_ids
  tags       = var.tags
}

resource "aws_security_group" "db" {
  name_prefix = "${var.name}-db-"
  vpc_id      = var.vpc_id
  description = "Postgres access from the EKS node group only"

  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [var.cluster_security_group_id]
    description     = "Postgres from cluster"
  }

  # No egress rules: the database initiates nothing.

  tags = var.tags

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_instance" "main" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = "16.4"
  instance_class = var.instance_class

  allocated_storage     = var.allocated_storage
  max_allocated_storage = var.allocated_storage * 4 # autoscale headroom
  storage_type          = "gp3"
  storage_encrypted     = true
  kms_key_id            = var.kms_key_arn

  db_name  = "mindos"
  username = "mindos"
  # Managed rotation — no password in state or in a variable.
  manage_master_user_password   = true
  master_user_secret_kms_key_id = var.kms_key_arn

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  parameter_group_name   = aws_db_parameter_group.main.name

  multi_az = var.multi_az

  backup_retention_period = var.backup_retention_days
  backup_window           = "03:00-04:00"
  maintenance_window       = "sun:04:00-sun:05:00"
  # PITR. Configuring it is not the same as being able to restore — rehearse
  # the restore before you need it (see the readiness checklist).
  copy_tags_to_snapshot = true

  performance_insights_enabled = true
  enabled_cloudwatch_logs_exports = ["postgresql"]

  auto_minor_version_upgrade = true
  deletion_protection        = var.deletion_protection
  skip_final_snapshot        = !var.deletion_protection
  final_snapshot_identifier  = var.deletion_protection ? "${var.name}-final" : null

  tags = var.tags
}
