use crate::tray;
use anyhow::{Context, Result, bail, ensure};
use devharbor::{
    bridge, clients, config, docker, engine::Engine, language, list, project, set_language,
    system_language, text, tr,
};
use parking_lot::Mutex;
use serde_json::{Value as V, json};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, ipc::Channel,
    webview::NewWindowResponse,
};
#[cfg(feature = "ui-test")]
use tauri_plugin_single_instance as _;

pub struct Desktop {
    pub engine: Engine,
    pub system: String,
    pub test: bool,
    pub tray: tray::Panel,
    channels: Mutex<HashMap<String, Channel<V>>>,
    server: Mutex<Option<bridge::Server>>,
    _profile_lock: fs::File,
}
impl Desktop {
    pub fn send(&self, window: &str, event: &str, data: V) {
        let channel = self.channels.lock().get(window).cloned();
        if let Some(ch) = channel {
            let _ = ch.send(json!({"event":event,"data":data}));
        }
    }
    pub fn unsubscribe(&self, window: &str) {
        self.channels.lock().remove(window);
    }
}

pub fn show(app: &AppHandle, target: Option<V>) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    let d = app.state::<Desktop>();
    if !d.test {
        if w.is_minimized().unwrap_or(false) {
            let _ = w.unminimize();
        }
        let _ = w.show();
        let _ = w.set_focus();
    }
    d.send("main", "visibility", true.into());
    if let Some(target) = target {
        d.send("main", "navigate", target);
    }
}
pub fn can_exit(app: &AppHandle) -> bool {
    let Some(d) = app.try_state::<Desktop>() else {
        return true;
    };
    if d.engine.busy(None) {
        show(app, None);
        d.send("main", "notice", tr("Дождитесь завершения операции").into());
        return false;
    }
    true
}
pub fn quit(app: &AppHandle) {
    if can_exit(app) {
        app.exit(0);
    }
}
fn close_main(w: &WebviewWindow) {
    let app = w.app_handle();
    let d = app.state::<Desktop>();
    if d.tray.available() && d.engine.setting("closeToTray") == true {
        if w.hide().is_ok() {
            d.send("main", "visibility", false.into());
        }
    } else {
        quit(app);
    }
}
pub fn builder<'a>(
    app: &'a AppHandle,
    label: &str,
    page: &str,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let d = app.state::<Desktop>();
    let b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title("DevHarbor")
        .visible(false)
        .devtools(false)
        .disable_drag_drop_handler()
        .initialization_script(format!("window.__DEVHARBOR_LOCALE__='{}';", language()))
        .on_navigation(|url| {
            let local = matches!(
                (url.scheme(), url.host_str()),
                ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
            );
            local && matches!(url.path(), "/" | "/index.html" | "/tray.html")
        })
        .on_new_window(|_, _| NewWindowResponse::Deny);
    if d.test {
        b.data_directory(d.engine.dir.join("webview-test"))
            .incognito(true)
    } else {
        b
    }
}
fn main_window(app: &AppHandle) -> Result<()> {
    let test = app.state::<Desktop>().test;
    let (width, height) = if test {
        (1400., 910.)
    } else {
        app.primary_monitor()?
            .map(|m| {
                let s = m.work_area().size.to_logical::<f64>(m.scale_factor());
                (s.width.min(1400.), s.height.min(910.))
            })
            .unwrap_or((1250., 800.))
    };
    let b = builder(app, "main", "index.html")
        .inner_size(width, height)
        .min_inner_size(width.min(1060.), height.min(700.))
        .center()
        .background_color(tauri::window::Color(12, 16, 24, 255));
    #[cfg(target_os = "macos")]
    let b = b
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(16., 17.));
    #[cfg(not(target_os = "macos"))]
    let b = b.decorations(false);
    let w = b.build()?;
    let handle = app.clone();
    w.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(w) = handle.get_webview_window("main") {
                close_main(&w);
            }
        }
        WindowEvent::Destroyed => {
            if let Some(d) = handle.try_state::<Desktop>() {
                d.unsubscribe("main");
                d.engine.reviews.close("WINDOW_CLOSED");
            }
        }
        _ => {}
    });
    if !test {
        w.show()?;
        w.set_focus()?;
    }
    Ok(())
}

#[tauri::command]
fn subscribe(window: WebviewWindow, channel: Channel<V>) -> Result<(), String> {
    let label = window.label();
    if !matches!(label, "main" | "tray") {
        return Err("Unknown sender".into());
    }
    window
        .state::<Desktop>()
        .channels
        .lock()
        .insert(label.into(), channel);
    Ok(())
}

fn open(target: &str) -> Result<()> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let wide: Vec<_> = target.encode_utf16().chain([0]).collect();
        // SAFETY: target is a known folder or a validated http(s) URL. ShellExecute
        // receives no command string, parameters or verb from the renderer.
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                std::ptr::null(),
                wide.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        ensure!(result as isize > 32, "Cannot open {target}");
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .args(["--", target])
            .spawn()?;
    }
    Ok(())
}

async fn pick(w: &WebviewWindow, args: &[V], choose: bool) -> Result<V> {
    let arg = |i: usize| args.get(i).map(text).unwrap_or_default();
    let kind = if choose { "dir" } else { arg(1) };
    let root = Path::new(arg(0));
    let mut dlg = rfd::AsyncFileDialog::new().set_parent(w);
    if !choose {
        dlg = dlg.set_directory(config::resolve(root, arg(2)));
    }
    let picked = match kind {
        "dir" => dlg.pick_folder().await,
        "json" => dlg.add_filter("DevHarbor", &["json"]).pick_file().await,
        "yaml" => {
            dlg.add_filter("Docker Compose", &["yaml", "yml"])
                .pick_file()
                .await
        }
        _ => bail!("Unknown format"),
    };
    let Some(file) = picked else {
        return Ok(V::Null);
    };
    let path = file.path();
    if choose {
        return Ok(json!(path));
    }
    if kind == "json" {
        return Ok(project::import(path, root, "Import")?["services"].take());
    }
    let path = path.strip_prefix(root).unwrap_or(path);
    Ok(if path.as_os_str().is_empty() {
        ".".into()
    } else {
        json!(path)
    })
}
async fn command(w: WebviewWindow, method: &str, args: V) -> Result<V> {
    let app = w.app_handle();
    let d = app.state::<Desktop>();
    if w.label() == "tray" {
        return tray::command(app, &d, method, &args).await;
    }
    ensure!(w.label() == "main", "Unknown sender");
    let e = &d.engine;
    let key = text(&args[0]);
    let second = text(&args[1]);
    let dir = Path::new(key);
    match method {
        "init" => {
            let mut cfg = e.data();
            cfg["appVersion"] = env!("CARGO_PKG_VERSION").into();
            cfg["locale"] = language().into();
            cfg["systemLanguage"] = system_language(&d.system).into();
            cfg["trayAvailable"] = d.tray.available().into();
            cfg["mac"] = cfg!(target_os = "macos").into();
            cfg["win"] = cfg!(windows).into();
            cfg["dir"] = json!(e.dir);
            cfg["mcpPath"] = json!(e.base.join("dist/mcp.cjs"));
            cfg["connection"] = json!(e.dir.join("bridge.json"));
            return Ok(cfg);
        }
        "min" => w.minimize()?,
        "max" => {
            if w.is_maximized()? {
                w.unmaximize()?
            } else {
                w.maximize()?
            }
        }
        "dragWindow" => w.start_dragging()?,
        "quit" => close_main(&w),
        "exit" => quit(app),
        "copy" => arboard::Clipboard::new()?.set_text(key.to_owned())?,
        "paste" => return Ok(arboard::Clipboard::new()?.get_text()?.into()),
        "folder" => {
            let p = e.project(key)?;
            ensure!(
                config::root(&p).is_dir(),
                "{}",
                tr("Выберите существующую папку проекта")
            );
            open(text(&p["root"]))?;
        }
        "open" => {
            let report = e.status(key).await?;
            let row = list(&report["states"])
                .iter()
                .find(|r| r["name"] == second && r["open"] == true)
                .context(tr("Порт закрыт"))?;
            open(&format!(
                "http://localhost:{}",
                row["port"].as_u64().context(tr("Порт закрыт"))?
            ))?;
        }
        "choose" | "pick" => {
            #[cfg(feature = "ui-test")]
            if method == "choose" {
                return Ok(json!(e.base.join("examples/health-lab")));
            }
            return pick(&w, list(&args), method == "choose").await;
        }
        "gitInfo" => return project::git_info(config::root(&e.project(key)?)).await,
        "connectOrigin" => project::connect_origin(config::root(&e.project(key)?), second).await?,
        "switchBranch" => {
            ensure!(
                !e.busy(Some(key)),
                "{}",
                tr("Дождитесь завершения операции")
            );
            return project::change_branch(config::root(&e.project(key)?), second).await;
        }
        "gitOpen" => {
            let info = project::git_info(config::root(&e.project(key)?)).await?;
            let target = text(
                &info[if second == "branch" {
                    "branchUrl"
                } else {
                    "repo"
                }],
            );
            ensure!(
                target.starts_with("https://"),
                "{}",
                tr("Нет веб-ссылки на этот репозиторий")
            );
            open(target)?;
        }
        "clone" => return project::clone_repo(key, Path::new(second)).await,
        "scan" => return Ok(project::scan(dir)),
        "inspectFolder" => {
            return Ok(project::inspect(
                dir,
                if second.is_empty() { "." } else { second },
            ));
        }
        "discover" => return Ok(project::discover(e, dir)),
        "compose" => return docker::import(dir, second).await,
        "connectClient" => {
            ensure!(
                !d.test && e.setting("mcp") == true,
                "{}",
                bridge::failure("DISABLED")
            );
            return clients::connect(e, key).await;
        }
        "logs" => return Ok(e.logs(key, second).await?.into()),
        "status" => {
            let report = e.status(key).await?;
            tray::publish(app);
            return Ok(report);
        }
        "tabs" => {
            let result = e.tabs(key, &args[1])?;
            tray::publish(app);
            return Ok(result);
        }
        "save" => {
            let saved = e
                .save(
                    &args[0],
                    args[1].as_str().filter(|k| !k.is_empty()),
                    args[2] == true,
                    None,
                )
                .await?;
            tray::refresh(app, true);
            return Ok(saved);
        }
        "action" => {
            let result = e.action(key, second, &args[2], None).await;
            tray::refresh(app, true);
            result?;
        }
        "reviewReady" => {
            #[cfg(feature = "ui-test")]
            crate::ui_test::test_result(json!({"event":"loaded","window":"main"}));
            let pending = e.reviews.snapshot();
            if pending["count"] != 0 {
                show(app, None);
            }
            return Ok(pending);
        }
        "reviewShown" => return Ok(e.reviews.shown(key).into()),
        "approve" => {
            return Ok(args[1]
                .as_bool()
                .is_some_and(|allow| e.reviews.answer(key, allow))
                .into());
        }
        "settings" => {
            e.settings(
                args[0].as_u64().unwrap_or_default(),
                args[1] == true,
                args[2] != false,
                text(&args[3]),
            )?;
            let old = language();
            set_language(text(&args[3]), &d.system);
            if old != language() {
                tray::release(app);
                tray::publish(app);
                return Ok(json!({"reload":true}));
            }
        }
        "reloadLanguage" => return Ok(language().into()),
        _ => bail!("Unknown method"),
    }
    Ok(V::Null)
}
#[tauri::command]
async fn desktop(window: WebviewWindow, method: String, args: V) -> Result<V, String> {
    Box::pin(command(window, &method, args))
        .await
        .map_err(|e| format!("{e:#}"))
}

fn profile() -> Result<(PathBuf, PathBuf, String)> {
    #[cfg(feature = "ui-test")]
    {
        let path = PathBuf::from(
            std::env::var_os("DEVHARBOR_TEST_DIR").context("Expected isolated test folder")?,
        );
        ensure!(path.join(".ui-test").is_file(), "Use npm run test:ui");
        Ok((
            path,
            std::env::current_dir()?,
            std::env::var("DEVHARBOR_LANGUAGE")
                .ok()
                .or_else(sys_locale::get_locale)
                .unwrap_or_else(|| "en".into()),
        ))
    }
    #[cfg(not(feature = "ui-test"))]
    {
        let dir = dirs::data_dir()
            .context("Application data unavailable")?
            .join("DevHarbor");
        let exe = std::env::current_exe()?;
        let resources =
            exe.parent()
                .context("Missing application folder")?
                .join(if cfg!(windows) {
                    "resources/app"
                } else {
                    "../Resources/app"
                });
        let base = if cfg!(debug_assertions) && !resources.join("dist/mcp.cjs").exists() {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap()
                .to_path_buf()
        } else {
            resources
        };
        Ok((
            dir,
            base,
            sys_locale::get_locale().unwrap_or_else(|| "en".into()),
        ))
    }
}

fn setup(app: &AppHandle) -> Result<()> {
    let test = cfg!(feature = "ui-test");
    let (dir, base, system) = profile()?;
    fs::create_dir_all(&dir)?;
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join("desktop.lock"))?;
    lock.try_lock().context("DevHarbor is already running")?;
    let h = app.clone();
    let e = Engine::new(
        dir,
        base,
        Arc::new(move |event, data| {
            if let Some(d) = h.try_state::<Desktop>() {
                if event == "request" && data["count"] != 0 {
                    show(&h, None);
                }
                d.send("main", event, data);
                if event == "change" {
                    tray::refresh(&h, true);
                }
            }
        }),
    )?;
    set_language(text(&e.setting("language")), &system);
    if !test && let Err(err) = clients::sync(&e) {
        eprintln!("MCP: {err:#}");
    }
    app.manage(Desktop {
        engine: e.clone(),
        system,
        test,
        tray: tray::Panel::default(),
        channels: Mutex::default(),
        server: Mutex::default(),
        _profile_lock: lock,
    });
    if let Err(err) = tray::install(app) {
        eprintln!("Tray: {err:#}");
    }
    main_window(app)?;
    let server = tauri::async_runtime::block_on(async { bridge::start(e) })?;
    app.state::<Desktop>().server.lock().replace(server);
    if !test {
        tray::monitor(app);
    }
    #[cfg(feature = "ui-test")]
    crate::ui_test::start(app);
    Ok(())
}

pub fn run() {
    #[cfg(target_os = "macos")]
    {
        let mut paths = std::env::var_os("PATH").unwrap_or_default();
        paths.push(
            ":/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin",
        );
        if let Some(home) = dirs::home_dir() {
            paths.push(":");
            paths.push(home.join(".local/bin"));
        }
        // SAFETY: before creating any threads or starting the event loop.
        unsafe {
            std::env::set_var("PATH", paths);
        }
    }
    if let Err(e) = launch() {
        let message = format!("{e:#}");
        eprintln!("DevHarbor: {message}");
        if !cfg!(feature = "ui-test") {
            rfd::MessageDialog::new()
                .set_title("DevHarbor")
                .set_level(rfd::MessageLevel::Error)
                .set_description(&message)
                .show();
        }
        std::process::exit(1);
    }
}
fn launch() -> Result<()> {
    #[cfg(windows)]
    if tauri::webview_version().is_err() {
        let msg = if system_language(&sys_locale::get_locale().unwrap_or_default()) == "ru" {
            "Установите Microsoft Edge WebView2 Runtime и заново откройте DevHarbor."
        } else {
            "Install Microsoft Edge WebView2 Runtime and reopen DevHarbor."
        };
        bail!("{msg}\nhttps://developer.microsoft.com/microsoft-edge/webview2/")
    }
    let builder = tauri::Builder::default();
    #[cfg(not(feature = "ui-test"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        show(app, None)
    }));
    #[cfg(feature = "ui-test")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        subscribe,
        desktop,
        crate::ui_test::test_result
    ]);
    #[cfg(not(feature = "ui-test"))]
    let builder = builder.invoke_handler(tauri::generate_handler![subscribe, desktop]);
    let app = builder
        .setup(|app| setup(app.handle()).map_err(Into::into))
        .build(tauri::generate_context!())?;
    app.run(|app, event| match event {
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show(app, None),
        tauri::RunEvent::ExitRequested { api, .. } => {
            if !can_exit(app) {
                api.prevent_exit();
            } else if let Some(d) = app.try_state::<Desktop>() {
                d.engine.reviews.close("WINDOW_CLOSED");
            }
        }
        tauri::RunEvent::Exit => {
            if let Some(d) = app.try_state::<Desktop>() {
                d.server.lock().take();
            }
        }
        _ => {}
    });
    Ok(())
}
