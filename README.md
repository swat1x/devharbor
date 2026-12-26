<p align="center">
  <img src="docs/images/harbor.png" width="100%" alt="DevHarbor — Local Development Console">
</p>

<h1 align="center">DevHarbor</h1>
<p align="center"><strong>Desktop manager for local microservices, Docker Compose and development servers</strong></p>

<p align="center">
  <a href="#quick-start">Quick start</a> /
  <a href="#add-a-project">Add a project</a> /
  <a href="#git">Git</a> / <a href="#diagnostics">Diagnostics</a> /
  <a href="#mcp">MCP</a> /
  <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <img alt="Windows and macOS" src="https://img.shields.io/badge/desktop-Windows%20%7C%20macOS-54dfc2?style=flat-square&labelColor=162437">
  <img alt="Docker Compose v2" src="https://img.shields.io/badge/Docker-Compose%20v2-77bcff?style=flat-square&labelColor=162437">
  <img alt="Spring Boot Actuator" src="https://img.shields.io/badge/Spring%20Boot-Actuator-9bdb77?style=flat-square&labelColor=162437">
  <img alt="MCP stdio" src="https://img.shields.io/badge/MCP-stdio-c4adff?style=flat-square&labelColor=162437">
</p>

**DevHarbor** is a desktop app for managing local development environments on Windows and macOS. Run Docker Compose services alongside Spring Boot, Python APIs and JavaScript frontends. Check TCP ports, container health, HTTP readiness and logs in one place. An optional MCP server lets AI assistants propose configurations for your review.

Testing a checkout flow can involve starting PostgreSQL and Redis through Compose, running two Spring Boot services from separate directories, then starting a frontend. When a request fails, an open port alone tells you very little.

Save each project's working directories, environment and service descriptions. Start the entire stack or a group, open the failing service's logs, and restart just that service while the database stays up.

![DevHarbor showing a marketplace stack, with ports, uptime, health and events](docs/images/overview.png)

*Windows screenshots use an isolated demo project. The current UI is in Russian.*

## Quick start

Install **Node.js 22.12+** and **npm**. From the repository root, run

```sh
npm ci
npm start
```

Docker with Compose v2 is required for containers. Git is required for cloning. Local commands use the development tools installed on your machine.

### Try a controlled failure without Docker

1. Choose **Добавить проект → Открыть папку** (Add project → Open folder) and select [examples/health-lab](examples/health-lab).
2. Review the service loaded from [devharbor.json](examples/health-lab/devharbor.json). Click **Создать проект** (Create project), then **Запустить все** (Start all). No manual configuration is required.
3. Click `:18761` and select **Имитировать сбой** (Simulate failure) in the browser.
4. Refresh with `Ctrl+R` or `Cmd+R`. The process is running and the port is open, but `/health` returns `503 DOWN`. Click the service name to inspect it.
5. Click **Восстановить сервис** (Restore service) in the browser. Health returns to `UP` with the same PID. Stop the example from DevHarbor.

## Add a project

Open a local directory or clone a public HTTPS repository. DevHarbor looks for application entry points, package scripts, build files and Compose YAML. Review the suggested services, deselect anything you do not need, and save. No commands run during discovery.

- **Start from a preset.** Choose **+ Сервис** and search by technology. DevHarbor suggests a command, working directory and port. Adjust these before the first launch.
- **Bring a Compose stack.** Select a YAML file, review the services and check only the ones you want. A matching name keeps its existing definition.
- **Edit visually.** Right-click a service to rename, edit, duplicate or restart it. Right-click a project to open its folder, copy its path or change settings. Use the arrows in project settings to reorder services. Environment variables have separate name and value fields.
- **Share a setup.** A project can include a [devharbor.json](examples/health-lab/devharbor.json) array in its root. DevHarbor reads it when adding the project and saves a local copy. Keep credentials out of shared files.

![Preset picker for Python, JavaScript, Spring Boot, Docker and more](docs/images/presets.png)

| Stack | Presets and detection |
| --- | --- |
| JavaScript | Vite, Next.js, Nuxt, Node.js and standalone JS files. Select an npm, pnpm, yarn or bun script from the project. |
| Python | Python scripts, FastAPI with Uvicorn, Django and Flask. Detect a local virtual environment and select an entry point. |
| Backend | Spring Boot with Gradle or Maven, Go and .NET. |
| Infrastructure | Docker Compose, standalone Docker images, PostgreSQL and Redis. |
| Other | A custom foreground command in the project's working directory. |

Presets assume the required tools and project dependencies are installed. For a custom command, make sure the application listens on the port you set for monitoring.

| Example | Directory | Command or source | Check |
| --- | --- | --- | --- |
| PostgreSQL | `infra` | `compose.yaml` → `postgres` | Docker HEALTHCHECK if defined |
| Orders API | `backend` | `gradlew.bat :orders-api:bootRun` | `/actuator/health` on port 8082 |
| Nuxt | `web` | `pnpm dev` | TCP on port 3000 |

On macOS, use `./gradlew :orders-api:bootRun`. Leave the HTTP path empty if Actuator is unavailable.

DevHarbor starts containers first and waits up to 120 seconds for Compose readiness. Infrastructure errors prevent local commands from starting. Commands launch in list order without waiting for each preceding HTTP endpoint. Shutdown runs in reverse order. Closing the window leaves services running.

## Git

Click the branch beside the project path to see the last commit, upstream, working tree status and local branches. Open or copy the repository URL. GitHub, GitLab and Bitbucket remotes can also provide direct branch links. If no origin exists, attach an HTTPS repository without pushing local files. Switching local branches requires confirmation and a clean working tree.

![DevHarbor Git inspector showing the last commit, repository, upstream and local branches](docs/images/git.png)

## Diagnostics

| Inspect a failure | Edit the service |
| --- | --- |
| ![Orders API remains running while its health endpoint returns 503](docs/images/health.png) | ![Spring service editor with a Gradle command and HTTP health path](docs/images/service.png) |

- **Process state** tells you whether a process or container is running. A local command waiting for its configured port appears as starting.
- **TCP** checks localhost over IPv4 and IPv6. An occupied port without a managed process is marked external. DevHarbor never kills a process based on a port number alone.
- **Health** comes from Docker or a local HTTP GET. Built-in Docker health takes precedence. A dash means no result is available.
- **Logs** show state changes across the project. Select a service to read recent stdout, stderr or Docker logs.

Use `Ctrl+K` to search and `Ctrl+R` to refresh. Use `Cmd` on macOS. Search filters visible rows. Group controls apply to the entire selected group.

## MCP

Open **MCP-сервер** and copy the JSON or TOML configuration into a Model Context Protocol client with stdio support. The client needs `node` on its PATH. Keep DevHarbor open.

> Inspect the marketplace project. Which services accept TCP connections but fail their health checks? Suggest missing Actuator settings and wait for approval.

| Tool | Purpose | Desktop approval |
| --- | --- | --- |
| `list_projects` | Read configurations with masked env values | No |
| `project_status` | Check states, ports and PIDs | No |
| `configure_project` | Create a project or replace its full configuration | Required |
| `control_services` | Start, stop or restart selected services | Required |

Connected clients can see paths, descriptions and commands. Keep secrets out of command strings. The adapter uses a local named pipe or Unix socket with a session token. Disable MCP in Settings when you do not need it.

## Local data and development

Settings live under `%APPDATA%\DevHarbor` on Windows and `~/Library/Application Support/DevHarbor` on macOS. Environment values in `projects.json` are plaintext. Process records and logs go in `runtime/`. Review Compose files and commands before importing or running unfamiliar projects.

Use foreground commands. DevHarbor checks PID and creation time before stopping a process tree. Docker stop preserves containers and volumes. Standalone TCP ports bind to `127.0.0.1`. Use Compose for custom networks, volumes or multiple ports.

| Command | Purpose |
| --- | --- |
| `npm test` | Build and test validation, managed processes, external ports and MCP |
| `npm run test:ui` | Exercise project import, service presets and editing in an isolated Electron window |
| `npm run screenshots` | Recapture the app screenshots using isolated fixtures |
| `npm run package` | Build the desktop application under `release/` |

Set `DEVHARBOR_DOCKER=1` before `npm test` for the optional Docker integration test. It uses `alpine:3.22` and `nginx:stable-alpine` and cleans up its own containers.

See the [UI](ui), [service engine](core/engine.mjs), [MCP adapter](mcp.mjs) and [Electron entry point](main.mjs).

**Platform status.** Tested on Windows x64. Intel and Apple Silicon macOS builds are supported by the packager, but have not been run on a Mac.
