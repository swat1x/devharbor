<p align="center">
  <img src="docs/images/harbor.png" width="100%" alt="DevHarbor — Local Development Console">
</p>

<h1 align="center">DevHarbor</h1>
<p align="center"><strong>Desktop manager for local microservices, Docker Compose and development servers</strong></p>

<p align="center">
  <a href="#download">Download</a> /
  <a href="#service-tabs">Service tabs</a> / <a href="#tray-monitor">Tray monitor</a> /
  <a href="#quick-start">Quick start</a> /
  <a href="#add-a-project">Add a project</a> /
  <a href="#git">Git</a> / <a href="#diagnostics">Diagnostics</a> /
  <a href="#mcp">MCP</a> /
  <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <a href="https://github.com/swat1x/devharbor/actions/workflows/release.yml"><img alt="Build and release" src="https://github.com/swat1x/devharbor/actions/workflows/release.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/swat1x/devharbor/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/swat1x/devharbor?color=54dfc2&amp;labelColor=162437"></a>
  <img alt="Windows and macOS" src="https://img.shields.io/badge/desktop-Windows%20%7C%20macOS-54dfc2?style=flat-square&labelColor=162437">
  <img alt="Docker Compose v2" src="https://img.shields.io/badge/Docker-Compose%20v2-77bcff?style=flat-square&labelColor=162437">
  <img alt="Spring Boot Actuator" src="https://img.shields.io/badge/Spring%20Boot-Actuator-9bdb77?style=flat-square&labelColor=162437">
  <img alt="MCP stdio" src="https://img.shields.io/badge/MCP-stdio-c4adff?style=flat-square&labelColor=162437">
</p>

**DevHarbor** is a desktop app for managing local development environments on Windows and macOS. Run Docker Compose services alongside Spring Boot, Python APIs and JavaScript frontends. Check TCP ports, container health, HTTP readiness and logs in one place. An optional MCP server lets AI assistants propose configurations for your review.

Testing a checkout flow can involve starting PostgreSQL and Redis through Compose, running two Spring Boot services from separate directories, then starting a frontend. When a request fails, an open port alone tells you very little.

Save each project's working directories, environment and service descriptions. Start the entire stack or a single tab, open the failing service's logs, and restart just that service while the database stays up.

![DevHarbor showing a marketplace stack, with ports, uptime, health and events](docs/images/overview.png)

## Download

| Platform | Recommended download | Portable archive |
| --- | --- | --- |
| Windows x64 | [DevHarbor-Setup.exe](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-Setup.exe) | [Windows ZIP](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-Windows-x64.zip) |
| macOS / Apple silicon | [Apple silicon DMG](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-macOS-Apple-Silicon.dmg) | [Apple silicon ZIP](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-macOS-Apple-Silicon.zip) |
| macOS / Intel | [Intel DMG](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-macOS-Intel.dmg) | [Intel ZIP](https://github.com/swat1x/devharbor/releases/latest/download/DevHarbor-macOS-Intel.zip) |

The [download page](https://swat1x.github.io/devharbor/) shows builds for your operating system. The Windows installer creates a Start menu shortcut for the current user and offers an optional desktop shortcut. For the ZIP, extract the entire folder before launching `DevHarbor.exe`.

On a Mac with an M-series chip, including M2, choose Apple silicon. Open the DMG and drag DevHarbor along the arrow into Applications. See [Installing and opening DevHarbor on macOS](https://swat1x.github.io/devharbor/#mac) for first-launch instructions.

The Windows build has no publisher certificate. The Mac builds use ad hoc signatures without Apple notarization. Your OS may display a warning or block the application. Check the [SHA-256 manifest](https://github.com/swat1x/devharbor/releases/latest/download/SHA256SUMS.txt) for your download.

**Updating from 1.0.x** — Quit DevHarbor from the tray first. Run the new installer in the same folder on Windows. It removes unchanged files from the original browser bundle and keeps your projects and settings. For portable builds, extract into a fresh folder. On Mac, replace DevHarbor in Applications.

The desktop app uses Rust and Tauri with [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/#download) on Windows or the system WebKit on macOS 13.3+. If the Windows installer reports a missing runtime, install WebView2 Evergreen and retry. The console runs without Node.js. The optional MCP adapter, JavaScript hooks and JavaScript services still use Node.js.

The interface uses Russian for Russian system languages and English otherwise. Override it in **Settings → Interface language**. Install the tools your projects use, such as Docker with Compose v2, Git, a JDK, Python or a Node.js package manager.

## Quick start

1. Choose **Add project → Open folder**, or clone a public HTTPS Git repository.
2. Review suggested services. Use **Import Compose** to select containers or **+ Service** to pick a preset. Check commands, ports and paths before starting unfamiliar code.
3. Save the project. Open **Project settings** to arrange startup order. Click **Start all**.
4. Click a port to open localhost or a service name to inspect its health, PID and configuration. Click **Show logs** in the service menu for recent output.

### Try a controlled failure without Docker

1. With Node.js installed, choose **Add project → Open folder** and select [examples/health-lab](examples/health-lab).
2. Review the service loaded from [devharbor.json](examples/health-lab/devharbor.json). Click **Create project**, then **Start all**. No manual configuration is required.
3. Click `:18761` and select **Simulate failure** in the browser.
4. Refresh with `Ctrl+R` or `Cmd+R`. The process is running and the port is open, but `/health` returns `503 DOWN`. Click the service name to inspect it.
5. Click **Restore service** in the browser. Health returns to `UP` with the same PID. Stop the example from DevHarbor.

## Add a project

Open a local directory or clone a public HTTPS repository. DevHarbor looks for application entry points, package scripts, build files and Compose YAML. Review the suggested services, deselect anything you do not need, and save. No commands run during discovery.

- **Start from a preset.** Choose **+ Service** and search by technology. DevHarbor suggests a command, working directory and port. Adjust these before the first launch.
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

## Service tabs

**All** always includes every service. Click **+ Tab**, give it a name and select services. A service can belong to one named tab or remain unassigned.

- Drag a row by the grip onto a tab. Drop it on **All** to remove its assignment, or on **+ Tab** to create a destination.
- Prefer clicking? Use the **Tab** column, or right-click a service and choose **Move to tab**.
- Open a tab's arrow menu or right-click the tab to choose services in bulk, rename the tab, run its services or delete it. Deleting a tab keeps every service.
- Drag tabs to reorder them. The sliders beside **+ Tab** open the full list, including empty tabs. Tab order is independent of startup order.

![Tab menu with service selection, rename, start, stop and reorder actions](docs/images/tabs.png)

## Tray monitor

<img src="docs/images/tray.png" width="320" align="right" alt="Expanded DevHarbor tray panel showing an unhealthy API">

By default, the close button hides the window. Right-click the tray icon on Windows or click the macOS menu bar icon to check every project. Expand a project to see services, ports and health. Click a service to jump to its logs.

| Indicator | Project state |
| --- | --- |
| Green | Every service is ready |
| Yellow | Partial availability, startup or another warning |
| Red | Every service reports a problem |
| Gray | All stopped or no services configured |

Use **Quit** to stop background monitoring and the MCP connection. Managed services keep running. To stop them, use **Stop all** before quitting. Change close behavior in **Settings**.

<br clear="right">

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

Use `Ctrl+K` to search and `Ctrl+R` to refresh. Use `Cmd` on macOS. Search filters visible rows. Start and stop buttons apply to the entire selected tab.

## MCP

Open **MCP server** and click **Connect** for your client. This installs the [DevHarbor skill](skills/devharbor/SKILL.md) and registers the local stdio server in that client's user configuration. Install Node.js 22.12+ and the relevant CLI first. Start a new client session in your repository. Keep DevHarbor open or in the tray.

| Client | Example |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$devharbor Set up this repository, start the stack and check health.` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/devharbor Start this project and check the API logs.` |

You can also ask in plain language. The skill matches the repository root, reuses an existing project or prepares a new one, then checks the result through MCP.

![MCP connections for Codex and Claude Code](docs/images/mcp.png)

| Tool | Purpose | Desktop approval |
| --- | --- | --- |
| `list_projects` | Read configurations with masked env values | No |
| `discover_project` | Suggest a project from local manifests, Compose and entry points | No |
| `project_status` | Check states, ports and PIDs | No |
| `configure_project` | Create a project or replace its full configuration | Required |
| `control_services` | Start, stop or restart selected services | Required |
| `service_logs` | Share a limited log excerpt for a single service | Required |

If a form is open, requests wait until you save or close it. Confirmations appear one at a time. See [MCP setup, data access and error codes](docs/MCP.md) for other clients and troubleshooting.

Connected clients can see paths, descriptions and commands. Keep secrets out of command strings. The adapter uses a local named pipe or Unix socket with a session token. Disable MCP in Settings when you do not need it.

## Local data and development

For a source build, install **Node.js 22.12+**, npm, stable Rust and the [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. From the repository root, run

```sh
npm ci
npm start
```

Settings live under `%APPDATA%\DevHarbor` on Windows and `~/Library/Application Support/DevHarbor` on macOS. Environment values in `projects.json` are plaintext. Process records and logs go in `runtime/`. Review Compose files and commands before importing or running unfamiliar projects.

Use foreground commands. DevHarbor checks PID and creation time before stopping a process tree. Docker stop preserves containers and volumes. Standalone TCP ports bind to `127.0.0.1`. Use Compose for custom networks, volumes or multiple ports.

| Command | Purpose |
| --- | --- |
| `npm test` | Build and test validation, managed processes, external ports and MCP |
| `npm run test:ui` | Exercise import, editing, service management, tray, tabs and MCP review in a native WebView with a disposable profile |
| `npm run screenshots` | Recapture the app screenshots using isolated fixtures |
| `npm run package` | Build the desktop application under `release/` |

Set `DEVHARBOR_DOCKER=1` before `npm test` for the optional Docker integration test. It uses `alpine:3.22` and `nginx:stable-alpine` and cleans up its own containers.

See the [UI](ui), [service engine](native/src/engine.rs), [MCP adapter](mcp.mjs) and [desktop host](native/src/desktop.rs).

[GitHub Actions](.github/workflows/release.yml) checks Windows, both Mac architectures and Docker on Linux. A matching version tag such as `v1.0.0` publishes the verified installers, archives and checksums. See [release instructions](docs/RELEASING.md).

Screenshots use a demo project in an isolated profile.
