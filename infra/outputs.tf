output "captures_bucket_name" {
  description = "captures bucket name"
  value       = google_storage_bucket.captures.name
}

output "vm_service_account_email" {
  description = "service account email"
  value       = google_service_account.vm.email
}

output "backups_bucket_name" {
  description = "backups bucket name"
  value       = google_storage_bucket.backups.name
}

output "vm_name" {
  description = "VM instance name"
  value       = google_compute_instance.wildlife.name
}

output "vm_private_ip" {
  description = "VM private IP in the wildlife subnet"
  value       = google_compute_instance.wildlife.network_interface[0].network_ip
}

output "secret_ids" {
  description = "Secret Manager secret IDs"
  value       = sort(keys(google_secret_manager_secret.secrets))
}
