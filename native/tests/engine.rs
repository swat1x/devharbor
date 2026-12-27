use anyhow::{Result, bail};
use devharbor::{config, docker, engine::Engine, id, list, now, project, summary, system, text};
use serde_json::{Value as V, json};
use std::{collections::HashMap, fs, path::Path, sync::Arc, time::Duration};
use tokio::time::sleep;

fn engine(dir: &Path) -> Engine {
    Engine::new(dir.into(), dir.into(), Arc::new(|_, _| {})).unwrap()
}
fn sample(dir: &Path, services: V) -> V {
    json!({"root":dir,"name":"Local","services":services})
}

#[test]
fn legacy_profile_is_loaded_without_rewriting_secrets() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("projects.json");
    let input = json!({"interval":5,"mcp":true,"projects":[{"name":"Private","id":id(),"root":dir.path(),"services":[
        {"name":"db","type":"image","group":"DB","image":"postgres:16","port":55432,"target":5432,"env":{"Z":"x","A":"значение"}},
        {"name":"api","type":"process","group":"db","command":"node app.js","env":{}}
    ]}]});
    let raw = format!(
        "\u{feff}{}\n",
        serde_json::to_string_pretty(&input).unwrap()
    );
    fs::write(&file, &raw).unwrap();
    let e = engine(dir.path());
    assert_eq!(e.setting("closeToTray"), true);
    assert_eq!(e.setting("language"), "auto");
    let p = &e.data()["projects"][0];
    assert_eq!(p["groups"], json!(["DB"]));
    assert_eq!(p["services"][1]["group"], "DB");
    // Literal result from the v1.0 Node engine. Reordering keys changes the Docker name.
    assert_eq!(
        docker::container(p, &p["services"][0]),
        format!("devharbor-{}-db-5dbc46f619b3", text(&p["id"]))
    );
    assert_eq!(fs::read_to_string(file).unwrap(), raw);
}

#[test]
fn rejects_unsafe_input_before_start() {
    let dir = tempfile::tempdir().unwrap();
    let s = json!({"type":"process","name":"foo","command":"echo 1"});
    for change in [
        json!({"port":68000}),
        json!({"name":"../foo"}),
        json!({"port":80,"health":"//example.org"}),
        json!({"port":80,"health":"/hi#no"}),
        json!({"name":"FOO"}),
        json!({"env":{"A":true}}),
        json!({"prepare":"../exit"}),
    ] {
        let mut row = s.clone();
        row.as_object_mut()
            .unwrap()
            .extend(change.as_object().unwrap().clone());
        let sample = sample(dir.path(), json!([s, row]));
        assert!(config::validate(&sample, None).is_err());
    }
    for url in [
        "file:///etc",
        "https://user:pass@example.org/x",
        "https://example.org/repo?secret=1",
    ] {
        assert!(project::public_url(url).is_err());
    }
}

#[tokio::test]
async fn tab_edits_preserve_launch_order_and_survive_restart() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let e = engine(dir.path());
    let services=["Api","Web","Web"].iter().enumerate().map(|(i,g)|json!({"name":format!("s{i}"),"group":g,"type":"process","command":format!("echo {i}")})).collect();
    let key = e
        .save(&sample(dir.path(), V::Array(services)), None, false, None)
        .await?;
    let key = text(&key);
    let tabs = |op: V| e.tabs(key, &op);
    assert_eq!(e.project(key)?["groups"], json!(["Api", "Web"]));
    tabs(json!({"type":"create","tab":"Jobs"}))?;
    tabs(json!({"type":"order","tab":"Jobs","target":0}))?;
    tabs(json!({"type":"rename","tab":"Web","target":"UI"}))?;
    for op in [
        json!({"type":"create","tab":"uI"}),
        json!({"type":"rename","tab":"Api","target":"Все"}),
        json!({"type":"delete","tab":"UI","target":"UI"}),
        json!({"type":"move","target":"Jobs","names":["missing"]}),
        json!({"type":"order","tab":"Jobs","target":10}),
    ] {
        assert!(tabs(op).is_err());
    }
    assert_eq!(e.project(key)?["groups"], json!(["Jobs", "Api", "UI"]));
    tabs(json!({"type":"members","tab":"Jobs","names":["s2","s0"]}))?;
    tabs(json!({"type":"members","tab":"Jobs","names":["s0"]}))?;
    tabs(json!({"type":"delete","tab":"UI","target":"Api"}))?;
    let p = e.project(key)?;
    assert_eq!(p["services"][1]["group"], "Api");
    assert_eq!(p["services"][2]["group"], "");
    tabs(json!({"type":"move","target":"Api","names":["s0"]}))?;
    let mut updated = e.project(key)?;
    updated.as_object_mut().unwrap().remove("groups");
    updated["name"] = "Saved".into();
    e.save(&updated, Some(key), false, None).await?;
    let after = engine(dir.path()).project(key)?;
    assert_eq!(after["groups"], json!(["Jobs", "Api"]));
    assert_eq!(after["services"], updated["services"]);
    Ok(())
}

#[test]
fn tray_summary_handles_partial_failure_and_stopped_services() {
    let data = json!({"projects":[{"name":"X","id":"p","services":[{"name":"a"},{"name":"b"}]}]});
    for (a, b, tone) in [
        ("stopped", "stopped", "grey"),
        ("running", "stopped", "amber"),
        ("running", "running", "green"),
        ("error", "unknown", "red"),
        ("running", "starting", "amber"),
    ] {
        let reports = HashMap::from([(
            "p".to_owned(),
            json!({"states":[{"name":"a","state":a},{"name":"b","state":b}]}),
        )]);
        let summary = summary::summary(&data, &reports, false);
        assert_eq!(summary["projects"][0]["tone"], tone);
        assert_eq!(summary["tone"], tone);
    }
    let reports = HashMap::from([(
        "p".to_owned(),
        json!({"states":[{"name":"a","state":"running","health":"unhealthy"},{"name":"b","state":"running","port":9090,"open":false}]}),
    )]);
    let services = &summary::summary(&data, &reports, false)["projects"][0]["services"];
    assert_eq!(services[0]["tone"], "red");
    assert_eq!(services[1]["tone"], "amber");
}

#[test]
fn folder_scan_uses_the_same_presets_as_the_mcp_adapter() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path();
    fs::create_dir_all(dir.join("apps/web"))?;
    fs::create_dir_all(dir.join("backend/api"))?;
    fs::create_dir_all(dir.join("node_modules/trap"))?;
    fs::write(
        dir.join("apps/web/package.json"),
        r#"{"name":"@team/web","scripts":{"dev":"vite","bad&name":"run"},"dependencies":{"vite":"1"},"packageManager":"pnpm@9"}"#,
    )?;
    fs::write(
        dir.join("backend/api/main.py"),
        "from fastapi import FastAPI",
    )?;
    fs::write(dir.join("compose.yml"), "services: {}")?;
    fs::write(dir.join("node_modules/trap/server.js"), "throw Error()")?;
    let found = project::scan(dir);
    assert_eq!(list(&found).len(), 3);
    assert_eq!(found[0]["composeFiles"], json!(["compose.yml"]));
    let web = list(&found).iter().find(|f| f["name"] == "web").unwrap();
    assert_eq!(web["manager"], "pnpm");
    assert_eq!(web["scripts"], json!(["dev"]));
    assert_eq!(web["detected"], json!(["vite"]));
    let api = list(&found).iter().find(|f| f["name"] == "api").unwrap();
    assert_eq!(api["pythonEntry"], "main.py");
    assert_eq!(api["detected"], json!(["fastapi"]));
    Ok(())
}

#[tokio::test]
async fn git_origin_links_and_clean_branch_switching() -> Result<()> {
    assert_eq!(
        project::web_links("git@github.com:demo/name.git", "feature/ui")["branchUrl"],
        "https://github.com/demo/name/tree/feature/ui"
    );
    assert_eq!(
        project::web_links(
            "https://user:secret@gitlab.com/other/example.git?token=redacted",
            "main"
        )["branchUrl"],
        "https://gitlab.com/other/example/-/tree/main"
    );
    assert_eq!(project::web_links("/local/folder", "main"), json!({}));
    let d = tempfile::tempdir()?;
    let dir = d.path();
    system::capture("git", &["init", "-b", "main"], dir, 5).await?;
    assert_eq!(project::git_info(dir).await?["hasOrigin"], false);
    project::connect_origin(dir, "https://github.com/example/demo.git").await?;
    assert!(
        project::connect_origin(dir, "https://github.com/example/other.git")
            .await
            .is_err()
    );
    system::capture(
        "git",
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--allow-empty",
            "-m",
            "Initial",
        ],
        dir,
        10,
    )
    .await?;
    system::capture("git", &["branch", "topic"], dir, 5).await?;
    assert_eq!(
        project::change_branch(dir, "topic").await?["branch"],
        "topic"
    );
    fs::write(dir.join("unsaved"), "stay")?;
    assert!(project::change_branch(dir, "main").await.is_err());
    assert_eq!(project::git_info(dir).await?["branch"], "topic");
    Ok(())
}

#[tokio::test]
async fn never_stop_an_external_listener_or_reused_pid() -> Result<()> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let d = tempfile::tempdir()?;
    let e = engine(d.path());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let server = tokio::spawn(async move {
        while let Ok((mut client, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut buf = [0; 512];
                if client.read(&mut buf).await.unwrap_or_default() > 0 {
                    let _=client.write_all(b"HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 17\r\n\r\n{\"status\":\"DOWN\"}").await;
                }
            });
        }
    });
    let p = sample(
        d.path(),
        json!([{"name":"api","type":"spring","port":port,"health":"/actuator/health","command":"exit 1"}]),
    );
    let k = e.save(&p, None, false, None).await?;
    let k = text(&k);
    let record = e.paths(&e.project(k)?, "api").record;
    config::write(
        &record,
        &json!({"Id":std::process::id(),"StartTicks":"not-our-process"}),
    )?;
    let row = &e.status(k).await?["states"][0];
    assert_eq!(row["state"], "external");
    assert_eq!(row["health"], "DOWN");
    assert_eq!(row["bad"], true);
    assert!(e.action(k, "start", &V::Null, None).await.is_err());
    e.action(k, "stop", &V::Null, None).await?;
    assert_eq!(system::probe(port, "").await["open"], true);
    server.abort();
    Ok(())
}

async fn ready(e: &Engine, key: &str) -> Result<V> {
    for _ in 0..60 {
        let row = e.status(key).await?["states"][0].clone();
        if row["health"] == "UP" {
            return Ok(row);
        }
        sleep(Duration::from_millis(100)).await;
    }
    bail!("Service did not become ready")
}

#[tokio::test]
async fn process_hooks_health_pid_recovery_logs_restart_stop() -> Result<()> {
    let d = tempfile::tempdir()?;
    let dir = d.path();
    let root = dir.join("project with spaces");
    fs::create_dir(&root)?;
    fs::create_dir(dir.join("hooks"))?;
    fs::write(
        dir.join("hooks/init.mjs"),
        "import fs from 'node:fs';fs.writeFileSync(new URL('./ran',import.meta.url),process.argv[3])",
    )?;
    config::write(
        &dir.join("profiles.json"),
        &json!([{"root":root,"runtime":{"version":"legacy-profile","folder":"local-state"}}]),
    )?;
    let e = engine(dir);
    let example = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/health-lab");
    fs::copy(example.join("server.mjs"), root.join("server.mjs"))?;
    let port = std::net::TcpListener::bind("127.0.0.1:0")?
        .local_addr()?
        .port();
    let mut services = config::file(example.join("devharbor.json"))?.unwrap();
    services[0]["port"] = port.into();
    services[0]["env"]["PORT"] = port.to_string().into();
    services[0]["prepare"] = "init".into();
    let key = e.save(&sample(&root, services), None, false, None).await?;
    let key = text(&key);
    let restored = engine(dir);
    e.action(key, "start", &V::Null, None).await?;
    let check = async {
        let first = ready(&restored, key).await?;
        anyhow::ensure!(
            first["state"] == "running"
                && now().abs_diff(first["since"].as_u64().unwrap_or_default()) < 20000,
            "Start timestamp: {first}"
        );
        anyhow::ensure!(fs::read_to_string(dir.join("hooks/ran"))? == "health-lab");
        anyhow::ensure!(
            config::file(root.join("local-state/health-lab.json"))?.unwrap()["Stack"]
                == "legacy-profile"
        );
        anyhow::ensure!(e.save(&V::Null, Some(key), true, None).await.is_err());
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        for next in ["DOWN", "UP"] {
            let reply = client
                .post(format!("http://127.0.0.1:{port}/toggle"))
                .send()
                .await?;
            anyhow::ensure!(reply.status().as_u16() == 303);
            let row = &e.status(key).await?["states"][0];
            anyhow::ensure!(
                row["pid"] == first["pid"]
                    && row["open"] == true
                    && row["health"] == next
                    && row["bad"] == (next == "DOWN"),
                "Health transition: {row}"
            );
        }
        anyhow::ensure!(e.logs(key, "health-lab").await?.contains("DOWN"));
        restored.action(key, "restart", &V::Null, None).await?;
        let second = ready(&e, key).await?;
        anyhow::ensure!(first["pid"] != second["pid"]);
        Ok::<(), anyhow::Error>(())
    }
    .await;
    restored.action(key, "stop", &V::Null, None).await?;
    check?;
    assert_eq!(restored.status(key).await?["states"][0]["state"], "stopped");
    assert_eq!(system::probe(port, "").await["open"], false);
    Ok(())
}

#[tokio::test]
async fn docker_health_logs_and_standalone_lifecycle() -> Result<()> {
    if std::env::var("DEVHARBOR_DOCKER").as_deref() != Ok("1") {
        return Ok(());
    }
    let d = tempfile::tempdir()?;
    let dir = d.path();
    let e = engine(dir);
    let name = format!("devharbortest{}", now());
    fs::write(
        dir.join("compose.yaml"),
        format!(
            "name: {name}\nservices:\n  probe:\n    image: alpine:3.22\n    command: sh -c 'echo ready && sleep 180'\n    healthcheck:\n      test: [\"CMD\", \"true\"]\n      interval: 1s\n"
        ),
    )?;
    let mut services = docker::import(dir, "compose.yaml").await?;
    assert_eq!(services[0]["service"], "probe");
    services
        .as_array_mut()
        .unwrap()
        .push(json!({"name":"web","type":"image","image":"nginx:stable-alpine"}));
    let key = e.save(&sample(dir, services), None, false, None).await?;
    let key = text(&key);
    let project = e.project(key)?;
    let container = docker::container(&project, &project["services"][1]);
    let check = async {
        e.action(key, "start", &V::Null, None).await?;
        let rows = &e.status(key).await?["states"];
        anyhow::ensure!(
            rows[0]["health"] == "healthy" && list(rows).iter().all(|v| v["active"] == true),
            "Docker: {rows}"
        );
        anyhow::ensure!(e.logs(key, "probe").await?.contains("ready"));
        e.action(key, "stop", &V::Null, None).await?;
        anyhow::ensure!(
            list(&e.status(key).await?["states"])
                .iter()
                .all(|s| s["active"] == false)
        );
        Ok::<_, anyhow::Error>(())
    }
    .await;
    let down = system::capture("docker", &["compose", "down"], dir, 120).await;
    let rm = system::capture("docker", &["rm", "-f", &container], dir, 120).await;
    check?;
    down?;
    rm?;
    Ok(())
}
