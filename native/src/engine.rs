use crate::{
    bridge::Reviews,
    config::{self, docker as is_docker, resolve, root, service},
    docker, id, list, now, summary, system, tail_chars, text, tr,
};
use anyhow::{Context, Result, bail, ensure};
use futures_util::future::join_all;
use parking_lot::Mutex;
use serde_json::{Value as V, json};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    ops::Deref,
    path::{Path, PathBuf},
    sync::{Arc, Weak},
};
use tokio::sync::OnceCell;

pub type Notify = Arc<dyn Fn(&str, V) + Send + Sync>;
type Scan = OnceCell<Result<V, String>>;
#[derive(Default)]
struct State {
    data: V,
    busy: HashMap<String, HashMap<String, &'static str>>,
    history: HashMap<String, (String, bool, bool)>,
    errors: HashMap<String, String>,
    events: HashMap<String, VecDeque<V>>,
    pending: HashMap<String, Weak<Scan>>,
    reports: HashMap<String, V>,
}
impl State {
    fn log(&mut self, key: &str, name: &str, message: &str, level: &str) {
        let rows = self.events.entry(key.into()).or_default();
        if rows.len() >= 600 {
            rows.pop_front();
        }
        rows.push_back(json!({"name":name,"message":message,"level":level,"time":now()}));
    }
}
pub struct Inner {
    pub dir: PathBuf,
    pub base: PathBuf,
    pub notify: Notify,
    pub reviews: Reviews,
    pub profiles: V,
    state: Mutex<State>,
}
#[derive(Clone)]
pub struct Engine(Arc<Inner>);
impl Deref for Engine {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}
pub struct Paths {
    pub dir: PathBuf,
    pub record: PathBuf,
    pub log: PathBuf,
    pub err: PathBuf,
}
fn same_dir(a: &Path, b: &Path) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}
impl Engine {
    pub fn new(dir: PathBuf, base: PathBuf, notify: Notify) -> Result<Self> {
        let profiles = config::file(dir.join("profiles.json"))?.unwrap_or_else(|| json!([]));
        let data = config::read_settings(&dir)?;
        let reviews = Reviews::new(notify.clone());
        Ok(Self(Arc::new(Inner {
            dir,
            base,
            notify,
            reviews,
            profiles,
            state: Mutex::new(State {
                data,
                ..Default::default()
            }),
        })))
    }
    pub fn data(&self) -> V {
        self.state.lock().data.clone()
    }
    pub fn setting(&self, key: &str) -> V {
        self.state.lock().data[key].clone()
    }
    pub fn summary(&self, updating: bool) -> V {
        let state = self.state.lock();
        summary::summary(&state.data, &state.reports, updating)
    }
    pub fn busy(&self, key: Option<&str>) -> bool {
        let s = self.state.lock();
        key.map_or(!s.busy.is_empty(), |k| s.busy.contains_key(k))
    }
    pub fn project(&self, key: &str) -> Result<V> {
        config::project(&self.state.lock().data, key).cloned()
    }
    pub fn profile(&self, dir: &Path) -> Option<&V> {
        list(&self.profiles).iter().find(|p| same_dir(root(p), dir))
    }
    fn runtime(&self, p: &V) -> &V {
        self.profile(root(p))
            .map(|prof| &prof["runtime"])
            .unwrap_or(&V::Null)
    }
    pub fn paths(&self, p: &V, name: &str) -> Paths {
        let folder = text(&self.runtime(p)["folder"]);
        let dir = if folder.is_empty() {
            self.dir.join("runtime").join(text(&p["id"]))
        } else {
            root(p).join(folder)
        };
        Paths {
            record: dir.join(format!("{name}.json")),
            log: dir.join(format!("{name}.log")),
            err: dir.join(format!("{name}.err.log")),
            dir,
        }
    }
    async fn records(&self, p: &V) -> Result<HashMap<String, V>> {
        let mut names: Vec<_> = list(&p["services"])
            .iter()
            .filter(|s| !is_docker(s))
            .map(|s| text(&s["name"]))
            .collect();
        let guard = text(&self.runtime(p)["guard"]);
        if config::token(guard) {
            names.push(guard)
        }
        let records = join_all(names.iter().map(|name| async move {
            let record = system::active(&self.paths(p, name).record).await?;
            Ok::<_, anyhow::Error>(record.map(|r| ((*name).to_owned(), r)))
        }))
        .await;
        records.into_iter().filter_map(Result::transpose).collect()
    }
    fn commit(&self, state: &mut State, next: V) -> Result<()> {
        config::write(&self.dir.join("projects.json"), &next)?;
        state.data = next;
        Ok(())
    }
    pub fn settings(&self, interval: u64, mcp: bool, close: bool, language: &str) -> Result<()> {
        ensure!(
            matches!(language, "ru" | "en" | "auto"),
            "{}",
            tr("Неизвестный язык")
        );
        ensure!(
            matches!(interval, 3 | 5 | 10 | 30),
            "{}",
            tr("Недопустимый интервал")
        );
        let mut state = self.state.lock();
        let mut next = state.data.clone();
        next["interval"] = interval.into();
        next["mcp"] = mcp.into();
        next["closeToTray"] = close.into();
        next["language"] = language.into();
        self.commit(&mut state, next)?;
        drop(state);
        if !mcp {
            self.reviews.close("DISABLED");
        }
        Ok(())
    }
    pub fn tabs(&self, key: &str, action: &V) -> Result<V> {
        let mut st = self.state.lock();
        let mut next = st.data.clone();
        let p = next["projects"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|p| p["id"] == key)
            .context(tr("Проект не найден"))?;
        let edited = config::tabs(p.clone(), action)?;
        *p = edited.clone();
        self.commit(&mut st, next)?;
        Ok(edited)
    }

    pub async fn save(
        &self,
        input: &V,
        key: Option<&str>,
        remove: bool,
        approved: Option<&V>,
    ) -> Result<V> {
        let old = key.map(|k| self.project(k)).transpose()?;
        ensure!(
            approved.is_none() || approved == old.as_ref(),
            "{}",
            crate::bridge::failure("CHANGED")
        );
        ensure!(!self.busy(None), "{}", tr("Дождитесь завершения операции"));
        let mut p = if remove {
            V::Null
        } else {
            config::validate(input, old.as_ref())?
        };
        let key = key.map(String::from).unwrap_or_else(id);
        if !remove {
            p["id"] = json!(key);
        }
        if let Some(old) = old.as_ref() {
            if !remove && self.profile(root(old)).is_some() && root(old) != root(&p) {
                bail!("{}", tr("Для смены папки создайте новый проект"));
            }
            let live = self.records(old).await?;
            for s in list(&old["services"]) {
                let name = text(&s["name"]);
                let changed = service(&p, name).map_or(true, |r| {
                    s["type"] != r["type"]
                        || p["root"] != old["root"]
                        || (s["type"] == "image"
                            && docker::container(old, s) != docker::container(&p, r))
                });
                if changed
                    && (live.contains_key(name)
                        || (s["type"] == "image"
                            && docker::select(&docker::inspect(old, s).await?, s)["running"]
                                == true))
                {
                    bail!("{} {name}", tr("Сначала остановите"));
                }
            }
        }
        let mut st = self.state.lock();
        ensure!(
            st.busy.is_empty() && old.as_ref() == config::project(&st.data, &key).ok(),
            "{}",
            tr("Проект изменился. Обновите список")
        );
        if !remove && self.profile(root(&p)).is_some() {
            ensure!(
                !list(&st.data["projects"])
                    .iter()
                    .any(|q| q["id"] != key && same_dir(root(q), root(&p))),
                "{}",
                tr("Этот локальный профиль уже добавлен")
            );
        }
        let mut data = st.data.clone();
        let rows = data["projects"].as_array_mut().unwrap();
        if let Some(i) = rows.iter().position(|v| v["id"] == key) {
            if remove {
                rows.remove(i);
            } else {
                rows[i] = p;
            }
        } else if !remove {
            rows.push(p);
        }
        self.commit(&mut st, data)?;
        st.pending.remove(&key);
        st.reports.remove(&key);
        if remove {
            st.events.remove(&key);
            let prefix = format!("{key}/");
            st.history.retain(|k, _| !k.starts_with(&prefix));
            st.errors.retain(|k, _| !k.starts_with(&prefix));
        }
        Ok(if remove { V::Null } else { key.into() })
    }

    pub async fn status(&self, key: &str) -> Result<V> {
        // UI, tray and agents share one in-flight inspection per project.
        let (p, cell) = {
            let mut st = self.state.lock();
            let p = config::project(&st.data, key)?.clone();
            let cell = st
                .pending
                .get(key)
                .and_then(Weak::upgrade)
                .unwrap_or_else(|| {
                    let c = Arc::new(OnceCell::new());
                    st.pending.insert(key.into(), Arc::downgrade(&c));
                    c
                });
            (p, cell)
        };
        cell.get_or_init(|| async { self.scan(&p).await.map_err(|e| format!("{e:#}")) })
            .await
            .clone()
            .map_err(anyhow::Error::msg)
    }
    async fn scan(&self, p: &V) -> Result<V> {
        let key = text(&p["id"]);
        let services = list(&p["services"]);
        let runtime = self.runtime(p);
        let mut groups = HashMap::new();
        for s in services.iter().filter(|v| is_docker(v)) {
            groups.entry(docker::group_key(s)).or_insert(s);
        }
        let containers = join_all(groups.into_iter().map(|(k, s)| async move {
            (
                k,
                docker::inspect(p, s)
                    .await
                    .map_err(|e| tail_chars(&format!("{e:#}"), 1800).to_string()),
            )
        }));
        let (records, branch, results) = tokio::join!(
            self.records(p),
            system::capture("git", &["branch", "--show-current"], root(p), 4),
            containers
        );
        let records = records?;
        let results: HashMap<_, _> = results.into_iter().collect();
        let pending = services.iter().map(|s| {
            let (info, error) = match results.get(&docker::group_key(s)).filter(|_| is_docker(s)) {
                Some(Ok(rows)) => (docker::select(rows, s), String::new()),
                Some(Err(e)) => (V::Null, e.clone()),
                None => (V::Null, String::new()),
            };
            let port = s["port"]
                .as_u64()
                .filter(|n| *n > 0)
                .or_else(|| info["ports"][0].as_u64())
                .unwrap_or_default() as u16;
            async move {
                (
                    s,
                    port,
                    system::probe(port, text(&s["health"])).await,
                    info,
                    error,
                )
            }
        });
        let inspected = join_all(pending).await;
        let mut st = self.state.lock();
        let mut states = Vec::new();
        for (s, port, tcp, info, error) in inspected {
            let name = text(&s["name"]);
            let addr = format!("{key}/{name}");
            let record = records.get(name).unwrap_or(&V::Null);
            let op = st.busy.get(key).and_then(|b| b.get(name)).copied();
            let failure = st.errors.get(&addr).cloned().unwrap_or_default();
            let active = !record.is_null() || info["running"] == true;
            let external = !active && tcp["open"] == true;
            let legacy = !runtime["version"].is_null()
                && !record.is_null()
                && record["Stack"] != runtime["version"];
            let mut state = op.unwrap_or(if !error.is_empty() {
                "unknown"
            } else if legacy {
                "legacy"
            } else if external {
                "external"
            } else if info["failed"] == true {
                "error"
            } else if info["starting"] == true
                || (active && !is_docker(s) && port != 0 && tcp["open"] != true)
            {
                "starting"
            } else if active {
                "running"
            } else if !failure.is_empty() {
                "error"
            } else {
                "stopped"
            });
            let since = if !record.is_null() {
                system::since(text(&record["StartTicks"]))
            } else {
                info["since"].as_i64()
            };
            let health = if !active && !external {
                &V::Null
            } else if !info["health"].is_null() {
                &info["health"]
            } else {
                &tcp["health"]
            };
            let mut detail = [
                &error[..],
                &failure,
                if legacy {
                    tr("Предыдущая версия профиля")
                } else {
                    ""
                },
                if external {
                    tr("Порт занят внешним процессом")
                } else {
                    ""
                },
                text(&info["detail"]),
                text(&tcp["detail"]),
            ]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
            let bad = info["bad"] == true || tcp["bad"] == true || info["failed"] == true;
            if st
                .history
                .get(&addr)
                .is_some_and(|(_, was, stopping)| *was && !*stopping)
                && !active
                && !is_docker(s)
                && op.is_none()
                && !external
                && failure.is_empty()
                && !st.busy.contains_key(key)
            {
                state = "error";
                detail = tr("Процесс завершился. Проверьте логи").into();
                st.errors.insert(addr.clone(), detail.clone());
            }
            let stamp = format!("{}:{}:{}:{}", state, health, tcp["open"], bad);
            if st
                .history
                .get(&addr)
                .is_none_or(|(prev, _, _)| *prev != stamp)
            {
                st.history
                    .insert(addr, (stamp, active, op == Some("stopping")));
                let failed = !error.is_empty() || !failure.is_empty() || bad || state == "error";
                let msg = if !error.is_empty() {
                    error
                } else if !failure.is_empty() {
                    failure
                } else {
                    let mut parts = vec![
                        match text(&s["type"]) {
                            "image" => "Docker",
                            "compose" => "Docker Compose",
                            "spring" => "Spring Boot",
                            _ => tr("Процесс"),
                        }
                        .to_owned(),
                    ];
                    if let Some(pid) = record["Id"].as_u64() {
                        parts.push(format!("PID {pid}"));
                    }
                    if port != 0 {
                        parts.push(format!(
                            "TCP :{port} {}",
                            if tcp["open"] == true {
                                tr("доступен")
                            } else {
                                tr("закрыт")
                            }
                        ));
                    }
                    if info["health"].is_string() {
                        parts.push(format!("Health: {}", text(&info["health"])));
                    }
                    if tcp["detail"].is_string() {
                        parts.push(text(&tcp["detail"]).into());
                    }
                    if state != "running" {
                        parts.push(summary::label(state).into());
                    }
                    parts.join("  /  ")
                };
                st.log(
                    key,
                    name,
                    &msg,
                    if failed {
                        "ERROR"
                    } else if external {
                        "WARN"
                    } else {
                        "INFO"
                    },
                );
            }
            states.push(json!({"name":name,"state":state,"active":active,"port":port,"open":tcp["open"],"ports":info["ports"],
                "health":health,"bad":bad,"detail":detail,"since":since,"pid":record["Id"],"host":tcp["host"]}));
        }
        let mut report = json!({"states":states,"time":now()});
        if config::project(&st.data, key).ok() == Some(p) {
            st.reports.insert(key.into(), report.clone());
        }
        report["branch"] = branch.unwrap_or_default().into();
        report["busy"] = st.busy.contains_key(key).into();
        report["legacy"] = records.contains_key(text(&runtime["guard"])).into();
        report["events"] = st
            .events
            .get(key)
            .map(|v| json!(v))
            .unwrap_or_else(|| json!([]));
        Ok(report)
    }
    pub async fn logs(&self, key: &str, name: &str) -> Result<String> {
        let p = self.project(key)?;
        let s = service(&p, name)?;
        if is_docker(s) {
            return docker::logs(&p, s).await;
        }
        let files = self.paths(&p, name);
        Ok([system::tail(&files.log)?, system::tail(&files.err)?]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n"))
    }

    pub async fn action(&self, key: &str, op: &str, names: &V, approved: Option<&V>) -> Result<()> {
        ensure!(
            matches!(op, "start" | "stop" | "restart"),
            "{}",
            tr("Неизвестная операция")
        );
        let p = {
            let mut st = self.state.lock();
            ensure!(!st.busy.contains_key(key), "{}", tr("Проект занят"));
            let p = config::project(&st.data, key)?.clone();
            ensure!(
                approved.is_none_or(|current| current == &p),
                "{}",
                crate::bridge::failure("CHANGED")
            );
            st.busy.insert(key.into(), HashMap::new());
            p
        };
        struct Busy(Engine, String);
        impl Drop for Busy {
            fn drop(&mut self) {
                let mut st = self.0.state.lock();
                st.busy.remove(&self.1);
                st.pending.remove(&self.1);
            }
        }
        let _busy = Busy(self.clone(), key.into());
        let mut selected: Vec<_> = list(&p["services"])
            .iter()
            .filter(|s| names.is_null() || list(names).contains(&s["name"]))
            .collect();
        ensure!(
            !selected.is_empty()
                && (names.is_null() || names.is_array() && selected.len() == list(names).len()),
            "{}",
            tr("Проверьте список сервисов")
        );
        selected.sort_by_key(|s| !is_docker(s));
        let runtime = self.runtime(&p);
        if op != "stop" && !runtime.is_null() {
            let live = self.records(&p).await?;
            ensure!(
                !live.contains_key(text(&runtime["guard"]))
                    && (runtime["version"].is_null()
                        || live.values().all(|r| r["Stack"] == runtime["version"])),
                "{}",
                tr("Остановите прежний стек в исходной консоли")
            );
        }
        let mut errors = Vec::new();
        if op != "start" {
            for s in selected.iter().rev() {
                if let Err(e) = self.perform(&p, s, false).await {
                    errors.push(e.to_string());
                }
            }
        }
        if op != "stop" && errors.is_empty() {
            for s in selected {
                if let Err(e) = self.perform(&p, s, true).await {
                    errors.push(e.to_string());
                    if is_docker(s) {
                        break;
                    }
                }
            }
        }
        ensure!(errors.is_empty(), "{}", errors.join("\n"));
        Ok(())
    }
    async fn perform(&self, p: &V, s: &V, start: bool) -> Result<()> {
        let key = text(&p["id"]);
        let name = text(&s["name"]);
        let addr = format!("{key}/{name}");
        {
            let mut st = self.state.lock();
            st.errors.remove(&addr);
            st.busy
                .get_mut(key)
                .unwrap()
                .insert(name.into(), if start { "starting" } else { "stopping" });
            st.log(
                key,
                name,
                if start {
                    tr("Запрос запуска")
                } else {
                    tr("Запрос остановки")
                },
                "INFO",
            );
        }
        let result = if is_docker(s) {
            docker::action(p, s, start).await
        } else if start {
            self.start_local(p, s).await
        } else {
            self.stop_local(p, name).await
        };
        let mut st = self.state.lock();
        st.busy.get_mut(key).unwrap().remove(name);
        if let Err(e) = result {
            let message = tail_chars(&format!("{e:#}"), 1800).to_owned();
            st.errors.insert(addr, message.clone());
            st.log(key, name, &message, "ERROR");
            bail!("{name}: {message}");
        }
        if !start {
            st.history.remove(&addr);
        }
        Ok(())
    }
    async fn stop_local(&self, p: &V, name: &str) -> Result<()> {
        let path = self.paths(p, name).record;
        if let Some(record) = system::active(&path).await? {
            system::stop(&record).await?;
            if config::file(&path)?.as_ref() == Some(&record) {
                fs::remove_file(path)?;
            }
        }
        Ok(())
    }
    async fn start_local(&self, p: &V, s: &V) -> Result<()> {
        let key = text(&p["id"]).to_owned();
        let name = text(&s["name"]).to_owned();
        let files = self.paths(p, &name);
        if system::active(&files.record).await?.is_some() {
            return Ok(());
        }
        let port = s["port"].as_u64().unwrap_or_default() as u16;
        ensure!(
            system::probe(port, "").await["open"] != true,
            "{} {port} {}",
            tr("Порт"),
            tr("уже занят")
        );
        let cwd = resolve(root(p), text(&s["dir"]));
        system::prepare(&self.dir, p, s, &cwd).await?;
        fs::create_dir_all(&files.dir)?;
        let mut child = system::launch(s, &cwd, &files.log, &files.err)?;
        let pid = child.id().context("Missing PID")?;
        let failure = tr("Процесс завершился при запуске. Проверьте логи");
        let Some(ticks) = system::identity(pid).await else {
            let _ = child.kill().await;
            bail!("{failure}");
        };
        ensure!(child.try_wait()?.is_none(), "{failure}");
        let record = json!({"Id":pid,"StartTicks":ticks,"Stack":self.runtime(p)["version"].as_str().unwrap_or("devharbor-v1")});
        if let Err(e) = config::write(&files.record, &record) {
            let _ = system::stop(&record).await;
            let _ = child.kill().await;
            return Err(e);
        }
        let engine = Arc::downgrade(&self.0);
        tokio::spawn(async move {
            let Ok(exit) = child.wait().await else { return };
            let Some(engine) = engine.upgrade() else {
                return;
            };
            let mut st = engine.state.lock();
            if !st.busy.contains_key(&key)
                && config::file(&files.record).ok().flatten().as_ref() == Some(&record)
            {
                let msg = format!(
                    "{} {}",
                    tr("Процесс завершился, код"),
                    exit.code().unwrap_or(-1)
                );
                if !exit.success() {
                    st.errors.insert(format!("{key}/{name}"), msg.clone());
                }
                st.log(
                    &key,
                    &name,
                    &msg,
                    if exit.success() { "INFO" } else { "ERROR" },
                );
            }
        });
        Ok(())
    }

    pub async fn refresh(&self, force: bool) {
        use futures_util::{StreamExt, stream};
        let stale = {
            let st = self.state.lock();
            list(&st.data["projects"])
                .iter()
                .filter(|p| !list(&p["services"]).is_empty())
                .map(|p| text(&p["id"]).to_owned())
                .filter(|key| {
                    force
                        || st.reports.get(key).is_none_or(|r| {
                            now().saturating_sub(r["time"].as_u64().unwrap_or_default()) > 4000
                        })
                })
                .collect::<Vec<_>>()
        };
        stream::iter(stale)
            .for_each_concurrent(2, |key| async move {
                if self.status(&key).await.is_err() {
                    self.state
                        .lock()
                        .reports
                        .insert(key, json!({"failed":true,"time":now()}));
                }
            })
            .await;
    }
}
