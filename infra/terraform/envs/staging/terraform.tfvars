# Staging. Same modules and same structure as prod, smaller instances.
# Keeping the structure identical is what makes staging predictive.
environment              = "staging"
region                   = "us-east-1"
vpc_cidr                 = "10.1.0.0/16"
availability_zones       = ["us-east-1a", "us-east-1b"]
kubernetes_version       = "1.30"
db_instance_class        = "db.r6g.large"
db_allocated_storage     = 50
redis_node_type          = "cache.t4g.medium"
recording_retention_days = 7
