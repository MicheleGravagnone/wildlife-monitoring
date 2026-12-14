resource "google_storage_bucket" "captures" {
  name                        = var.captures_bucket_name
  location                    = var.region
  force_destroy               = false
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}
