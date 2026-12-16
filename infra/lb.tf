resource "google_compute_global_address" "lb" {
  name = "wildlife-lb-ip"

  depends_on = [google_project_service.apis["compute.googleapis.com"]]
}

# --- Backend pool -----------------------------------------------------------

resource "google_compute_instance_group" "wildlife" {
  name      = "wildlife-ig"
  zone      = var.zone
  instances = [google_compute_instance.wildlife.self_link]

  named_port {
    name = "http"
    port = 80
  }
}

resource "google_compute_health_check" "wildlife" {
  name                = "wildlife-hc"
  check_interval_sec  = 15
  timeout_sec         = 5
  healthy_threshold   = 2
  unhealthy_threshold = 3

  http_health_check {
    port         = 80
    request_path = "/api/v1/health"
  }

  depends_on = [google_project_service.apis["compute.googleapis.com"]]
}

resource "google_compute_backend_service" "wildlife" {
  name                  = "wildlife-backend"
  protocol              = "HTTP"
  port_name             = "http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  timeout_sec           = 3600
  health_checks         = [google_compute_health_check.wildlife.id]

  custom_request_headers = ["X-Client-IP: {client_ip_address}"]

  backend {
    group = google_compute_instance_group.wildlife.id
  }
}

# --- HTTPS (:443) -----------------------------------------------------------

resource "google_compute_managed_ssl_certificate" "wildlife" {
  name = "wildlife-cert"

  managed {
    domains = [var.domain_name]
  }

  depends_on = [google_project_service.apis["compute.googleapis.com"]]
}

resource "google_compute_url_map" "https" {
  name            = "wildlife-https-map"
  default_service = google_compute_backend_service.wildlife.id
}

resource "google_compute_target_https_proxy" "wildlife" {
  name             = "wildlife-https-proxy"
  url_map          = google_compute_url_map.https.id
  ssl_certificates = [google_compute_managed_ssl_certificate.wildlife.id]
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "wildlife-https-rule"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "443"
  ip_address            = google_compute_global_address.lb.id
  target                = google_compute_target_https_proxy.wildlife.id
}

# --- HTTP (:80) -> HTTPS redirect ------------------------------------------

resource "google_compute_url_map" "http_redirect" {
  name = "wildlife-http-redirect-map"

  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }

  depends_on = [google_project_service.apis["compute.googleapis.com"]]
}

resource "google_compute_target_http_proxy" "redirect" {
  name    = "wildlife-http-proxy"
  url_map = google_compute_url_map.http_redirect.id
}

resource "google_compute_global_forwarding_rule" "http" {
  name                  = "wildlife-http-rule"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "80"
  ip_address            = google_compute_global_address.lb.id
  target                = google_compute_target_http_proxy.redirect.id
}
