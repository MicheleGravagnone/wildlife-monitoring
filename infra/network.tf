locals {
  vm_network_tag = "wildlife-web"
}

resource "google_compute_network" "wildlife" {
  name                    = "wildlife-vpc"
  auto_create_subnetworks = false

  depends_on = [google_project_service.apis["compute.googleapis.com"]]
}

resource "google_compute_subnetwork" "wildlife" {
  name                     = "wildlife-subnet"
  region                   = var.region
  ip_cidr_range            = "10.10.0.0/24"
  network                  = google_compute_network.wildlife.id
  private_ip_google_access = true
}

# SSH only through Identity-Aware Proxy (Google's IAP range)
resource "google_compute_firewall" "allow_iap_ssh" {
  name          = "wildlife-allow-iap-ssh"
  network       = google_compute_network.wildlife.id
  direction     = "INGRESS"
  source_ranges = ["35.235.240.0/20"]
  target_tags   = [local.vm_network_tag]

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
}

# HTTP only from Google load balancer / health-check ranges
resource "google_compute_firewall" "allow_lb_http" {
  name          = "wildlife-allow-lb-http"
  network       = google_compute_network.wildlife.id
  direction     = "INGRESS"
  source_ranges = ["130.211.0.0/22", "35.191.0.0/16"]
  target_tags   = [local.vm_network_tag]

  allow {
    protocol = "tcp"
    ports    = ["80"]
  }
}

# The VM has no public IP, Cloud NAT gives it outbound internet access
resource "google_compute_router" "nat" {
  name    = "wildlife-router"
  region  = var.region
  network = google_compute_network.wildlife.id
}

resource "google_compute_router_nat" "nat" {
  name                               = "wildlife-nat"
  router                             = google_compute_router.nat.name
  region                             = google_compute_router.nat.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"

  subnetwork {
    name                    = google_compute_subnetwork.wildlife.id
    source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
  }
}
