locals {
  secret_ids = toset([
    "wildlife-postgres-pass",
    "wildlife-rabbitmq-pass",
    "wildlife-rabbitmq-api-pass",
    "wildlife-rabbitmq-ai-pass",
    "wildlife-provisioning-token",
    "wildlife-ingestion-token",
  ])
}

# Only the secret containers are managed here. Values (versions) are added
# out of band so they never end up in Terraform state.
resource "google_secret_manager_secret" "secrets" {
  for_each  = local.secret_ids
  secret_id = each.value

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis["secretmanager.googleapis.com"]]
}

resource "google_secret_manager_secret_iam_member" "vm_accessor" {
  for_each  = google_secret_manager_secret.secrets
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = local.vm_sa_member
}
