# Understack — one command per stage. The npm scripts stay the source of
# truth; these targets wrap them so `make dev` works from muscle memory.

.PHONY: help setup dev build start test test-go test-web lint format smoke clean

help: ## list targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

setup: ## install root + web deps, download Go modules
	npm run setup

dev: ## start Go API (:8080) + Vite dev server (:5173) together
	npm run dev

build: ## build the web bundle and the single Go binary (bin/understack)
	npm run build

start: ## serve the API and the built frontend from one origin (:8080)
	npm start

test: ## web tests + Go tests (the CI battery)
	npm run test

test-go: ## Go tests only
	go test ./internal/... ./cmd/...

test-web: ## web (happy-dom) tests only
	npm run test:web

lint: ## golangci-lint
	npm run lint

format: ## prettier + gofmt
	npm run format

smoke: ## rendered smoke gate (real Chromium, 20 page/theme renders)
	npm run ui:smoke

clean: ## remove build artifacts and local caches
	rm -rf bin .gocache .gopath .golangci-cache .golangci-lint-cache
