use crate::{list, text, tr};
use serde_json::{Value as V, json};
use std::collections::HashMap;

pub fn label(state: &str) -> &'static str {
    tr(match state {
        "running" => "Запущен",
        "stopped" => "Остановлен",
        "starting" => "Запускается",
        "stopping" => "Остановка",
        "error" => "Ошибка",
        "external" => "Внешний",
        "unknown" => "Недоступен",
        "legacy" => "Устарел",
        _ => "Проверка…",
    })
}
fn tone(row: &V) -> &'static str {
    if row.is_null() || row["state"] == "stopped" {
        "grey"
    } else if row["bad"] == true
        || row["health"] == "unhealthy"
        || matches!(text(&row["state"]), "unknown" | "error")
    {
        "red"
    } else if row["state"] != "running"
        || row["health"] == "starting"
        || (row["port"].as_u64().unwrap_or_default() > 0 && row["open"] != true)
    {
        "amber"
    } else {
        "green"
    }
}
fn combined<'a>(mut rows: impl Iterator<Item = &'a V>) -> &'static str {
    let Some(first) = rows.next() else {
        return "grey";
    };
    if !rows.all(|r| r["tone"] == first["tone"]) {
        return "amber";
    }
    match text(&first["tone"]) {
        "green" => "green",
        "red" => "red",
        "grey" => "grey",
        _ => "amber",
    }
}
fn project(p: &V, r: &V) -> V {
    let by_name: HashMap<_, _> = list(&r["states"])
        .iter()
        .map(|s| (text(&s["name"]), s))
        .collect();
    let services:Vec<_>=list(&p["services"]).iter().map(|s|{
        let row=by_name.get(text(&s["name"])).copied().unwrap_or(&V::Null);
        let port=row["port"].as_u64().or_else(||s["port"].as_u64()).unwrap_or_default();
        let failed=r["failed"]==true;
        let health=row["health"].as_str().unwrap_or_else(||{
            if row["bad"]==true {tr("Ошибка")}else if row["state"]=="running" && port!=0 && row["open"]!=true{tr("Порт закрыт")}else{""}
        });
        json!({"name":s["name"],"label":s["label"].as_str().unwrap_or(text(&s["name"])),"group":s["group"],"port":port,
               "tone":if failed{"red"}else{tone(row)},"active":row["active"]==true,
               "status":if failed{tr("Нет данных")}else{label(text(&row["state"]))},"health":health.chars().take(40).collect::<String>()})
    }).collect();
    json!({"id":p["id"],"name":p["name"],"tone":combined(services.iter()),
        "active":services.iter().filter(|s|s["active"]==true).count(),"problems":services.iter().filter(|s|s["tone"]=="red").count(),
        "time":r["time"].as_u64().unwrap_or_default(),"services":services})
}
pub fn summary(data: &V, reports: &HashMap<String, V>, updating: bool) -> V {
    let projects: Vec<_> = list(&data["projects"])
        .iter()
        .map(|p| project(p, reports.get(text(&p["id"])).unwrap_or(&V::Null)))
        .collect();
    json!({"tone":combined(projects.iter().filter(|p|!list(&p["services"]).is_empty())),"projects":projects,"updating":updating})
}
