use crate::{config, engine::Engine, language, system, tr};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::fs;

pub fn sync(engine: &Engine) -> Result<()> {
    let adapter = engine.dir.join("mcp.cjs");
    let Ok(meta) = adapter.symlink_metadata() else {
        return Ok(());
    };
    ensure!(
        meta.is_file(),
        "{}",
        tr("Выберите обычный файл вместо символической ссылки")
    );
    let data = fs::read(engine.base.join("dist/mcp.cjs"))?;
    if fs::read(&adapter)? != data {
        config::atomic(&adapter, &data)?;
    }
    Ok(())
}
pub async fn connect(engine: &Engine, client: &str) -> Result<Value> {
    ensure!(
        matches!(client, "codex" | "claude"),
        "{}",
        tr("Неизвестный клиент")
    );
    let entry = engine.base.join("dist/connect.cjs");
    let message = tr(
        "Для подключения установите Node.js 22+ и CLI выбранного клиента. Затем перезапустите DevHarbor.",
    );
    system::capture("node", &["--version"], &engine.dir, 5)
        .await
        .context(message)?;
    let raw = system::output(
        system::program("node")
            .current_dir(&engine.dir)
            .arg(entry)
            .arg(client)
            .arg(&engine.base)
            .arg(&engine.dir)
            .arg(language()),
        125,
        false,
    )
    .await?;
    Ok(serde_json::from_str(&raw)?)
}
