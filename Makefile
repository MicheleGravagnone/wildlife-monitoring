SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help setup dev dev-api dev-web test-e2e up down obs-up obs-down stack status logs env reset

# Output helpers
ifdef NO_COLOR
  BOLD   :=
  CYAN   :=
  GREEN  :=
  YELLOW :=
  RED    :=
  RESET  :=
else
  BOLD   := \033[1m
  CYAN   := \033[36m
  GREEN  := \033[32m
  YELLOW := \033[33m
  RED    := \033[31m
  RESET  := \033[0m
endif

step = @printf '\n$(BOLD)$(CYAN)==> %s$(RESET)\n' '$(1)'
ok   = @printf '$(GREEN)✔ %s$(RESET)\n' '$(1)'
warn = @printf '$(YELLOW)! %s$(RESET)\n' '$(1)'

# Base stack plus observability, so Compose knows every service and `down` leaves no orphans.
OBS = OBS_DIR=./deploy/observability docker compose -f compose.yaml -f deploy/compose.observability.yaml

STATUS = docker compose --profile app ps -a --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'

prefixed = @set -o pipefail; prefix=$$(printf '$(CYAN)[$(1)]$(RESET) '); \
	FORCE_COLOR=1 $(2) 2>&1 | sed -u "s/^/$$prefix/"

# Targets
help: ## Show this list of targets
	@printf 'Usage: $(BOLD)make <target>$(RESET)\n\n'
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*## "}; {printf "  $(CYAN)%-10s$(RESET) %s\n", $$1, $$2}'

setup: env up ## First-time setup: .env, services, dependencies, Prisma client, migrations
	$(call step,Installing npm dependencies)
	@npm ci
	$(call step,Generating the Prisma client)
	@npm run db:generate
	$(call step,Applying database migrations)
	@npm run db:migrate:deploy
	@echo
	$(call ok,Setup complete)
	@printf '  Next: $(BOLD)make dev$(RESET)\n'

dev: ## Run the API and the frontend with hot reload (Ctrl+C stops both)
	$(call step,Starting the API and the frontend)
	@printf '  API        http://localhost:3000/api/v1\n'
	@printf '  Swagger    http://localhost:3000/api/docs\n'
	@printf '  Frontend   http://localhost:5173\n'
	@printf '  Press Ctrl+C to stop both.\n'
	@$(MAKE) --no-print-directory -j2 dev-api dev-web

dev-api: up ## Run only the API with hot reload
	$(call prefixed,api,npm run start:dev)

dev-web: ## Run only the frontend (uses the mock API by default)
	$(call prefixed,web,npm run dev:web)

# `up` is a prerequisite, so the database is running and healthy before anything else.
# The recipe is one shell command (joined with `\`) so the variables loaded from .env
# are still set in the later steps; `$$` passes a literal `$` to the shell.
# The guard keeps tests away from the development database. `migrate deploy` creates
# the test database if it is missing.
test-e2e: up ## Run the end-to-end tests against the test database
	$(call step,Preparing the test database)
	@set -e; set -a; . ./.env; set +a; \
	if [ -z "$$TEST_DATABASE_URL" ] || [ "$$TEST_DATABASE_URL" = "$$DATABASE_URL" ]; then \
		printf '$(RED)TEST_DATABASE_URL in .env must be set and differ from DATABASE_URL$(RESET)\n'; \
		exit 1; \
	fi; \
	npm run db:generate; \
	DATABASE_URL="$$TEST_DATABASE_URL" npm run db:migrate:deploy; \
	npm run test:e2e

# One-off containers run with `compose run`, not as part of `up --wait`: `--wait` reports a
# one-off that exits while it is watching as a failure, even with exit code 0, and never checks
# one that exits after it returns. `run` returns the container's real exit code.
up: ## Start PostgreSQL, RabbitMQ and the GCS emulator, then create the RabbitMQ topology and the bucket
	$(call step,Starting base services)
	@docker compose up -d --wait db rabbitmq gcs
	$(call step,Creating RabbitMQ topology and users)
	@docker compose run --rm rabbitmq-init
	$(call step,Creating the storage bucket)
	@docker compose run --rm storage-init
	@$(STATUS)

down: ## Stop all containers (data in volumes is kept)
	$(call step,Stopping all containers)
	@$(OBS) --profile app down
	$(call ok,Stopped. Data in volumes is kept)

obs-up: ## Start Prometheus, Loki, Alloy and Grafana (the API is not started: see make stack)
	$(call step,Starting the observability stack)
	@$(OBS) up -d prometheus loki alloy grafana
	@echo
	$(call ok,Observability is up)
	@printf '  Grafana      http://localhost:3001\n'

obs-down: ## Stop only the observability containers (data in volumes is kept)
	$(call step,Stopping the observability containers)
	@$(OBS) stop prometheus loki alloy grafana
	@$(OBS) rm -f prometheus loki alloy grafana
	$(call ok,Stopped. Data in volumes is kept)

stack: up ## Build and start the full containerized stack
	$(call step,Building images)
	@docker compose --profile app build
	$(call step,Applying database migrations)
	@docker compose --profile app run --rm migrate
	$(call step,Starting the API and the AI worker)
	@docker compose --profile app up -d --wait --no-deps api ai
	@$(STATUS)
	@echo
	$(call ok,Stack is up)
	@printf '  API          http://localhost:3000/api/v1\n'
	@printf '  RabbitMQ UI  http://localhost:15672\n'
	@printf '  Captures     http://localhost:4443/storage/v1/b/captures/o\n'

status: ## Show every container with its state, health and ports
	@$(STATUS)

logs: ## Follow logs of all services, or one with s=<service> (e.g. make logs s=api)
	@docker compose --profile app logs -f --tail 50 $(s)

env: .env.example ## Create .env if missing, and report keys missing from it
	$(call step,Checking .env)
	@if [ -f .env ]; then \
		printf '  .env already exists, leaving it untouched\n'; \
	else \
		cp .env.example .env && printf '$(GREEN)✔ Created .env from .env.example$(RESET)\n'; \
	fi
	@missing=$$(comm -23 <(grep -Eo '^[A-Z_]+' .env.example | sort -u) \
	                     <(grep -Eo '^[A-Z_]+' .env | sort -u)); \
	if [ -n "$$missing" ]; then \
		printf '$(YELLOW)! .env is missing keys that .env.example defines:$(RESET)\n'; \
		printf '    %s\n' $$missing; \
	fi

reset: ## Delete all local data (volumes) and run setup again
	@printf '$(RED)$(BOLD)This deletes all local data:$(RESET) the PostgreSQL, RabbitMQ and GCS emulator volumes.\n'
	@read -p "Type Yes to continue: " res; \
		[ "$$res" = "Yes" ] || { printf '$(YELLOW)Aborted. Nothing was deleted.$(RESET)\n'; exit 1; }
	$(call step,Removing containers and volumes)
	@$(OBS) --profile app down -v
	@$(MAKE) --no-print-directory setup
