use crate::{
    config::{resolve, root},
    list,
    system::{self, output, program},
    text, tr,
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    time::{Duration, Instant},
};
use tokio::process::Command;

pub fn container(p: &V, s: &V) -> String {
    // Match the exact JSON.stringify order used in v1.0, including the
    // insertion order of environment keys, to keep existing containers.
    let key = json!([s["image"], s["port"], s["target"], s["env"]]);
    let hash: String = Sha256::digest(key.to_string().as_bytes())
        .iter()
        .take(6)
        .map(|b| format!("{b:02x}"))
        .collect();
    format!("devharbor-{}-{}-{}", text(&p["id"]), text(&s["name"]), hash)
}
fn compose(cmd: &mut Command, root: &Path, file: &str) {
    let file = resolve(root, file);
    cmd.args(["compose", "--project-directory"])
        .arg(file.parent().unwrap_or(root))
        .arg("-f")
        .arg(file);
}
fn cli(p: &V, s: &V) -> Command {
    let mut cmd = program("docker");
    cmd.current_dir(root(p));
    system::env(&mut cmd, &s["env"]);
    if s["type"] == "compose" {
        compose(&mut cmd, root(p), text(&s["file"]));
    }
    cmd
}
pub async fn import(dir: &Path, file: &str) -> Result<V> {
    let mut cmd = program("docker");
    compose(&mut cmd, dir, file);
    let out = output(
        cmd.current_dir(dir).args(["config", "--format", "json"]),
        30,
        false,
    )
    .await?;
    let data: V = serde_json::from_str(&out)?;
    let services = data["services"].as_object().context("Missing services")?;
    Ok(V::Array(services.iter().map(|(name,s)|{
        let port=list(&s["ports"]).iter().find_map(|p|published(&p["published"])).unwrap_or(0);
        json!({"name":name,"service":name,"file":file,"type":"compose","group":tr("Инфраструктура"),"description":text(&s["image"]),"port":port,"env":{}})
    }).collect()))
}
fn published(v: &V) -> Option<u16> {
    v.as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .or_else(|| text(v).parse::<u16>().ok())
}
fn inspect_row(line: &str) -> Result<V> {
    let mut fields = line.split('\t');
    let service = fields.next().unwrap_or("").trim_start_matches("service:");
    let st: V = serde_json::from_str(fields.next().context("Missing Docker state")?)?;
    let map: V = serde_json::from_str(fields.next().context("Missing Docker ports")?)?;
    let mut ports = Vec::new();
    if let Some(map) = map.as_object() {
        for value in map.values() {
            for host in list(value) {
                if let Some(port) = published(&host["HostPort"])
                    && !ports.contains(&port)
                {
                    ports.push(port);
                }
            }
        }
    }
    let h = &st["Health"];
    let running = st["Running"] == true;
    let last = list(&h["Log"])
        .last()
        .map(|line| text(&line["Output"]).trim())
        .unwrap_or_default();
    let detail = [
        text(&st["Error"]),
        crate::tail_chars(last, 800),
        text(&st["Status"]),
    ]
    .into_iter()
    .find(|s| !s.is_empty())
    .unwrap_or_default();
    let since = time::OffsetDateTime::parse(
        text(&st["StartedAt"]),
        &time::format_description::well_known::Rfc3339,
    )
    .ok()
    .map(|t| (t.unix_timestamp_nanos() / 1000000) as i64);
    Ok(json!({
        "service":service,"running":running,"health":h["Status"],"ports":ports,
        "starting":st["Restarting"]==true || st["Status"]=="created","since":since,
        "failed":st["Dead"]==true || st["Paused"]==true || (!running && st["ExitCode"].as_i64().unwrap_or_default()>0),
        "bad":h["Status"]=="unhealthy","detail":detail
    }))
}
pub fn group_key(s: &V) -> String {
    if s["type"] == "compose" {
        json!([s["file"], s["env"]]).to_string()
    } else {
        text(&s["name"]).to_string()
    }
}
pub async fn inspect(p: &V, s: &V) -> Result<Vec<V>> {
    let mut cmd = cli(p, s);
    cmd.args(["ps", "-a", "-q"]);
    if s["type"] == "image" {
        cmd.arg("--filter")
            .arg(format!("name=^/{}$", container(p, s).replace('.', r"\.")));
    }
    let out = output(&mut cmd, 12, false).await?;
    let ids: Vec<_> = out
        .split_whitespace()
        .filter(|v| (12..=64).contains(&v.len()) && v.bytes().all(|c| c.is_ascii_hexdigit()))
        .collect();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let mut inspect = program("docker");
    inspect.current_dir(root(p));
    system::env(&mut inspect, &s["env"]);
    let format = "service:{{if .Config.Labels}}{{index .Config.Labels \"com.docker.compose.service\"}}{{end}}\t{{json .State}}\t{{json .NetworkSettings.Ports}}";
    output(
        inspect.args(["inspect", "--format", format]).args(ids),
        12,
        false,
    )
    .await?
    .lines()
    .map(inspect_row)
    .collect()
}
pub fn select(rows: &[V], s: &V) -> V {
    rows.iter()
        .filter(|r| s["type"] == "image" || r["service"] == s["service"])
        .min_by_key(|r| {
            if r["failed"] == true || r["bad"] == true {
                0
            } else if r["health"] == "starting" {
                1
            } else {
                2
            }
        })
        .cloned()
        .unwrap_or_default()
}
pub async fn logs(p: &V, s: &V) -> Result<String> {
    let mut cmd = cli(p, s);
    cmd.arg("logs");
    if s["type"] == "compose" {
        cmd.args(["--no-color", "--tail", "250", text(&s["service"])]);
    } else {
        cmd.args(["--tail", "250"]).arg(container(p, s));
    }
    Ok(system::clean(&output(&mut cmd, 12, true).await?))
}
pub async fn action(p: &V, s: &V, start: bool) -> Result<()> {
    let mut cmd = cli(p, s);
    if s["type"] == "compose" {
        if start {
            cmd.args(["up", "-d", "--wait", "--wait-timeout", "120"]);
        } else {
            cmd.arg("stop");
        }
        output(cmd.arg(text(&s["service"])), 300, false).await?;
        return Ok(());
    }
    let name = container(p, s);
    let mut status = select(&inspect(p, s).await?, s);
    if !start {
        if status["running"] == true {
            output(cmd.args(["stop", &name]), 300, false).await?;
        }
        return Ok(());
    }
    if status["running"] != true {
        if !status.is_null() {
            cmd.args(["start", &name]);
        } else {
            cmd.args(["run", "-d", "--name", &name]);
            if s["port"].as_u64().unwrap_or_default() > 0 {
                cmd.arg("-p")
                    .arg(format!("127.0.0.1:{}:{}", s["port"], s["target"]));
            }
            if let Some(vars) = s["env"].as_object() {
                for k in vars.keys() {
                    cmd.arg("-e").arg(k);
                }
            }
            cmd.arg(text(&s["image"]));
        }
        output(&mut cmd, 300, false).await?;
        status = select(&inspect(p, s).await?, s);
    }
    let until = Instant::now() + Duration::from_secs(120);
    while status["health"] == "starting" && Instant::now() < until {
        tokio::time::sleep(Duration::from_millis(1200)).await;
        status = select(&inspect(p, s).await?, s);
    }
    ensure!(
        status["running"] == true && (status["health"].is_null() || status["health"] == "healthy"),
        "{} {}",
        tr("Контейнер не готов:"),
        text(&status["detail"])
    );
    Ok(())
}
