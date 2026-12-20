resource "google_compute_instance" "wildlife" {
  name                      = "wildlife-vm"
  machine_type              = "e2-standard-2"
  zone                      = var.zone
  tags                      = [local.vm_network_tag]
  allow_stopping_for_update = true

  # SSH access is granted by IAM roles (roles/compute.osLogin) instead of keys in metadata
  metadata = {
    enable-oslogin = "TRUE"
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  boot_disk {
    initialize_params {
      image = "debian-cloud/debian-12"
      size  = 50
      type  = "pd-balanced"
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.wildlife.id
    # No access_config block, the VM gets no public IP
  }

  service_account {
    email  = google_service_account.vm.email
    scopes = ["cloud-platform"]
  }
}
