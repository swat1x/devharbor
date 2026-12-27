use crate::{list, text, tr};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use unicode_normalization::UnicodeNormalization;

pub fn file(path: impl AsRef<Path>) -> Result<Option<V>> {
    let path = path.as_ref();
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(
            serde_json::from_str(s.trim_start_matches('\u{feff}'))
                .with_context(|| path.display().to_string())?,
        )),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| path.display().to_string()),
    }
}
pub fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    let dir = path.parent().context("Missing parent")?;
    fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(data)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}
pub fn write(path: &Path, data: &V) -> Result<()> {
    atomic(path, &serde_json::to_vec_pretty(data)?)
}

pub fn read_settings(dir: &Path) -> Result<V> {
    let path = dir.join("projects.json");
    let mut data = match file(&path)? {
        Some(d) => d,
        None => {
            let defaults =
                json!({"projects":[],"interval":5,"mcp":true,"closeToTray":true,"language":"auto"});
            write(&path, &defaults)?;
            defaults
        }
    };
    for p in data["projects"]
        .as_array_mut()
        .context("Invalid projects.json")?
    {
        // Stored projects may be on disconnected external drives. Never discard
        // them, revalidate paths only on explicit edits.
        ensure!(token(text(&p["id"])), "Invalid project id");
        for s in list(&p["services"]) {
            ensure!(token(text(&s["name"])), "Invalid stored service name");
        }
        normalize(p)?;
    }
    if data["closeToTray"].is_null() {
        data["closeToTray"] = true.into();
    }
    if data["language"].is_null() {
        data["language"] = "auto".into();
    }
    Ok(data)
}
pub fn token(s: &str) -> bool {
    (1..=81).contains(&s.len())
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"_.-".contains(&x))
}
pub fn docker(s: &V) -> bool {
    matches!(text(&s["type"]), "compose" | "image")
}
pub fn root(p: &V) -> &Path {
    Path::new(text(&p["root"]))
}
pub fn resolve(dir: &Path, rel: &str) -> PathBuf {
    let path = dir.join(rel);
    std::path::absolute(&path).unwrap_or(path)
}
pub fn project<'a>(data: &'a V, key: &str) -> Result<&'a V> {
    list(&data["projects"])
        .iter()
        .find(|p| p["id"] == key)
        .context(tr("Проект не найден"))
}
pub fn service<'a>(p: &'a V, name: &str) -> Result<&'a V> {
    list(&p["services"])
        .iter()
        .find(|s| s["name"] == name)
        .context(tr("Сервис не найден"))
}
fn key(s: &str) -> String {
    s.trim().nfc().collect::<String>().to_lowercase()
}
pub fn normalize(p: &mut V) -> Result<()> {
    ensure!(
        p.get("groups").is_none()
            || p["groups"].is_array()
                && list(&p["groups"])
                    .iter()
                    .all(|v| !text(v).trim().is_empty()),
        "{}",
        tr("Укажите список названий вкладок")
    );
    let mut ordered = Vec::new();
    let mut seen = std::collections::HashMap::new();
    for g in list(&p["groups"])
        .iter()
        .chain(list(&p["services"]).iter().map(|s| &s["group"]))
    {
        let name = text(g).trim();
        if !name.is_empty() && !seen.contains_key(&key(name)) {
            ordered.push(name.to_owned());
            seen.insert(key(name), name.to_owned());
        }
    }
    ensure!(
        ordered.len() <= 200,
        "{}",
        tr("Не больше 200 вкладок в проекте")
    );
    for s in p["services"].as_array_mut().context("Expected services")? {
        let name = seen
            .get(&key(text(&s["group"])))
            .cloned()
            .unwrap_or_default();
        s["group"] = name.into();
    }
    p["groups"] = json!(ordered);
    Ok(())
}
fn port(v: &V) -> Option<u16> {
    if v.is_null() || v == "" {
        Some(0)
    } else if let Some(n) = v.as_u64() {
        u16::try_from(n).ok()
    } else {
        text(v).parse::<u16>().ok()
    }
}

pub fn validate(data: &V, old: Option<&V>) -> Result<V> {
    let dir = Path::new(text(&data["root"]).trim());
    ensure!(
        dir.is_absolute() && dir.is_dir(),
        "{}",
        tr("Выберите существующую папку проекта")
    );
    let name = text(&data["name"]).trim();
    ensure!(!name.is_empty(), "{}", tr("Укажите имя проекта"));
    let rows = list(&data["services"]);
    ensure!(
        data["services"].is_array() && rows.len() <= 150,
        "{}",
        tr("Укажите массив services (до 150 сервисов)")
    );
    let mut seen = HashSet::new();
    let mut services = Vec::new();
    for service in rows {
        let get = |field: &str| text(&service[field]).trim();
        let name = get("name");
        ensure!(
            token(name) && seen.insert(name.to_ascii_lowercase()),
            "{}",
            tr("Имя сервиса должно быть уникальным. Используйте латиницу, цифры, дефис, точку и _")
        );
        let kind = get("type");
        ensure!(
            matches!(kind, "compose" | "image" | "spring" | "process"),
            "{} {name}",
            tr("Неизвестный тип сервиса")
        );
        let number = port(&service["port"])
            .with_context(|| format!("{} {name}", tr("Недопустимый порт")))?;
        let env = if service["env"].is_null() {
            json!({})
        } else {
            service["env"].clone()
        };
        for (k, v) in env.as_object().context(tr("env должен быть объектом"))? {
            ensure!(
                k != "__proto__"
                    && !k.is_empty()
                    && !k.as_bytes()[0].is_ascii_digit()
                    && k.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
                    && v.is_string()
                    && !text(v).contains('\0'),
                "{} {k}",
                tr("Недопустимая переменная")
            );
        }
        let health = get("health");
        ensure!(
            health.is_empty()
                || number > 0
                    && health.starts_with('/')
                    && !health.starts_with("//")
                    && !health.contains(['\\', '#'])
                    && !health.chars().any(|c| c.is_whitespace() || c.is_control()),
            "{}",
            tr("Для HTTP-проверки укажите порт и путь от /")
        );
        let group = match get("group") {
            "" if service["group"] != "" => {
                if matches!(kind, "image" | "compose") {
                    tr("Инфраструктура")
                } else {
                    "Backend"
                }
            }
            g => g,
        };
        let mut row = json!({"name":name,"type":kind,"group":group,"description":get("description"),"port":number,"health":health,"env":env});
        match kind {
            "compose" => {
                let svc = match get("service") {
                    "" => name,
                    n => n,
                };
                ensure!(
                    !get("file").is_empty() && token(svc),
                    "{}",
                    tr("Нужны файл Compose и имя сервиса")
                );
                row["service"] = svc.into();
                row["file"] = get("file").into();
            }
            "image" => {
                let image = get("image");
                ensure!(
                    !image.is_empty()
                        && image.as_bytes()[0].is_ascii_alphanumeric()
                        && image
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b".:@/_-".contains(&c)),
                    "{}",
                    tr("Неверное имя образа")
                );
                let t = port(&service["target"]).context(tr("Укажите порт контейнера"))?;
                let target = if service["target"].is_null()
                    || service["target"] == 0
                    || service["target"] == ""
                {
                    number
                } else {
                    t
                };
                ensure!(
                    number == 0 || target > 0,
                    "{}",
                    tr("Укажите порт контейнера")
                );
                row["target"] = target.into();
                row["image"] = image.into();
            }
            _ => {
                let command = get("command");
                ensure!(
                    !command.is_empty() && !command.contains('\0'),
                    "{} {name}",
                    tr("Укажите команду запуска")
                );
                row["command"] = command.into();
                row["dir"] = match get("dir") {
                    "" => ".",
                    d => d,
                }
                .into();
                if !service["prepare"].is_null() && service["prepare"] != "" {
                    ensure!(
                        token(text(&service["prepare"])),
                        "{}",
                        tr("Недопустимое имя подготовительного скрипта")
                    );
                    row["prepare"] = service["prepare"].clone();
                }
            }
        }
        if !get("label").is_empty() {
            row["label"] = get("label").chars().take(100).collect::<String>().into();
        }
        if token(get("preset")) {
            row["preset"] = get("preset").into();
        }
        services.push(row);
    }
    let mut out = json!({"name":name,"root":std::path::absolute(dir)?,"services":services});
    if let Some(g) = data
        .get("groups")
        .filter(|v| !v.is_null())
        .or_else(|| old.and_then(|p| p.get("groups")))
    {
        out["groups"] = g.clone();
    }
    normalize(&mut out)?;
    Ok(out)
}

pub fn tabs(mut p: V, a: &V) -> Result<V> {
    let op = text(&a["type"]);
    let tab = text(&a["tab"]);
    let dest = text(&a["target"]);
    let mut groups = list(&p["groups"]).to_vec();
    let idx = groups.iter().position(|v| v == tab);
    let require = tr("Вкладка не найдена. Обновите список.");
    if !matches!(op, "move" | "create") {
        ensure!(idx.is_some(), "{require}");
    }
    if matches!(op, "move" | "delete") {
        ensure!(
            a["target"].is_string() && (dest.is_empty() || groups.iter().any(|v| v == dest)),
            "{require}"
        );
    }
    let mut name = "";
    if matches!(op, "create" | "rename") {
        name = if op == "create" { tab } else { dest }.trim();
        ensure!(
            !name.is_empty() && name.encode_utf16().count() <= 60 && !name.chars().any(|c| c < ' '),
            "{}",
            tr("Введите название от 1 до 60 символов")
        );
        ensure!(
            !matches!(
                key(name).as_str(),
                "все" | "всё" | "без вкладки" | "all" | "unassigned"
            ),
            "{}",
            tr("Это название зарезервировано. Выберите другое.")
        );
        ensure!(
            !groups
                .iter()
                .any(|g| (op == "create" || g != tab) && key(text(g)) == key(name)),
            "{}",
            tr("Такая вкладка уже есть")
        );
    }
    let names = list(&a["names"]);
    if matches!(op, "members" | "move") || (op == "create" && !a["names"].is_null()) {
        ensure!(
            a["names"].is_array() && names.iter().all(|n| service(&p, text(n)).is_ok()),
            "{}",
            tr("Сервис не найден")
        );
    }
    match op {
        "create" => groups.push(name.into()),
        "rename" => groups[idx.unwrap()] = name.into(),
        "delete" => {
            ensure!(dest != tab, "{}", tr("Выберите другую вкладку"));
            groups.remove(idx.unwrap());
        }
        "order" => {
            let pos = a["target"]
                .as_u64()
                .filter(|n| *n < groups.len() as u64)
                .context(tr("Проверьте позицию вкладки"))? as usize;
            let v = groups.remove(idx.unwrap());
            groups.insert(pos, v);
        }
        "members" | "move" => {}
        _ => bail!("{}", tr("Действие с вкладкой не поддерживается")),
    }
    for s in p["services"].as_array_mut().context("Expected services")? {
        let selected = names.contains(&s["name"]);
        let group = match op {
            "move" if selected => dest,
            "members" if selected => tab,
            "members" if s["group"] == tab => "",
            "create" if selected => name,
            "rename" if s["group"] == tab => name,
            "delete" if s["group"] == tab => dest,
            _ => continue,
        };
        s["group"] = group.into();
    }
    p["groups"] = V::Array(groups);
    normalize(&mut p)?;
    Ok(p)
}
