# DevHarbor MCP

[English README](../README.md) / [На русском](../README.ru.md#mcp)

## Connect

1. Install Node.js 22.12+ and the command-line client for Codex or Claude Code. Check that `node --version` and the client's `--version` work.
2. Start DevHarbor. Under **MCP server**, choose **Connect** for each client you use. This copies the [skill](../skills/devharbor/SKILL.md) into that client's user skills folder and registers a stdio server named `devharbor`. If a custom entry already owns that name, check it before making changes.
3. Start a new client session in your repository. Use `$devharbor` in [Codex](https://developers.openai.com/codex/skills/) or `/devharbor` in [Claude Code](https://code.claude.com/docs/en/skills). Keep DevHarbor running, including in the tray.

For other clients open **Manual setup and other clients**. Copy JSON for a stdio client or TOML for Codex. The local process uses `node`, the bundled `mcp.cjs` adapter and the **path** to `bridge.json`. Keep the contents of that file private. The adapter rereads the connection details on each call. If you move a manually configured portable build, recopy its paths.

## Try it

> Use DevHarbor to set up this repository. Start the local stack, wait for the services to become healthy and check the API logs if it fails.

The agent calls `list_projects` to match a local project by root. For a new repository, `discover_project` proposes a configuration. The agent reviews entry points, ports and dependencies, then submits `configure_project`. You review the full configuration in the desktop app. `control_services` requires a separate approval. The agent can poll `project_status` and request `service_logs` for a failing service.

For an existing project, include `projectId` and the **complete** updated service list. Keep the stable service names and existing `***` environment placeholders. A placeholder preserves the value for the same key and service. Omit `groups` to retain the tab list. The service's `group` selects its tab and an empty string removes the assignment.

## What the client can see

- Project roots, paths, commands, descriptions, service identifiers and operational state. Never embed credentials in commands.
- Static discovery reads common project files, including Compose YAML, manifests and package scripts. It does not evaluate Compose substitutions, run scripts or load `.env` files. Review profiles, custom entry points and port mappings before approval.
- The log tool requests one service and defaults to 80 lines. The maximum is 250 lines and 24,000 characters. DevHarbor asks before sharing output and masks configured environment values and common token patterns. Logs can still contain private data. Decline requests for sensitive services.
- The app uses a local named pipe on Windows or Unix socket on macOS. Turn off **Enable the local MCP server** in Settings to reject calls and dismiss the approval queue.

## Pending approvals and errors

A request waiting behind an editor leaves your draft intact. Save or close that form to continue. Only the displayed request can be answered. Waiting in the queue is limited to eight minutes. The five-minute decision timer starts when the confirmation appears. Clients can impose an earlier deadline.

| Code | Meaning | Next action |
| --- | --- | --- |
| `MCP_DECLINED` | The user declined this request | Respect the decision |
| `MCP_QUEUE_TIMEOUT` | The request expired before its turn | Close the open editor and recheck project state |
| `MCP_TIMEOUT` | The displayed request expired | Review state before retrying |
| `MCP_WINDOW_CLOSED` / `MCP_CONNECTION_CLOSED` | The app or connection closed | Reopen DevHarbor and reconnect |
| `MCP_WINDOW_UNAVAILABLE` | The review window is unavailable | Reopen DevHarbor |
| `MCP_DISABLED` | MCP was turned off | Enable it only if desired |
| `MCP_CHANGED` | The project changed while the request was waiting | Refresh `list_projects` and rebuild the proposal |
| `MCP_CANCELLED` | The client cancelled its pending request | Check the client session and timeout |

## По-русски

В **«MCP-сервер»** нажмите **«Подключить»** возле Codex или Claude Code. Откройте новую сессию в папке репозитория и напишите «Подними этот проект через DevHarbor». Оставьте приложение открытым или сверните его в трей. Для другого клиента скопируйте готовую конфигурацию из раздела ручной настройки.

Во время редактирования проекта запросы не прерывают работу. Сохраните изменения или закройте форму. Время ожидания в очереди ограничено восемью минутами. После показа подтверждения есть пять минут на ответ. У клиента может быть свой, более короткий тайм-аут.

`MCP_DECLINED` означает отказ пользователя, `MCP_QUEUE_TIMEOUT` — истечение срока в очереди, `MCP_TIMEOUT` — истечение срока показанного запроса. При `MCP_CHANGED` перечитайте список проектов. При обрыве соединения сначала проверьте, сохранился ли проект. Перед повторным запуском уточните статусы сервисов. Логи передаются только по подтверждению. Даже после маскирования в них могут остаться конфиденциальные данные.
