locals {
  vm_sa_member = "serviceAccount:${google_service_account.vm.email}"
}

resource "google_service_account" "vm" {
  depends_on   = [google_project_service.apis]
  account_id   = "wildlife-vm"
  display_name = "wildlife-vm"
}

resource "google_storage_bucket_iam_member" "vm_captures_object_user" {
  bucket = google_storage_bucket.captures.name
  role   = "roles/storage.objectUser"
  member = local.vm_sa_member
}

resource "google_service_account_iam_member" "vm_self_token_creator" {
  service_account_id = google_service_account.vm.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = local.vm_sa_member
}

resource "google_storage_bucket_iam_member" "vm_backups_object_creator" {
  bucket = google_storage_bucket.backups.name
  role   = "roles/storage.objectCreator"
  member = local.vm_sa_member
}
