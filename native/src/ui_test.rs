//! Compiled only by the debug interaction suite. The parent owns both pipes.
//! No listening port, profile override, test command or evaluator in release builds.
use crate::{desktop::Desktop, tray};
use serde_json::{Value as V, json};
use std::io::BufRead;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub fn test_result(item: V) {
    println!("DH-TEST {item}");
}
pub fn start(app: &AppHandle) {
    let h = app.clone();
    std::thread::spawn(move || {
        test_result(json!({"event":"started"}));
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(item) = serde_json::from_str::<V>(&line) else {
                break;
            };
            let id = item["id"].as_u64().unwrap_or_default();
            let response = |value: V| test_result(json!({"id":id,"value":value}));
            let error = |s: &str| test_result(json!({"id":id,"error":s}));
            let label = if item["window"] == "tray" {
                "tray"
            } else {
                "main"
            };
            let win = h.get_webview_window(label);
            match item["op"].as_str() {
                Some("exit") => break,
                Some("panel") => {
                    tauri::async_runtime::block_on(h.state::<Desktop>().engine.refresh(true));
                    match tray::toggle(&h, (800., 600.)) {
                        Ok(()) => response(V::Null),
                        Err(e) => error(&e.to_string()),
                    }
                }
                Some("visible") => response(json!(win.map(|w| w.is_visible().unwrap_or(false)))),
                Some("eval") => {
                    let Some(w) = win else {
                        error("Missing WebView");
                        continue;
                    };
                    let Some(code) = item["code"].as_str() else {
                        error("Missing script");
                        continue;
                    };
                    let script = format!(
                        r#"(async()=>{{
                        const done = (item) => window.__TAURI_INTERNALS__.invoke("test_result",{{item}});
                        try{{const v=await ({code}); await done({{id:{id},value:v??null}});}}
                        catch(err){{await done({{id:{id},error:String(err)+' '+err.stack}});}}
                    }})()"#
                    );
                    if let Err(e) = w.eval(script) {
                        error(&e.to_string());
                    }
                }
                _ => error("Unknown test operation"),
            }
        }
        h.exit(0);
    });
}
