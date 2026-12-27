use crate::{
    config::{self, resolve},
    engine::Engine,
    list, system, text, tr,
};
use anyhow::{Context, Result, ensure};
use regex::Regex;
use serde_json::{Value as V, json};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::LazyLock,
};
use url::Url;

fn local_file(path: &Path) -> bool {
    path.symlink_metadata()
        .is_ok_and(|s| s.is_file() && s.len() <= 1_000_000)
}
pub fn import(path: &Path, root: &Path, name: &str) -> Result<V> {
    ensure!(local_file(path), "{}", tr("Файл больше 1 МБ"));
    let services = config::file(path)?.context("Missing file")?;
    ensure!(
        services.is_array() && list(&services).iter().all(|s| s["name"].is_string()),
        "{}",
        tr("Нужен список сервисов DevHarbor")
    );
    config::validate(&json!({"root":root,"name":name,"services":services}), None)
}
pub fn discover(e: &Engine, root: &Path) -> V {
    let name = root.file_name().unwrap_or_default().to_string_lossy();
    if let Some(p) = e.profile(root) {
        return json!({"root":root,"name":p["name"],"services":p["services"]});
    }
    let mut p = json!({"name":name,"root":root,"services":[]});
    let path = root.join("devharbor.json");
    if path.symlink_metadata().is_ok_and(|s| s.is_file()) {
        match import(&path, root, &name) {
            Ok(mut valid) => {
                valid["manifest"] = true.into();
                return valid;
            }
            Err(err) => {
                p["warning"] =
                    format!("{} {err:#}", tr("Не удалось прочитать devharbor.json.")).into();
                return p;
            }
        }
    }
    for prefix in ["", "infra/", "docker/"] {
        for name in [
            "compose.yaml",
            "compose.yml",
            "docker-compose.yaml",
            "docker-compose.yml",
        ] {
            let file = format!("{prefix}{name}");
            if root.join(&file).exists() {
                p["suggest"] = file.into();
                return p;
            }
        }
    }
    p
}
pub fn inspect(root: &Path, dir: &str) -> V {
    let folder = resolve(root, dir);
    let Ok(items) = fs::read_dir(&folder) else {
        return V::Null;
    };
    let mut files: Vec<String> = items
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    files.sort();
    let has = |file: &str| files.iter().any(|f| f == file);
    let read = |name: &str| {
        let p = folder.join(name);
        if has(name) && local_file(&p) {
            fs::read_to_string(p)
                .unwrap_or_default()
                .trim_start_matches('\u{feff}')
                .to_owned()
        } else {
            String::new()
        }
    };
    let pkg = serde_json::from_str::<V>(&read("package.json")).unwrap_or_default();
    let safe = |s: &str, colons: bool| {
        !s.is_empty()
            && (s.as_bytes()[0].is_ascii_alphanumeric() || s.starts_with('_'))
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b) || (colons && b == b':'))
    };
    let scripts: Vec<_> = pkg["scripts"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.iter())
        .filter(|(k, v)| safe(k, true) && v.is_string())
        .map(|(k, _)| k.as_str())
        .collect();
    let manager = ["pnpm", "yarn", "bun", "npm"]
        .into_iter()
        .find(|m| text(&pkg["packageManager"]).starts_with(&format!("{m}@")))
        .unwrap_or_else(|| {
            if has("pnpm-lock.yaml") {
                "pnpm"
            } else if has("yarn.lock") {
                "yarn"
            } else if has("bun.lock") || has("bun.lockb") {
                "bun"
            } else {
                "npm"
            }
        });
    let web = [
        "nuxt",
        "next",
        "vite",
        "react",
        "vue",
        "@angular/core",
        "@sveltejs/kit",
    ]
    .into_iter()
    .find(|k| pkg["dependencies"].get(*k).is_some() || pkg["devDependencies"].get(*k).is_some());
    let compose: Vec<_> = files
        .iter()
        .filter(|f| {
            matches!(
                f.to_ascii_lowercase().as_str(),
                "compose.yaml" | "compose.yml" | "docker-compose.yaml" | "docker-compose.yml"
            )
        })
        .map(|file| {
            if dir == "." {
                PathBuf::from(file)
            } else {
                Path::new(dir).join(file)
            }
        })
        .collect();
    let python: Vec<_> = files
        .iter()
        .map(String::as_str)
        .filter(|n| safe(n, false) && n.ends_with(".py"))
        .collect();
    let js: Vec<_> = files
        .iter()
        .map(String::as_str)
        .filter(|n| safe(n, false) && [".js", ".mjs", ".cjs"].iter().any(|ext| n.ends_with(ext)))
        .collect();
    let py_main = ["main.py", "app.py", "server.py"]
        .into_iter()
        .find(|s| has(s));
    let js_main = ["server.mjs", "index.js", "server.js", "app.js", "index.mjs"]
        .into_iter()
        .find(|s| has(s));
    let python_entry = py_main.or_else(|| python.first().copied());
    let js_entry = js_main.or_else(|| js.first().copied());
    let py = [".venv", "venv"]
        .iter()
        .map(|n| {
            if cfg!(windows) {
                format!(r"{n}\Scripts\python.exe")
            } else {
                format!("./{n}/bin/python")
            }
        })
        .find(|path| folder.join(path).is_file())
        .unwrap_or_else(|| if cfg!(windows) { "python" } else { "python3" }.into());
    let hints = [
        read("requirements.txt"),
        read("pyproject.toml"),
        read(python_entry.unwrap_or("")),
    ]
    .join("\n")
    .to_lowercase();
    let wrapper = |file: &str, cmd: &str| {
        if has(file) {
            if cfg!(windows) {
                file.to_owned()
            } else {
                format!("./{file}")
            }
        } else if dir != "." && folder.join("..").join(file).is_file() {
            Path::new("..").join(file).to_string_lossy().to_string()
        } else {
            cmd.to_owned()
        }
    };
    let gradle = wrapper(
        if cfg!(windows) {
            "gradlew.bat"
        } else {
            "gradlew"
        },
        "gradle",
    );
    let mvn = wrapper(if cfg!(windows) { "mvnw.cmd" } else { "mvnw" }, "mvn");
    let title = folder.file_name().unwrap_or_default().to_string_lossy();
    static BAD: LazyLock<Regex> = LazyLock::new(|| Regex::new("[^a-zA-Z0-9_.-]+").unwrap());
    let base = pkg["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or(&title)
        .rsplit('/')
        .next()
        .unwrap_or_default();
    let cleaned = BAD.replace_all(base, "-");
    let name = cleaned
        .trim_start_matches(|c: char| !c.is_ascii_alphanumeric())
        .chars()
        .take(65)
        .collect::<String>();
    let run = ["dev", "start", "serve", "start:dev", "preview"]
        .into_iter()
        .find(|s| scripts.contains(s));
    let mut detected = Vec::new();
    if run.is_some() {
        detected.push(match web {
            Some("nuxt") => "nuxt",
            Some("next") => "next",
            Some(_) => "vite",
            None => "node",
        });
    } else if js_main.is_some() {
        detected.push("js");
    }
    if has("manage.py") {
        detected.push("django");
    } else if hints.contains("fastapi") {
        detected.push("fastapi");
    } else if hints.contains("flask") {
        detected.push("flask");
    } else if py_main.is_some() {
        detected.push("python");
    }
    if ["build.gradle", "build.gradle.kts", "pom.xml"]
        .iter()
        .map(|f| read(f))
        .any(|s| s.contains("spring-boot") || s.contains("org.springframework.boot"))
    {
        detected.push("spring");
    }
    if has("go.mod") {
        detected.push("go");
    }
    if files.iter().any(|f| f.ends_with(".csproj")) {
        detected.push("dotnet");
    }
    json!({"name":if name.is_empty(){"service"}else{&name},"title":title,"dir":dir,"detected":detected,"composeFiles":compose,
        "manager":manager,"scripts":scripts,"run":run,"pythonFiles":python,"jsFiles":js,"pythonEntry":python_entry,"jsEntry":js_entry,
        "py":py,"gradle":gradle,"mvn":mvn,"springBuild":if has("pom.xml"){"maven"}else{"gradle"}})
}
pub fn scan(root: &Path) -> V {
    let mut folders = Vec::new();
    let mut todo = vec![".".to_string()];
    let mut index = 0;
    while index < todo.len() && index < 70 {
        let dir = todo[index].clone();
        index += 1;
        let found = inspect(root, &dir);
        if found.is_null() {
            continue;
        }
        if dir == "."
            || ["detected", "composeFiles", "scripts"]
                .iter()
                .any(|k| !list(&found[*k]).is_empty())
        {
            folders.push(found);
        }
        if matches!(
            dir.to_lowercase().as_str(),
            "." | "apps"
                | "services"
                | "packages"
                | "backend"
                | "frontend"
                | "src"
                | "examples"
                | "modules"
        ) {
            let Ok(entries) = fs::read_dir(root.join(&dir)) else {
                continue;
            };
            let mut names: Vec<_> = entries
                .flatten()
                .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
                .filter_map(|e| e.file_name().into_string().ok())
                .collect();
            names.sort();
            for n in names {
                if todo.len() >= 70 {
                    break;
                }
                if n.starts_with('.')
                    || matches!(
                        n.as_str(),
                        "node_modules"
                            | "build"
                            | "coverage"
                            | "target"
                            | "dist"
                            | "vendor"
                            | "venv"
                            | "out"
                            | "env"
                            | "__pycache__"
                    )
                {
                    continue;
                }
                todo.push(if dir == "." {
                    n
                } else {
                    Path::new(&dir).join(n).to_string_lossy().to_string()
                });
            }
        }
    }
    V::Array(folders)
}

pub fn public_url(raw: &str) -> Result<Url> {
    let message = tr("Нужен публичный HTTPS URL без авторизации");
    ensure!(
        raw.starts_with("https://")
            && !raw.contains(['@', '?', '#', '\\'])
            && !raw.chars().any(|c| c.is_whitespace() || c.is_control()),
        "{message}"
    );
    let url = Url::parse(raw).context(message)?;
    ensure!(
        url.username().is_empty() && url.password().is_none() && url.path() != "/",
        "{message}"
    );
    Ok(url)
}
pub async fn clone_repo(raw: &str, parent: &Path) -> Result<V> {
    let url = public_url(raw)?;
    let name = url
        .path()
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim_end_matches(".git");
    ensure!(
        !name.trim_matches('.').is_empty()
            && name
                .bytes()
                .all(|x| x.is_ascii_alphanumeric() || b"_.-".contains(&x)),
        "{}",
        tr("Проверьте имя репозитория")
    );
    let dest = parent.join(name);
    ensure!(!dest.exists(), "{}", tr("Папка уже существует"));
    let mut cmd = system::program("git");
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_ASKPASS", "")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .env("GIT_ALLOW_PROTOCOL", "https")
        .args([
            "-c",
            "credential.helper=",
            "-c",
            "core.askPass=",
            "-c",
            "http.extraHeader=",
            "clone",
            "--depth",
            "1",
            "--",
            url.as_str(),
        ])
        .arg(&dest);
    system::output(&mut cmd, 240, false).await?;
    Ok(json!(dest))
}
async fn git(dir: &Path, args: &[&str]) -> Result<String> {
    system::output(
        system::program("git")
            .env("GIT_TERMINAL_PROMPT", "0")
            .current_dir(dir)
            .arg("--no-optional-locks")
            .args(args),
        8,
        false,
    )
    .await
}
pub fn web_links(remote: &str, branch: &str) -> V {
    use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
    const ENCODE: &AsciiSet = &NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'.')
        .remove(b'_')
        .remove(b'~')
        .remove(b'/');
    static SSH: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^(?:[^/@:\s]+@)?([\w.-]+):([^/].*)$").unwrap());
    let raw = SSH.replace(remote, "https://$1/$2");
    let Ok(url) = Url::parse(&raw) else {
        return json!({});
    };
    let Some(host) = url.host_str() else {
        return json!({});
    };
    if !matches!(url.scheme(), "https" | "http" | "ssh") {
        return json!({});
    }
    let port = if url.scheme() == "https" {
        url.port().map(|p| format!(":{p}")).unwrap_or_default()
    } else {
        String::new()
    };
    let repo = format!(
        "https://{host}{port}{}",
        url.path().trim_end_matches('/').trim_end_matches(".git")
    );
    let prefix = match host {
        "github.com" => "/tree/",
        "bitbucket.org" => "/src/",
        h if h.contains("gitlab") => "/-/tree/",
        _ => "",
    };
    let link = (!branch.is_empty() && !prefix.is_empty())
        .then(|| format!("{repo}{prefix}{}", utf8_percent_encode(branch, ENCODE)));
    json!({"repo":repo,"branchUrl":link})
}
pub async fn git_info(dir: &Path) -> Result<V> {
    ensure!(
        git(dir, &["rev-parse", "--is-inside-work-tree"])
            .await
            .unwrap_or_default()
            == "true",
        "{}",
        tr("Это не рабочая папка Git или Git недоступен.")
    );
    let (branch, branches, commit, changes, origin, upstream) = tokio::join!(
        git(dir, &["branch", "--show-current"]),
        git(
            dir,
            &[
                "for-each-ref",
                "--sort=-committerdate",
                "--format=%(refname:short)",
                "refs/heads/"
            ]
        ),
        git(dir, &["log", "-1", "--format=%h%n%cs%n%s"]),
        git(
            dir,
            &["status", "--porcelain=v1", "-z", "--untracked-files=normal"]
        ),
        git(dir, &["remote", "get-url", "origin"]),
        git(dir, &["rev-parse", "--abbrev-ref", "@{upstream}"])
    );
    let (branch, commit, origin) = (
        branch.unwrap_or_default(),
        commit.unwrap_or_default(),
        origin.unwrap_or_default(),
    );
    let mut lines = commit.lines();
    let hash = lines.next().unwrap_or_default();
    let mut out = web_links(&origin, if hash.is_empty() { "" } else { &branch });
    out["hash"] = hash.into();
    out["date"] = lines.next().unwrap_or_default().into();
    out["subject"] = lines.next().unwrap_or_default().into();
    out["branch"] = branch.into();
    out["branches"] = json!(branches.unwrap_or_default().lines().collect::<Vec<_>>());
    out["changed"] = json!(
        changes
            .ok()
            .map(|s| s.split('\0').filter(|v| !v.is_empty()).count())
    );
    out["hasOrigin"] = (!origin.is_empty()).into();
    out["upstream"] = upstream.unwrap_or_default().into();
    Ok(out)
}
pub async fn connect_origin(dir: &Path, raw: &str) -> Result<()> {
    let info = git_info(dir).await?;
    ensure!(
        info["hasOrigin"] != true,
        "{}",
        tr("Для этого проекта origin уже настроен")
    );
    let top = git(dir, &["rev-parse", "--show-toplevel"]).await?;
    ensure!(
        fs::canonicalize(top)? == fs::canonicalize(dir)?,
        "{}",
        tr("Откройте корневую папку Git для настройки origin")
    );
    let url = public_url(raw).context(tr(
        "Укажите HTTPS-адрес репозитория без пароля и параметров",
    ))?;
    git(dir, &["remote", "add", "origin", url.as_str()]).await?;
    Ok(())
}
pub async fn change_branch(dir: &Path, name: &str) -> Result<V> {
    let info = git_info(dir).await?;
    ensure!(
        info["changed"] == 0,
        "{}",
        tr("Сначала сохраните изменения в Git. Автоматический stash отключён.")
    );
    ensure!(
        !name.starts_with('-') && list(&info["branches"]).iter().any(|v| v == name),
        "{}",
        tr("Выберите существующую локальную ветку")
    );
    git(dir, &["switch", "--no-guess", "--", name]).await?;
    git_info(dir).await
}
