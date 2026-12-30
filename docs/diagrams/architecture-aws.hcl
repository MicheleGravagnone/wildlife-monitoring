diagram {
  title  = "Wildlife Monitor deployed on AWS"
  footer = "Solid arrows: runtime traffic. Dashed: deploy-time and outbound access."
  rows   = [["clients", "aws"]]
  edges = [
    "esp32 -> alb : HTTPS",
    "browser -> alb : HTTPS",
    "alb -> nginx : HTTP :80",
    "nginx -> api",
    "api -> db : SQL",
    "db -> backup : pg_dump",
    "api -> q_raw : publish",
    "q_raw -> ai : consume",
    "ai -> q_det : publish",
    "q_det -> api : consume",
    "api -> captures : upload JPEG",
    "ai -> captures : read",
    "backup -> backups : upload",
    "ec2 --> params : fetch at deploy",
    "ec2 --> nat : outbound",
    "alloy -> loki",
    "loki -> grafana",
    "prometheus -> grafana",
  ]
}

group "clients" {
  frameless = true
  rows      = [["esp32"], ["browser"]]
  node "esp32" {
    title = "ESP32"
    sub   = "camera · PIR"
    type  = "device"
  }
  node "browser" {
    title = "Browser"
    sub   = "React web app"
    type  = "web"
  }
}

group "aws" {
  icon = "aws-account"
  label = "AWS account"
  type  = "cloud"
  rows  = [["vpc", "services"]]

  group "vpc" {
    icon = "aws-virtual-private-cloud-vpc"
    label = "VPC · S3 gateway endpoint"
    type  = "cloud"
    rows  = [["public", "private"]]

    group "public" {
      icon = "aws-public-subnet"
      label = "Public subnets · 2 AZs"
      rows  = [["alb"], ["nat"]]
      node "alb" {
        icon = "aws-elastic-load-balancing-application-load-balancer"
        title = "Application Load Balancer"
        sub   = ["ACM certificate", "TLS 1.2+ · HSTS", "adds X-Forwarded-For"]
        type  = "lb"
        kind  = "card"
      }
      node "nat" {
        icon = "aws-vpc-nat-gateway"
        title = "NAT Gateway"
        sub   = "image pulls · APIs"
        type  = "gateway"
      }
    }

    group "private" {
      icon = "aws-private-subnet"
      label = "Private subnet"
      rows  = [["ec2"]]

      group "ec2" {
        icon = "aws-ec2"
        label = "EC2 t3.large · Docker Compose · IAM instance role"
        type  = "server"
        rows = [
          [".", ".", "backup"],
          ["nginx", "api", "db"],
          ["obs", "rabbit", "ai"],
        ]

        node "nginx" {
          title = "nginx"
          sub   = "SPA + proxy"
        }
        node "api" {
          title = "NestJS API"
          sub   = "auth · validation"
        }
        node "db" {
          title = "PostgreSQL 17"
          sub   = "detections · users"
        }
        node "backup" {
          title = "Backup timer"
          sub   = "systemd · every 6 h"
          type  = "cron"
        }
        node "ai" {
          title = "AI service"
          sub   = "SpeciesNet"
          type  = "ai"
        }

        group "rabbit" {
          label = "RabbitMQ"
          icon  = "rabbitmq"
          tab   = "bottom"
          rows  = [["q_raw"], ["q_det"], ["dlq"]]
          node "q_raw" {
            title = "captures.raw"
            type  = "queue"
            kind  = "pill"
          }
          node "q_det" {
            title = "detections.classified"
            type  = "queue"
            kind  = "pill"
          }
          node "dlq" {
            title = "dead-letter queues"
            type  = "queue"
            kind  = "pill"
            color = "#b42318"
          }
        }

        group "obs" {
          label = "Observability"
          type  = "monitoring"
          rows  = [["alloy", "loki"], ["prometheus", "grafana"]]
          node "alloy" {
            title = "Alloy"
            sub   = "container logs"
            icon  = "grafana"
          }
          node "loki" {
            title = "Loki"
            sub   = "log store"
            type  = "logs"
          }
          node "grafana" {
            title = "Grafana"
            sub   = "localhost :3001"
          }
          node "prometheus" {
            title = "Prometheus"
            sub   = "API + RabbitMQ"
          }
        }
      }
    }
  }

  group "services" {
    frameless = true
    rows      = [["backups"], ["captures"], ["params"]]
    node "captures" {
      icon = "aws-simple-storage-service"
      title = "Amazon S3"
      sub   = "captures · private"
      type  = "storage"
    }
    node "backups" {
      icon = "aws-simple-storage-service"
      title = "Amazon S3"
      sub   = "backups · 60 day TTL"
      type  = "storage"
    }
    node "params" {
      icon = "aws-systems-manager-parameter-store"
      title = "SSM Parameter Store"
      sub   = "7 SecureStrings"
      type  = "secrets"
    }
  }
}
