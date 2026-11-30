# Production. Structurally identical to staging — only these values differ.
environment              = "prod"
region                   = "us-east-1"
vpc_cidr                 = "10.0.0.0/16"
availability_zones       = ["us-east-1a", "us-east-1b", "us-east-1c"]
kubernetes_version       = "1.30"
db_instance_class        = "db.r6g.xlarge"
db_allocated_storage     = 200
redis_node_type          = "cache.r7g.large"
recording_retention_days = 30
