# Lets the GitHub Actions deploy job sign in without a stored key, and reach the VM over IAP

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"

  depends_on = [google_project_service.apis]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"

  attribute_mapping = {
    "google.subject" = "assertion.sub"
    # Both claims in one attribute, so a binding can require them together. A job
    # outside an environment has no `environment` claim and can't sign in at all
    "attribute.repository_environment" = "assertion.repository + ':' + assertion.environment"
  }
  # Without this, any repository on GitHub could present a token
  attribute_condition = "assertion.repository == '${var.github_repository}'"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account" "deploy" {
  depends_on   = [google_project_service.apis]
  account_id   = "wildlife-deploy"
  display_name = "GitHub Actions deploy"
}

# Only jobs of this repository that run in the `production` environment
resource "google_service_account_iam_member" "deploy_from_github" {
  service_account_id = google_service_account.deploy.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository_environment/${var.github_repository}:production"
}

locals {
  deploy_sa_member = "serviceAccount:${google_service_account.deploy.email}"
}

# Read the instance and project metadata, which `gcloud compute ssh` needs
resource "google_project_iam_member" "deploy_compute_viewer" {
  project = var.project_id
  role    = "roles/compute.viewer"
  member  = local.deploy_sa_member
}

resource "google_iap_tunnel_instance_iam_member" "deploy" {
  zone     = var.zone
  instance = google_compute_instance.wildlife.name
  role     = "roles/iap.tunnelResourceAccessor"
  member   = local.deploy_sa_member
}

# OS Login with sudo: the deploy script runs Docker as root
resource "google_compute_instance_iam_member" "deploy_os_admin_login" {
  zone          = var.zone
  instance_name = google_compute_instance.wildlife.name
  role          = "roles/compute.osAdminLogin"
  member        = local.deploy_sa_member
}

# OS Login requires this to open a session on a VM that runs as a service account
resource "google_service_account_iam_member" "deploy_uses_vm_sa" {
  service_account_id = google_service_account.vm.name
  role               = "roles/iam.serviceAccountUser"
  member             = local.deploy_sa_member
}
