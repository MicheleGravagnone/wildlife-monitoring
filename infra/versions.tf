terraform {
  required_version = "~> 1.10"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
  backend "gcs" {
    bucket = "trop-wildlife-monitor-tfstate"
    prefix = "wildlife-monitor/prod"
  }
}
