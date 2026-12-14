output "captures_bucket_name" {
  description = "captures bucket name"
  value       = google_storage_bucket.captures.name
}

output "vm_service_account_email" {
  description = "service account email"
  value       = google_service_account.vm.email
}
