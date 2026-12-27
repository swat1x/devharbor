//! The desktop and the integration tests use exactly the same engine.
//! No window, JavaScript interpreter or browser is needed to run it.
pub mod bridge;
pub mod clients;
pub mod config;
pub mod docker;
pub mod engine;
pub mod project;
pub mod summary;
pub mod system;

use serde_json::Value;
use std::sync::{
    LazyLock,
    atomic::{AtomicBool, Ordering},
};
static ENGLISH: AtomicBool = AtomicBool::new(false);
static TRANSLATIONS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../core/en.json")).expect("English dictionary")
});

pub fn language() -> &'static str {
    if ENGLISH.load(Ordering::Relaxed) {
        "en"
    } else {
        "ru"
    }
}
pub fn system_language(locale: &str) -> &'static str {
    if locale
        .trim()
        .split(['-', '_', '.'])
        .next()
        .is_some_and(|s| s.eq_ignore_ascii_case("ru"))
    {
        "ru"
    } else {
        "en"
    }
}
pub fn set_language(preference: &str, locale: &str) {
    let lang = match preference {
        "en" | "ru" => preference,
        _ => system_language(locale),
    };
    ENGLISH.store(lang == "en", Ordering::Relaxed);
}
pub fn tr(s: &'static str) -> &'static str {
    if language() == "en" {
        TRANSLATIONS.get(s).and_then(Value::as_str).unwrap_or(s)
    } else {
        s
    }
}
pub fn text(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
pub fn list(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn tail_chars(s: &str, n: usize) -> &str {
    s.char_indices()
        .rev()
        .nth(n)
        .map_or(s, |(idx, c)| &s[idx + c.len_utf8()..])
}
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
