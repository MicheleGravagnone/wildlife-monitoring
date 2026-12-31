variable "project_id" {
  type        = string
  description = "project id for the wildlife project"
}

variable "region" {
  type        = string
  description = "region for the wildlife project"
}

variable "zone" {
  type        = string
  description = "zone for the wildlife project"
}

variable "captures_bucket_name" {
  type        = string
  description = "bucket name for captures in the wildlife project"
}

variable "backups_bucket_name" {
  type        = string
  description = "bucket name for Postgres backups in the wildlife project"
}

variable "domain_name" {
  type        = string
  description = "public domain name served by the load balancer"
}

variable "github_repository" {
  type        = string
  description = "owner/name of the GitHub repository allowed to deploy, case-sensitive"
  default     = "MicheleGravagnone/wildlife-monitoring"
}
