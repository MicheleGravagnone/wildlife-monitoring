diagram {
  title  = "Wildlife Monitor on AWS, production setup"
  footer = "Solid: runtime traffic. Dashed: deploy-time and telemetry. Private subnets reach the internet through a NAT Gateway per AZ."
  rows   = [["clients", "aws"]]
  edges = [
    "esp32 -> cdn : HTTPS",
    "browser -> cdn : HTTPS",
    "cdn -> spa : static files",
    "cdn -> alb : /api/*",
    "alb -> api",
    "api -> db : SQL",
    "api -> q_raw : send",
    "q_raw -> ai : receive",
    "ai -> q_det : send",
    "q_det -> api : receive",
    "api -> captures : upload",
    "ai -> captures : read",
    "jobs --> db : migrate",
    "ecs --> params : secrets",
    "ecs --> logs : logs · metrics",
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
  rows  = [["edge", "vpc", "regional"]]

  group "edge" {
    frameless = true
    rows      = [["spa"], ["cdn"]]
    node "spa" {
      icon = "aws-simple-storage-service"
      title = "Amazon S3"
      sub   = "web app build"
      type  = "storage"
    }
    node "cdn" {
      icon = "aws-cloudfront"
      title = "CloudFront + WAF"
      sub   = ["TLS · HSTS · CSP", "login rate limit"]
      type  = "network"
      kind  = "card"
    }
  }

  group "vpc" {
    icon = "aws-virtual-private-cloud-vpc"
    label = "VPC · 2+ Availability Zones · S3 and SQS endpoints"
    type  = "cloud"
    rows  = [["public", "ecs"], [".", "data"]]

    group "public" {
      icon = "aws-public-subnet"
      label = "Public subnets"
      rows  = [["alb"]]
      node "alb" {
        icon = "aws-elastic-load-balancing-application-load-balancer"
        title = "Application Load Balancer"
        sub   = ["ACM certificate", "accepts CloudFront only"]
        type  = "lb"
        kind  = "card"
      }
    }

    group "ecs" {
      icon = "aws-fargate"
      label = "ECS Fargate · private subnets"
      type  = "container"
      rows  = [["api"], ["ai"], ["jobs"]]
      node "api" {
        title = "NestJS API"
        sub   = ["2+ tasks across AZs", "autoscales on CPU"]
      }
      node "jobs" {
        title = "Deploy tasks"
        sub   = "run once per release"
        type  = "terminal"
      }
      node "ai" {
        title = "AI service"
        sub   = ["SpeciesNet", "autoscales on queue depth"]
        type  = "ai"
      }
    }

    group "data" {
      icon = "aws-private-subnet"
      label = "Private data subnet"
      rows  = [["db"]]
      node "db" {
        icon = "aws-rds"
        title = "RDS PostgreSQL 17"
        sub   = ["Multi-AZ standby", "automated backups"]
          }
    }
  }

  group "regional" {
    frameless = true
    rows      = [["q_raw"], ["q_det"], ["captures"], ["params"], ["logs"]]
    node "q_raw" {
      icon = "aws-simple-queue-service"
      title = "SQS captures-raw"
      sub   = "+ dead-letter queue"
      type  = "queue"
    }
    node "q_det" {
      icon = "aws-simple-queue-service"
      title = "SQS detections"
      sub   = "+ dead-letter queue"
      type  = "queue"
    }
    node "captures" {
      icon = "aws-simple-storage-service"
      title = "Amazon S3"
      sub   = "captures · private"
      type  = "storage"
    }
    node "params" {
      icon = "aws-systems-manager-parameter-store"
      title = "SSM Parameter Store"
      sub   = "SecureStrings"
      type  = "secrets"
    }
    node "logs" {
      icon = "aws-cloudwatch"
      title = "CloudWatch"
      sub   = "logs · metrics · alarms"
      type  = "monitoring"
    }
  }
}
