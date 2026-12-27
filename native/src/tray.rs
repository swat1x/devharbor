use crate::desktop::{self, Desktop};
use anyhow::{Result, bail, ensure};
use devharbor::{config, list, text, tr};
use parking_lot::Mutex;
use serde_json::{Value as V, json};
use std::sync::{
    OnceLock,
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
};
use std::time::Duration;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
    image::Image,
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};

#[derive(Default)]
pub struct Panel {
    icon: OnceLock<TrayIcon>,
    tone: Mutex<String>,
    anchor: Mutex<(f64, f64)>,
    updating: AtomicBool,
    opening: AtomicBool,
    again: AtomicBool,
    generation: AtomicU64,
}
impl Panel {
    pub fn available(&self) -> bool {
        self.icon.get().is_some()
    }
}
fn image(tone: &str) -> tauri::Result<Image<'static>> {
    let bytes: &[u8] = match tone {
        "red" => include_bytes!("../../dist/tray-red.png"),
        "green" => include_bytes!("../../dist/tray-green.png"),
        "amber" => include_bytes!("../../dist/tray-amber.png"),
        _ => include_bytes!("../../dist/tray-grey.png"),
    };
    Image::from_bytes(bytes)
}
pub fn install(app: &AppHandle) -> Result<()> {
    let d = app.state::<Desktop>();
    let tray = TrayIconBuilder::with_id("status")
        .icon(image("grey")?)
        .tooltip("DevHarbor")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|icon, event| {
            let app = icon.app_handle();
            match event {
                TrayIconEvent::Click {
                    button_state: MouseButtonState::Up,
                    button,
                    position,
                    ..
                } => {
                    if button == MouseButton::Right
                        || (cfg!(target_os = "macos") && button == MouseButton::Left)
                    {
                        let h = app.clone();
                        // Build a WebView outside the synchronous window callback on Windows.
                        tauri::async_runtime::spawn(async move {
                            if let Err(e) = toggle(&h, (position.x, position.y)) {
                                eprintln!("Tray: {e}");
                                desktop::show(&h, None);
                            }
                        });
                    } else if button == MouseButton::Left {
                        desktop::show(app, None);
                    }
                }
                TrayIconEvent::DoubleClick { .. } => desktop::show(app, None),
                _ => {}
            }
        })
        .build(app)?;
    let _ = d.tray.icon.set(tray);
    Ok(())
}
pub fn publish(app: &AppHandle) {
    let d = app.state::<Desktop>();
    let data = d.engine.summary(d.tray.updating.load(SeqCst));
    let tone = text(&data["tone"]);
    if let Some(icon) = d.tray.icon.get() {
        let changed = {
            let mut last = d.tray.tone.lock();
            let changed = *last != tone;
            if changed {
                *last = tone.into();
            }
            changed
        };
        if changed && let Ok(img) = image(tone) {
            let _ = icon.set_icon(Some(img));
        }
        let mut total = 0;
        let mut active = 0;
        for p in list(&data["projects"]) {
            total += list(&p["services"]).len();
            active += p["active"].as_u64().unwrap_or_default();
        }
        let _ = icon.set_tooltip(Some(format!(
            "DevHarbor / {active} {} {total} {}",
            tr("из"),
            tr("запущено")
        )));
    }
    d.send("tray", "summary", data);
}
pub fn refresh(app: &AppHandle, force: bool) {
    let d = app.state::<Desktop>();
    if d.test {
        return;
    }
    if d.tray.updating.swap(true, SeqCst) {
        if force {
            d.tray.again.store(true, SeqCst);
        }
        return;
    }
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        let d = h.state::<Desktop>();
        publish(&h);
        d.engine.refresh(force).await;
        d.tray.updating.store(false, SeqCst);
        publish(&h);
        if d.tray.again.swap(false, SeqCst) {
            refresh(&h, true);
        }
    });
}
pub fn monitor(app: &AppHandle) {
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut elapsed = 0;
        refresh(&h, false);
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            elapsed += 5;
            let visible = h
                .get_webview_window("tray")
                .is_some_and(|w| w.is_visible().unwrap_or(false));
            let interval = h
                .state::<Desktop>()
                .engine
                .setting("interval")
                .as_u64()
                .unwrap_or(5)
                .max(if visible { 5 } else { 15 });
            if elapsed >= interval {
                elapsed = 0;
                refresh(&h, false);
            }
        }
    });
}
pub fn release(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("tray") {
        app.state::<Desktop>().unsubscribe("tray");
        let _ = w.destroy();
    }
}
fn hide(app: &AppHandle) {
    let d = app.state::<Desktop>();
    if let Some(w) = app.get_webview_window("tray") {
        let _ = w.hide();
    }
    let version = d.tray.generation.fetch_add(1, SeqCst) + 1;
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(45)).await;
        if h.state::<Desktop>().tray.generation.load(SeqCst) == version
            && h.get_webview_window("tray")
                .is_some_and(|w| !w.is_visible().unwrap_or(true))
        {
            release(&h)
        }
    });
}
fn place(w: &WebviewWindow, point: (f64, f64), height: f64) -> Result<()> {
    let (x, y) = point;
    let Some(m) = w
        .app_handle()
        .monitor_from_point(x, y)?
        .or(w.primary_monitor()?)
    else {
        return Ok(());
    };
    let area = m.work_area();
    let scale = m.scale_factor();
    let (left, top) = (area.position.x as f64, area.position.y as f64);
    let margin = (6. * scale).round();
    let (max_w, max_h) = (area.size.width as f64, area.size.height as f64);
    let width = (392. * scale).min(max_w - 2. * margin);
    let height = (height.clamp(180., 670.) * scale).min(max_h - 2. * margin);
    let px = (x - width / 2.)
        .min(left + max_w - width - margin)
        .max(left + margin);
    let py = if y > top + max_h / 2. {
        y - height - margin
    } else {
        y + margin
    };
    let py = py.min(top + max_h - height - margin).max(top + margin);
    w.set_position(PhysicalPosition::new(px.round() as i32, py.round() as i32))?;
    w.set_size(PhysicalSize::new(
        width.round() as u32,
        height.round() as u32,
    ))?;
    Ok(())
}
pub fn toggle(app: &AppHandle, point: (f64, f64)) -> Result<()> {
    let d = app.state::<Desktop>();
    if d.tray.opening.swap(true, SeqCst) {
        return Ok(());
    }
    struct Guard<'a>(&'a AtomicBool);
    impl Drop for Guard<'_> {
        fn drop(&mut self) {
            self.0.store(false, SeqCst);
        }
    }
    let _guard = Guard(&d.tray.opening);
    if app
        .get_webview_window("tray")
        .is_some_and(|w| w.is_visible().unwrap_or(false))
    {
        hide(app);
        return Ok(());
    }
    *d.tray.anchor.lock() = point;
    d.tray.generation.fetch_add(1, SeqCst);
    let w = if let Some(w) = app.get_webview_window("tray") {
        w
    } else {
        let builder = desktop::builder(app, "tray", "tray.html")
            .inner_size(392., 390.)
            .decorations(false)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .always_on_top(true)
            .minimizable(false)
            .maximizable(false)
            .background_color(tauri::window::Color(19, 26, 36, 255));
        #[cfg(windows)]
        let builder = builder
            .transparent(true)
            .background_color(tauri::window::Color(0, 0, 0, 0));
        let w = builder.build()?;
        let h = app.clone();
        w.on_window_event(move |e| {
            if matches!(e, tauri::WindowEvent::Focused(false)) && !h.state::<Desktop>().test {
                hide(&h);
            }
        });
        w
    };
    place(&w, point, 390.)?;
    if !d.test {
        w.show()?;
        w.set_focus()?;
    }
    publish(app);
    refresh(app, true);
    Ok(())
}
pub async fn command(app: &AppHandle, d: &Desktop, method: &str, args: &V) -> Result<V> {
    match method {
        "init" => {
            #[cfg(feature = "ui-test")]
            crate::ui_test::test_result(json!({"event":"loaded","window":"tray"}));
            return Ok(d.engine.summary(d.tray.updating.load(SeqCst)));
        }
        "resize" => {
            let point = *d.tray.anchor.lock();
            if let Some(w) = app.get_webview_window("tray")
                && let Some(n) = args[0].as_f64()
            {
                place(&w, point, n)?;
            }
        }
        "refresh" => refresh(app, true),
        "hide" => hide(app),
        "exit" => {
            hide(app);
            desktop::quit(app);
        }
        "open" => {
            let mut target = None;
            if let Some(key) = args[0].as_str() {
                let p = d.engine.project(key)?;
                if let Some(name) = args[1].as_str() {
                    ensure!(
                        config::service(&p, name).is_ok(),
                        "{}",
                        tr("Сервис не найден")
                    );
                }
                target = Some(json!({"projectId":key,"service":args[1]}));
            }
            hide(app);
            desktop::show(app, target);
        }
        _ => bail!("Unknown method"),
    }
    Ok(V::Null)
}
