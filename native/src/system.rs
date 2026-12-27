use crate::{config, tail_chars, text, tr};
use anyhow::{Context, Result, bail, ensure};
use regex::Regex;
use serde_json::{Value as V, json};
use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::Path,
    process::Stdio,
    sync::LazyLock,
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    net::TcpStream,
    process::{Child, Command},
    time::timeout,
};

pub fn program(bin: &str) -> Command {
    #[cfg(not(windows))]
    {
        Command::new(bin)
    }
    #[cfg(windows)]
    {
        let mut cmd = Command::new(bin);
        cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
        cmd
    }
}
pub fn env(cmd: &mut Command, vars: &V) {
    if let Some(vars) = vars.as_object() {
        for (k, v) in vars {
            cmd.env(k, text(v));
        }
    }
}

pub fn clean(s: &str) -> String {
    static ANSI: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
            r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]",
        )
        .unwrap()
    });
    ANSI.replace_all(s, "").into_owned()
}

async fn read_bounded(mut reader: impl AsyncRead + Unpin, limit: usize) -> std::io::Result<String> {
    let mut out = Vec::new();
    let mut chunk = vec![0; 8192];
    loop {
        let n = reader.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        out.extend_from_slice(&chunk[..n]);
        if out.len() > limit + 65536 {
            out.drain(..out.len() - limit);
        }
    }
    Ok(String::from_utf8_lossy(&out[out.len().saturating_sub(limit)..]).into_owned())
}
// Many commands (e.g. Git and Compose) may run concurrently. Keep their I/O
// buffers and state machines off the WebView's runtime worker stack.
pub fn output(
    cmd: &mut Command,
    seconds: u64,
    merge: bool,
) -> std::pin::Pin<Box<dyn Future<Output = Result<String>> + Send + '_>> {
    Box::pin(collect(cmd, seconds, merge))
}
async fn collect(cmd: &mut Command, seconds: u64, merge: bool) -> Result<String> {
    let program = cmd.as_std().get_program().to_string_lossy().to_string();
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .with_context(|| program.clone())?;
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let task = async {
        tokio::try_join!(
            child.wait(),
            read_bounded(out, 6000000),
            read_bounded(err, if merge { 6000000 } else { 100000 })
        )
    };
    let (status, mut out, err) = timeout(Duration::from_secs(seconds), task)
        .await
        .with_context(|| format!("{program}: timeout"))??;
    if !status.success() {
        let reason = if !err.trim().is_empty() {
            err.trim()
        } else {
            out.trim()
        };
        if reason.is_empty() {
            bail!("{program}: {status}");
        }
        bail!("{}", tail_chars(&clean(reason), 1800));
    }
    if merge && !err.is_empty() {
        if !out.ends_with('\n') && !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&err);
    }
    Ok(out.trim().into())
}

pub async fn capture(bin: &str, args: &[&str], cwd: &Path, seconds: u64) -> Result<String> {
    output(program(bin).args(args).current_dir(cwd), seconds, false).await
}
pub fn tail(file: &Path) -> Result<String> {
    if !file.exists() {
        return Ok(String::new());
    }
    let mut f = fs::File::open(file)?;
    let len = f.metadata()?.len();
    f.seek(SeekFrom::Start(len.saturating_sub(48000)))?;
    let mut data = Vec::new();
    f.take(48000).read_to_end(&mut data)?;
    let log = clean(&String::from_utf8_lossy(&data));
    Ok(log
        .trim()
        .lines()
        .rev()
        .take(300)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n"))
}

// Match the .NET UTC ticks used by the original PowerShell and Electron
// supervisors. No polling powershell.exe or fresh PID-only assumptions.
#[cfg(windows)]
pub async fn identity(pid: u32) -> Option<String> {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, FILETIME},
        System::Threading::{
            GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    if pid <= 1 {
        return None;
    }
    // SAFETY: this is a read-only process handle. All outputs have their native
    // sizes and the handle is closed exactly once, including on failure.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let blank = FILETIME {
            dwHighDateTime: 0,
            dwLowDateTime: 0,
        };
        let (mut born, mut exited, mut kernel, mut user, mut code) =
            (blank, blank, blank, blank, 0u32);
        let ok = GetProcessTimes(handle, &mut born, &mut exited, &mut kernel, &mut user) != 0
            && GetExitCodeProcess(handle, &mut code) != 0
            && code == 259;
        CloseHandle(handle);
        ok.then(|| {
            (((born.dwHighDateTime as u64) << 32 | born.dwLowDateTime as u64) + 504911232000000000)
                .to_string()
        })
    }
}
#[cfg(unix)]
pub async fn identity(pid: u32) -> Option<String> {
    if pid <= 1 || pid > i32::MAX as u32 {
        return None;
    }
    let s = output(
        program("/bin/ps")
            .args(["-p", &pid.to_string(), "-o", "lstart="])
            .env("LC_ALL", "C"),
        3,
        false,
    )
    .await
    .ok()?;
    (!s.is_empty()).then_some(s)
}
#[cfg(windows)]
pub fn since(stamp: &str) -> Option<i64> {
    Some(stamp.parse::<i64>().ok()? / 10000 - 62135596800000)
}
#[cfg(unix)]
pub fn since(stamp: &str) -> Option<i64> {
    let f: Vec<_> = stamp.split_whitespace().collect();
    if f.len() != 5 {
        return None;
    }
    let time: Vec<_> = f[3].split(':').collect();
    if time.len() != 3 {
        return None;
    }
    // SAFETY: tm is a plain C struct. mktime resolves local DST just as ps does.
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    tm.tm_mon = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    .iter()
    .position(|m| *m == f[1])? as i32;
    tm.tm_mday = f[2].parse().ok()?;
    tm.tm_hour = time[0].parse().ok()?;
    tm.tm_min = time[1].parse().ok()?;
    tm.tm_sec = time[2].parse().ok()?;
    tm.tm_year = f[4].parse::<i32>().ok()?.checked_sub(1900)?;
    tm.tm_isdst = -1;
    let seconds = unsafe { libc::mktime(&mut tm) };
    (seconds >= 0).then(|| seconds as i64 * 1000)
}
pub async fn active(path: &Path) -> Result<Option<V>> {
    let Some(rec) = config::file(path)? else {
        return Ok(None);
    };
    let Some(pid) = rec["Id"].as_u64().and_then(|n| u32::try_from(n).ok()) else {
        return Ok(None);
    };
    Ok(identity(pid)
        .await
        .filter(|s| rec["StartTicks"] == *s)
        .map(|_| rec))
}

pub async fn stop(rec: &V) -> Result<()> {
    let pid = u32::try_from(rec["Id"].as_u64().context("Missing PID")?)?;
    ensure!(
        pid > 1 && pid != std::process::id() && pid <= i32::MAX as u32,
        "Invalid PID"
    );
    if !identity(pid).await.is_some_and(|s| rec["StartTicks"] == s) {
        return Ok(());
    }
    #[cfg(windows)]
    output(
        program("taskkill.exe").args(["/PID", &pid.to_string(), "/T", "/F"]),
        12,
        false,
    )
    .await?;
    #[cfg(unix)]
    {
        let signal = |sig| {
            // SAFETY: only address our detached group, after checking the start time.
            if unsafe { libc::kill(-(pid as i32), sig) } == 0 {
                return Ok(true);
            }
            let e = std::io::Error::last_os_error();
            if e.raw_os_error() == Some(libc::ESRCH) {
                Ok(false)
            } else {
                Err(e)
            }
        };
        signal(libc::SIGTERM)?;
        for _ in 0..30 {
            if !signal(0)? {
                return Ok(());
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        signal(libc::SIGKILL)?;
    }
    Ok(())
}
pub fn launch(service: &V, dir: &Path, log: &Path, err: &Path) -> Result<Child> {
    fn sink(p: &Path) -> std::io::Result<fs::File> {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).truncate(true).create(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        opts.open(p)
    }
    let line = text(&service["command"]);
    #[cfg(windows)]
    let mut cmd = {
        let mut cmd = program("cmd.exe");
        cmd.args(["/d", "/s", "/c"]).raw_arg(format!("\"{line}\""));
        cmd
    };
    #[cfg(unix)]
    let mut cmd = {
        let mut cmd = program("/bin/sh");
        cmd.arg("-c").arg(line).process_group(0);
        cmd
    };
    env(&mut cmd, &service["env"]);
    Ok(cmd
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(sink(log)?)
        .stderr(sink(err)?)
        .kill_on_drop(false)
        .spawn()?)
}

pub async fn prepare(dir: &Path, project: &V, service: &V, cwd: &Path) -> Result<()> {
    let prep = text(&service["prepare"]);
    if prep.is_empty() {
        return Ok(());
    }
    ensure!(
        config::token(prep),
        "{}",
        tr("Недопустимое имя подготовительного скрипта")
    );
    if prep == "nuxt" {
        let nuxt = if cfg!(windows) { "nuxt.cmd" } else { "nuxt" };
        if !cwd.join("node_modules/.bin").join(nuxt).exists() {
            if cfg!(windows) {
                capture(
                    "cmd.exe",
                    &["/d", "/c", "pnpm.cmd", "install", "--frozen-lockfile"],
                    cwd,
                    240,
                )
                .await?;
            } else {
                capture("pnpm", &["install", "--frozen-lockfile"], cwd, 240).await?;
            }
        }
        return Ok(());
    }
    let hook = dir.join("hooks").join(format!("{prep}.mjs"));
    ensure!(
        hook.is_file(),
        "{} {}",
        tr("Не найден подготовительный скрипт"),
        hook.display()
    );
    output(
        program("node")
            .arg(hook)
            .args([text(&project["id"]), text(&service["name"])])
            .current_dir(cwd),
        240,
        false,
    )
    .await?;
    Ok(())
}

pub async fn probe(port: u16, health: &str) -> V {
    if port == 0 {
        return json!({"open":null});
    }
    let connect = |host: &'static str| async move {
        timeout(Duration::from_millis(480), TcpStream::connect((host, port)))
            .await
            .ok()?
            .ok()?;
        Some(host)
    };
    let (v4, v6) = tokio::join!(connect("127.0.0.1"), connect("::1"));
    let Some(host) = v4.or(v6) else {
        return json!({"open":false});
    };
    let mut row = json!({"open":true,"host":host});
    if health.is_empty() {
        return row;
    }
    let addr = if host == "::1" { "[::1]" } else { host };
    let check = async {
        ensure!(
            health.starts_with('/') && !health.starts_with("//") && !health.contains(['\\', '#']),
            "Invalid health check"
        );
        let mut res = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_millis(1800))
            .build()?
            .get(format!("http://{addr}:{port}{health}"))
            .send()
            .await?;
        let status = res.status();
        let mut bytes = Vec::new();
        while let Some(block) = res.chunk().await? {
            if bytes.len() + block.len() > 128 * 1024 {
                break;
            }
            bytes.extend_from_slice(&block);
        }
        let data = serde_json::from_slice::<V>(&bytes).unwrap_or_default();
        let mut label = text(&data["status"])
            .chars()
            .take(40)
            .collect::<String>()
            .to_uppercase();
        if label.is_empty() {
            label = if status.is_success() {
                "OK".to_owned()
            } else {
                format!("HTTP {}", status.as_u16())
            };
        }
        let bad = !status.is_success()
            || matches!(
                label.as_str(),
                "DOWN" | "OUT_OF_SERVICE" | "UNKNOWN" | "UNHEALTHY" | "ERROR" | "FAIL" | "FAILED"
            );
        Ok::<_, anyhow::Error>((
            label.clone(),
            bad,
            format!("{health} / HTTP {} / {label}", status.as_u16()),
        ))
    };
    let (label, bad, detail) = check
        .await
        .unwrap_or_else(|e| (tr("Ошибка").to_owned(), true, format!("{health} / {e}")));
    row["health"] = label.into();
    row["bad"] = bad.into();
    row["detail"] = detail.into();
    row
}
