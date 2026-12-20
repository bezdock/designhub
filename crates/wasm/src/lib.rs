//! A tiny C ABI so the review app can use the core without generated glue.
//! JS writes a UTF-8 JSON request into memory from `dh_alloc`, calls `dh_call(ptr, len)`,
//! and reads the JSON reply at `dh_out_ptr()` / `dh_out_len()`.
//!
//! Request: `{"cmd": "...", "files": {path: text}, ...}`. Commands:
//! - `screens` -> `[{id, kind, status, states, platforms, variant_of, title, goal, entry}]`
//! - `check` -> `[{file, line, rule, msg, warn}]`
//! - `render` `{id, state?, platform?, theme?, tokens_css?, frame?}` -> `{html}`
//! - `prototype` `{id, ...same}` -> `{html}`
//! - `diff` `{id, base: {path: text}}` -> `{lines}`
//! - `tree` `{id}` -> `{nodes, handlers, overrides}`: each node with its path, source lines and handlers, for tying file lines to rendered parts
use designhub_core::{design::Design, diff, drift, gen, render, validate};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::BTreeMap;

thread_local! {
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn dh_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `dh_alloc(len)`; ownership returns here and the buffer is freed.
#[no_mangle]
pub unsafe extern "C" fn dh_call(ptr: *mut u8, len: usize) {
    let bytes = Vec::from_raw_parts(ptr, len, len);
    let reply = match serde_json::from_slice::<Value>(&bytes) {
        Ok(req) => call(&req).unwrap_or_else(|e| json!({ "error": e })),
        Err(e) => json!({ "error": e.to_string() }),
    };
    OUT.with(|o| *o.borrow_mut() = serde_json::to_vec(&reply).unwrap_or_default());
}

#[no_mangle]
pub extern "C" fn dh_out_ptr() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn dh_out_len() -> usize {
    OUT.with(|o| o.borrow().len())
}

fn files_of(v: &Value) -> BTreeMap<String, String> {
    v.as_object().map(|m| m.iter().filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string()))).collect()).unwrap_or_default()
}

fn s<'a>(req: &'a Value, k: &str) -> Option<&'a str> {
    req.get(k).and_then(|v| v.as_str())
}

fn call(req: &Value) -> Result<Value, String> {
    let d = Design::from_files(files_of(&req["files"]));
    match s(req, "cmd").unwrap_or("") {
        "screens" => Ok(Value::Array(
            d.screens
                .iter()
                .chain(d.patterns.iter())
                .map(|(id, x)| {
                    json!({ "id": id, "kind": x.kind, "status": x.status, "states": x.all_states(), "platforms": x.platforms(),
                            "variant_of": x.variant_of().map(|v| v.0), "title": x.head_word("title"), "goal": x.goal,
                            "entry": x.has_flag("entry") })
                })
                .collect(),
        )),
        "check" => Ok(Value::Array(
            validate::validate_all(&d).into_iter().map(|(f, x)| json!({ "file": f, "line": x.line, "rule": x.rule, "msg": x.msg, "warn": x.warn })).collect(),
        )),
        c @ ("render" | "prototype") => {
            let id = s(req, "id").ok_or("id is required")?;
            let o = render::Opts {
                state: s(req, "state").unwrap_or("default").into(),
                platform: s(req, "platform")
                    .map(String::from)
                    .unwrap_or_else(|| d.screens.get(id).and_then(|x| x.platforms().first().cloned()).unwrap_or("web".into())),
                theme: s(req, "theme").unwrap_or("dark").into(),
                tokens_css: s(req, "tokens_css").unwrap_or("").into(),
                frame: req.get("frame").and_then(|v| v.as_bool()).unwrap_or(true),
                player: Some(s(req, "player").unwrap_or("inline").into()),
                assets: s(req, "assets").unwrap_or("").into(),
            };
            let html = if c == "render" { render::render(&d, id, &o)? } else { render::prototype(&d, id, &o)? };
            Ok(json!({ "html": html }))
        }
        "diff" => {
            let id = s(req, "id").ok_or("id is required")?;
            let base = Design::from_files(files_of(&req["base"]));
            Ok(json!({ "lines": diff::tree_diff(&base, &d, id) }))
        }
        "tree" => {
            let id = s(req, "id").ok_or("id is required")?;
            let sc = d.expanded(id).ok_or(format!("no screen {id}"))?;
            let h = |x: &designhub_core::screen::Handler| json!({ "event": x.event_label(), "action": x.action_label(), "verb": x.verb, "target": x.target, "line": x.line });
            let nodes: Vec<Value> = sc
                .nodes
                .iter()
                .map(|n| {
                    json!({ "path": n.path, "id": n.id, "explicit": n.explicit, "kind": n.kind, "args": n.args.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                            "conds": n.conds, "parent": n.parent, "line": n.line, "end_line": n.end_line, "depth": n.depth, "comment": n.comment,
                            "handlers": n.handlers.iter().map(h).collect::<Vec<_>>() })
                })
                .collect();
            let overrides: Vec<Value> = sc
                .overrides
                .iter()
                .map(|o| json!({ "conds": o.conds, "target": o.target, "args": o.args.iter().map(|t| t.to_string()).collect::<Vec<_>>(), "line": o.line }))
                .collect();
            Ok(json!({ "nodes": nodes, "handlers": sc.handlers.iter().map(h).collect::<Vec<_>>(), "overrides": overrides }))
        }
        "gen" => {
            let ids: Vec<String> = req["ids"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
            let out = gen::gen(&d, &ids, s(req, "target").unwrap_or("react"))?;
            Ok(Value::Array(out.into_iter().map(|f| json!({ "path": f.path, "code": f.code })).collect()))
        }
        "drift" => {
            let code = files_of(&req["code"]);
            let f = drift::check(&d, &code, &[], req.get("native").and_then(|v| v.as_bool()).unwrap_or(false));
            Ok(Value::Array(f.into_iter().map(|x| json!({ "screen": x.screen, "file": x.file, "rule": x.rule, "msg": x.msg, "warn": x.warn })).collect()))
        }
        x => Err(format!("unknown cmd {x}")),
    }
}
