use super::*;
use std::sync::Arc;
use tokio::time::sleep;

fn queue() -> Arc<Reviews> {
    Arc::new(Reviews::new(Arc::new(|_, _| {})))
}
async fn wait(q: &Reviews, n: usize) -> String {
    for _ in 0..100 {
        let snap = q.snapshot();
        if snap["count"] == n {
            return text(&snap["current"]["key"]).to_owned();
        }
        sleep(Duration::from_millis(5)).await;
    }
    panic!("Review count did not reach {n}")
}
fn enqueue(q: &Arc<Reviews>) -> tokio::task::JoinHandle<Result<()>> {
    let q = q.clone();
    tokio::spawn(async move { q.request("start", &V::Null, &json!([])).await })
}
#[tokio::test]
async fn only_shown_head_may_be_answered() {
    let q = queue();
    let a = enqueue(&q);
    let key = wait(&q, 1).await;
    let b = enqueue(&q);
    assert_eq!(wait(&q, 2).await, key);
    assert!(!q.answer(&key, true));
    assert!(q.shown(&key));
    assert!(q.answer(&key, true));
    a.await.unwrap().unwrap();
    let second = wait(&q, 1).await;
    assert_ne!(second, key);
    assert!(!q.answer(&key, true));
    assert!(q.shown(&second));
    assert!(q.answer(&second, false));
    assert!(
        b.await
            .unwrap()
            .unwrap_err()
            .to_string()
            .contains("[MCP_DECLINED]")
    );
    assert_eq!(q.snapshot()["count"], 0);
}
#[tokio::test]
async fn wait_timeout_review_timeout_close_disable_and_disconnect_are_distinct() {
    let q = Arc::new(Reviews {
        wait: Duration::from_millis(150),
        manual: Duration::from_millis(80),
        ..Reviews::new(Arc::new(|_, _| {}))
    });
    assert!(
        enqueue(&q)
            .await
            .unwrap()
            .unwrap_err()
            .to_string()
            .contains("[MCP_QUEUE_TIMEOUT]")
    );
    let pending = enqueue(&q);
    q.shown(&wait(&q, 1).await);
    assert!(
        pending
            .await
            .unwrap()
            .unwrap_err()
            .to_string()
            .contains("[MCP_TIMEOUT]")
    );
    for reason in [
        "WINDOW_CLOSED",
        "DISABLED",
        "WINDOW_UNAVAILABLE",
        "CANCELLED",
    ] {
        let both = [enqueue(&q), enqueue(&q)];
        wait(&q, 2).await;
        q.close(reason);
        for pending in both {
            assert!(
                pending
                    .await
                    .unwrap()
                    .unwrap_err()
                    .to_string()
                    .contains(&format!("[MCP_{reason}]"))
            );
        }
    }
    let pending = enqueue(&q);
    wait(&q, 1).await;
    pending.abort();
    let _ = pending.await;
    assert_eq!(q.snapshot()["count"], 0);
}
#[test]
fn log_bounds_and_secret_masking() {
    let raw = "obsolete\nhttps://person:hunter2@localhost/\nAUTHORIZATION: Bearer token123\n{\"password\": \"top-secret\"}\nPrivate: xYz-123\n";
    let view = excerpt(raw, 4, &json!({"services":[{"env":{"AUTH":"xYz-123"}}]}));
    assert_eq!(view["truncated"], true);
    for marker in [
        "obsolete",
        "person",
        "hunter2",
        "token123",
        "top-secret",
        "xYz-123",
    ] {
        assert!(!text(&view["text"]).contains(marker));
    }
    assert!(text(&view["text"]).contains("localhost"));
    assert_eq!(
        text(&excerpt(&"m".repeat(25000), 10, &V::Null)["text"]).len(),
        24000
    );
}
#[tokio::test]
async fn approved_payload_must_still_match_and_secrets_stay_masked() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let e = Engine::new(tmp.path().into(), tmp.path().into(), Arc::new(|_, _| {}))?;
    let p = json!({"name":"Before","root":tmp.path(),"services":[{"name":"web","type":"process","command":"echo 1","env":{"SECRET":"private-value"}}]});
    let key = e.save(&p, None, false, None).await?;
    let request = json!({"token":"test","tool":"list_projects","args":{}});
    assert!(handle(&e, "invalid", &request).await.is_err());
    let visible = handle(&e, "test", &request).await?;
    assert_eq!(visible[0]["services"][0]["env"]["SECRET"], "***");
    let mut args = visible[0].clone();
    args["projectId"] = key.clone();
    args["name"] = "After".into();
    let request = json!({"token":"test","tool":"configure_project","args":args});
    let send = || {
        let eng = e.clone();
        let msg = request.clone();
        tokio::spawn(async move { handle(&eng, "test", &msg).await })
    };
    let pending = send();
    let review = wait(&e.reviews, 1).await;
    e.tabs(text(&key), &json!({"type":"create","tab":"Changed"}))?;
    e.reviews.shown(&review);
    e.reviews.answer(&review, true);
    assert!(
        pending
            .await?
            .unwrap_err()
            .to_string()
            .contains("MCP_CHANGED")
    );
    let next = send();
    let review = wait(&e.reviews, 1).await;
    e.reviews.shown(&review);
    e.reviews.answer(&review, true);
    next.await??;
    assert_eq!(
        e.project(text(&key))?["services"][0]["env"]["SECRET"],
        "private-value"
    );
    let pending = send();
    wait(&e.reviews, 1).await;
    e.settings(5, false, true, "auto")?;
    assert!(
        pending
            .await?
            .unwrap_err()
            .to_string()
            .contains("MCP_DISABLED")
    );
    Ok(())
}
#[tokio::test]
async fn disconnected_pipe_retires_its_prompt() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let e = Engine::new(tmp.path().into(), tmp.path().into(), Arc::new(|_, _| {}))?;
    let request = json!({"token":"test","tool":"configure_project","args":{"name":"x","root":tmp.path(),"services":[]}});
    let (a, mut b) = tokio::io::duplex(8192);
    let server = tokio::spawn(serve(a, e.clone(), "test".into()));
    b.write_all(format!("{request}\n").as_bytes()).await?;
    wait(&e.reviews, 1).await;
    drop(b);
    server.await??;
    assert_eq!(e.reviews.snapshot()["count"], 0);
    assert_eq!(e.setting("projects"), json!([]));
    Ok(())
}
