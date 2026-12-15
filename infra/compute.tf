resource "google_compute_instance" "wildlife" {
  name                      = "wildlife-vm"
  machine_type              = "e2-standard-2"
  zone                      = var.zone
  tags                      = [local.vm_network_tag]
  allow_stopping_for_update = true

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
