//! Same user-scoped named pipe / Unix socket and line protocol as v1.0.
//! A socket owns its place in the manual approval queue until it disconnects.
use crate::{
    config,
    engine::{Engine, Notify},
    id, language, list, system, tail_chars, text, tr,
};
use anyhow::{Context, Result, bail, ensure};
use parking_lot::Mutex;
use regex::Regex;
use serde_json::{Value as V, json};
use std::{collections::VecDeque, path::PathBuf, sync::LazyLock, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    sync::oneshot,
    time::timeout,
};

#[cfg(test)]
#[path = "bridge_tests.rs"]
mod tests;

pub fn failure(code: &str) -> String {
    let msg = tr(match code {
        "DECLINED" => "Пользователь отклонил запрос в DevHarbor.",
        "TIMEOUT" => "Время ручного подтверждения истекло. Ответ не получен.",
        "QUEUE_TIMEOUT" => "Время ожидания в очереди истекло. Запрос не был показан.",
        "WINDOW_CLOSED" => "Приложение DevHarbor закрыто до подтверждения.",
        "WINDOW_UNAVAILABLE" => "Окно DevHarbor недоступно. Откройте приложение.",
        "DISABLED" => "MCP отключён в настройках DevHarbor.",
        "CANCELLED" => "Клиент отменил запрос до подтверждения.",
        "CHANGED" => "Проект изменился за время ожидания. Заново прочитайте список проектов.",
        _ => "Unknown MCP error",
    });
    format!("[MCP_{code}] {msg}")
}
struct Item {
    data: V,
    displayed: Option<oneshot::Sender<()>>,
    decision: oneshot::Sender<Result<(), &'static str>>,
}
pub struct Reviews {
    queue: Mutex<VecDeque<Item>>,
    notify: Notify,
    wait: Duration,
    manual: Duration,
}
impl Reviews {
    pub fn new(notify: Notify) -> Self {
        Self {
            notify,
            queue: Mutex::new(VecDeque::new()),
            wait: Duration::from_secs(480),
            manual: Duration::from_secs(300),
        }
    }
    pub fn snapshot(&self) -> V {
        let q = self.queue.lock();
        json!({"current":q.front().map(|r|&r.data),"count":q.len()})
    }
    fn publish(&self) {
        (self.notify)("request", self.snapshot());
    }
    pub fn shown(&self, key: &str) -> bool {
        let mut q = self.queue.lock();
        let Some(head) = q.front_mut().filter(|r| r.data["key"] == key) else {
            return false;
        };
        if let Some(tx) = head.displayed.take() {
            let _ = tx.send(());
        }
        true
    }
    pub fn answer(&self, key: &str, allow: bool) -> bool {
        let mut q = self.queue.lock();
        if !q
            .front()
            .is_some_and(|r| r.data["key"] == key && r.displayed.is_none())
        {
            return false;
        }
        let item = q.pop_front().unwrap();
        drop(q);
        let sent = item
            .decision
            .send(if allow { Ok(()) } else { Err("DECLINED") })
            .is_ok();
        self.publish();
        sent
    }
    pub fn close(&self, code: &'static str) {
        let rows = std::mem::take(&mut *self.queue.lock());
        if rows.is_empty() {
            return;
        }
        for item in rows {
            let _ = item.decision.send(Err(code));
        }
        self.publish();
    }
    pub async fn request(&self, label: &str, p: &V, body: &V) -> Result<()> {
        struct Ticket<'a>(&'a Reviews, String);
        impl Drop for Ticket<'_> {
            fn drop(&mut self) {
                let mut queue = self.0.queue.lock();
                if let Some(i) = queue.iter().position(|row| row.data["key"] == self.1) {
                    queue.remove(i);
                    drop(queue);
                    self.0.publish();
                }
            }
        }
        let ticket = Ticket(self, id());
        let (displayed, mut show) = oneshot::channel();
        let (decision, mut result) = oneshot::channel();
        let data = json!({"key":ticket.1,"label":label,"project":p["name"],"data":body});
        self.queue.lock().push_back(Item {
            data,
            displayed: Some(displayed),
            decision,
        });
        self.publish();
        // Queue time (including unrelated open forms) never consumes review time.
        let result = tokio::select! {
            biased;
            answer=&mut result=>answer,
            _=&mut show=>timeout(self.manual,result).await.map_err(|_|anyhow::Error::msg(failure("TIMEOUT")))?,
            _=tokio::time::sleep(self.wait)=>bail!("{}",failure("QUEUE_TIMEOUT"))
        };
        result
            .unwrap_or(Err("CANCELLED"))
            .map_err(|why| anyhow::Error::msg(failure(why)))
    }
}
fn enabled(engine: &Engine) -> Result<()> {
    ensure!(engine.setting("mcp") == true, "{}", failure("DISABLED"));
    Ok(())
}
async fn confirm(engine: &Engine, label: &str, p: &V, body: &V) -> Result<()> {
    enabled(engine)?;
    engine.reviews.request(label, p, body).await?;
    enabled(engine)?;
    if !p.is_null() {
        ensure!(
            engine.project(text(&p["id"])).as_ref().ok() == Some(p),
            "{}",
            failure("CHANGED")
        );
    }
    Ok(())
}
pub fn excerpt(raw: &str, lines: usize, p: &V) -> V {
    static FILTERS: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
        [
        (r"(?is)-----BEGIN [^-]*PRIVATE KEY-----.*?(?:-----END [^-]*PRIVATE KEY-----|$)","***"),
        (r"(?i)(\b[a-z][\w+.-]{0,28}://)[^/\s@]+@", "$1***@"),
        (r"(?i)(\b(?:authorization|cookie|set-cookie)[\t ]*:[\t ]*)[^\n]+","$1***"),
        (r"(?i)(\b(?:bearer|basic)\s+)[^\s,;]+","$1***"),
        (r#"(?i)(["']?\b[\w.-]{0,96}(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s&,;]+)"#,"$1***"),
        (r"\b(?:gh[pousr]_[\w-]{15,}|github_pat_[\w-]{16,}|sk-[\w-]{16,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b","***")
    ].into_iter().map(|(re,r)|(Regex::new(re).unwrap(),r)).collect()
    });
    let mut secrets: Vec<_> = list(&p["services"])
        .iter()
        .filter_map(|s| s["env"].as_object())
        .flat_map(|m| m.values().map(text))
        .filter(|v| !v.is_empty() && *v != "***")
        .collect();
    secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    secrets.dedup();
    let mut log = system::clean(raw)
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim_end()
        .to_owned();
    for secret in secrets {
        log = log.replace(secret, "***");
    }
    for (re, replacement) in FILTERS.iter() {
        log = re.replace_all(&log, *replacement).into_owned();
    }
    let rows = log.lines().collect::<Vec<_>>();
    let n = lines.clamp(1, 250);
    let slice = rows[rows.len().saturating_sub(n)..].join("\n");
    let out = tail_chars(&slice, 24000);
    json!({"text":out,"truncated":rows.len()>n || out.len()<slice.len()})
}

async fn handle(engine: &Engine, token: &str, input: &V) -> Result<V> {
    ensure!(
        input["token"] == token,
        "[MCP_CONNECTION] Invalid DevHarbor connection. Reconnect using bridge.json."
    );
    enabled(engine)?;
    let args = &input["args"];
    let key = args["projectId"].as_str();
    let p = match key {
        Some(k) => engine.project(k)?,
        None => V::Null,
    };
    let project_id = key.unwrap_or("");
    match text(&input["tool"]) {
        "language" => Ok(language().into()),
        "list_projects" => {
            let mut rows = engine.setting("projects");
            for p in rows.as_array_mut().context("Expected projects")? {
                for s in p["services"].as_array_mut().context("Expected services")? {
                    if let Some(env) = s["env"].as_object_mut() {
                        for v in env.values_mut() {
                            *v = "***".into();
                        }
                    }
                }
            }
            Ok(rows)
        }
        "project_status" => {
            let mut report = engine.status(project_id).await?;
            for row in report["states"].as_array_mut().unwrap() {
                row.as_object_mut().unwrap().remove("detail");
            }
            Ok(report["states"].take())
        }
        "service_logs" => {
            let name = text(&args["name"]);
            config::service(&p, name)?;
            let n = args["lines"].as_i64().unwrap_or(80).clamp(1, 250) as usize;
            confirm(
                engine,
                tr("Передать логи"),
                &p,
                &json!({"kind":"logs","name":name,"lines":n}),
            )
            .await?;
            let raw = engine
                .logs(project_id, name)
                .await
                .map_err(|_| anyhow::anyhow!("{}", tr("Не удалось прочитать логи сервиса")))?;
            enabled(engine)?;
            ensure!(
                engine.project(project_id).ok().as_ref() == Some(&p),
                "{}",
                failure("CHANGED")
            );
            let mut result = excerpt(&raw, n, &p);
            result["service"] = name.into();
            Ok(result)
        }
        "configure_project" => {
            let mut next = config::validate(args, Some(&p))?;
            for s in next["services"].as_array_mut().unwrap() {
                let old = config::service(&p, text(&s["name"])).ok();
                for (k, v) in s["env"].as_object_mut().unwrap() {
                    if *v == "***" {
                        *v = old
                            .and_then(|r| r["env"].get(k))
                            .with_context(|| format!("{} {k}", tr("Не найдено значение")))?
                            .clone();
                    }
                }
            }
            confirm(engine, tr("Изменить конфигурацию"), &p, &next).await?;
            let id = engine.save(&next, key, false, key.map(|_| &p)).await?;
            (engine.notify)("change", V::Null);
            Ok(json!({"id":id}))
        }
        "control_services" => {
            let op = text(&args["operation"]);
            ensure!(
                matches!(op, "start" | "stop" | "restart"),
                "{}",
                tr("Неизвестная операция")
            );
            ensure!(key.is_some(), "{}", tr("Проект не найден"));
            let names = if args["names"].is_null() {
                V::Array(
                    list(&p["services"])
                        .iter()
                        .map(|s| s["name"].clone())
                        .collect(),
                )
            } else {
                args["names"].clone()
            };
            ensure!(
                names.is_array()
                    && list(&names)
                        .iter()
                        .all(|n| config::service(&p, text(n)).is_ok()),
                "{}",
                tr("Проверьте список сервисов")
            );
            confirm(engine, op, &p, &names).await?;
            // Once approved a start/stop sequence must finish even if the client exits.
            let engine = engine.clone();
            let op = op.to_owned();
            tokio::spawn(async move {
                let result = engine.action(text(&p["id"]), &op, &names, Some(&p)).await;
                (engine.notify)("change", V::Null);
                result
            })
            .await??;
            Ok(json!({"ok":true}))
        }
        _ => bail!("Unknown method"),
    }
}

async fn serve<S: AsyncRead + AsyncWrite + Unpin>(
    socket: S,
    engine: Engine,
    token: String,
) -> Result<()> {
    let (read, mut write) = tokio::io::split(socket);
    let mut read = BufReader::new(read);
    let mut buf = Vec::new();
    timeout(
        Duration::from_secs(15),
        (&mut read).take(500001).read_until(b'\n', &mut buf),
    )
    .await??;
    ensure!(
        buf.len() <= 500000 && buf.ends_with(b"\n"),
        "Invalid request"
    );
    let input = serde_json::from_slice::<V>(&buf)?;
    let mut extra = [0u8; 1];
    let reply = tokio::select! {
        biased;
        _=read.read(&mut extra)=>return Ok(()),
        result=handle(&engine,&token,&input)=>match result{
            Ok(data)=>json!({"data":data}),Err(e)=>json!({"error":format!("{e:#}")})
        }
    };
    write.write_all(&serde_json::to_vec(&reply)?).await?;
    write.shutdown().await?;
    Ok(())
}
fn accept<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(
    socket: S,
    engine: Engine,
    token: String,
) {
    tokio::spawn(async move {
        let _ = timeout(Duration::from_secs(900), serve(socket, engine, token)).await;
    });
}
pub struct Server {
    handle: tokio::task::JoinHandle<()>,
    socket: Option<PathBuf>,
}
impl Drop for Server {
    fn drop(&mut self) {
        self.handle.abort();
        if let Some(path) = &self.socket {
            let _ = std::fs::remove_file(path);
        }
    }
}
pub fn start(engine: Engine) -> Result<Server> {
    let token = id();
    let file = engine.dir.join("bridge.json");
    #[cfg(windows)]
    {
        use tokio::net::windows::named_pipe::ServerOptions;
        let pipe = format!(r"\\.\pipe\devharbor-{}", id());
        let mut next = ServerOptions::new()
            .first_pipe_instance(true)
            .reject_remote_clients(true)
            .create(&pipe)?;
        config::write(&file, &json!({"pipe":pipe,"token":token}))?;
        let handle = tokio::spawn(async move {
            loop {
                if next.connect().await.is_err() {
                    break;
                }
                let Ok(replacement) = ServerOptions::new()
                    .reject_remote_clients(true)
                    .create(&pipe)
                else {
                    break;
                };
                accept(
                    std::mem::replace(&mut next, replacement),
                    engine.clone(),
                    token.clone(),
                );
            }
        });
        Ok(Server {
            handle,
            socket: None,
        })
    }
    #[cfg(unix)]
    {
        use std::{
            fs,
            os::unix::fs::{FileTypeExt, PermissionsExt},
        };
        let mut pipe = engine.dir.join("mcp.sock");
        if pipe.as_os_str().len() > 100 {
            pipe = PathBuf::from(format!("/tmp/devharbor-{}.sock", id()));
        }
        if fs::symlink_metadata(&pipe).is_ok_and(|s| s.file_type().is_socket()) {
            fs::remove_file(&pipe)?;
        }
        let listener = tokio::net::UnixListener::bind(&pipe)?;
        fs::set_permissions(&pipe, fs::Permissions::from_mode(0o600))?;
        config::write(&file, &json!({"pipe":pipe,"token":token}))?;
        let handle = tokio::spawn(async move {
            while let Ok((conn, _)) = listener.accept().await {
                accept(conn, engine.clone(), token.clone());
            }
        });
        Ok(Server {
            handle,
            socket: Some(pipe),
        })
    }
}
