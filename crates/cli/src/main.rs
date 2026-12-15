//! designhub-native: the fast half of the `designhub` CLI.
//!
//! Output is plain lines meant for agents: one fact per line, no decoration. `--json` where noted.
//! Exit codes: 0 ok, 1 findings (check, drift), 2 usage or IO error.

use designhub_core::design::Design;
use designhub_core::{drift, gen, interact, ops, query, render, validate};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

const VERSION: &str = env!("CARGO_PKG_VERSION");

const HELP: &str = "designhub-native <command> [args]

Read
  ctx [code files...]          context pack: manifest, open comments, what the files use
  q <text>                     search tokens, components, screens, comments
  tokens [glob] [--theme t] [--raw]
  component <name>             contract summary
  screens                      one line per screen: id, status, states, platforms
  screen <id> [--outline | --node <ref> | --state <s> | --full]
  flow [start]                 navigation edges, or screens reachable from start
  comments [--all]             open comments (and addressed, with --all)
  questions [--all]            open discovery questions
  diff <screen> [--base <git ref>]   node-level diff against a git ref (default HEAD)

Check
  check [--json]               validate screens, patterns, interactions, comments
  play <screen> <step>...      simulate: click #ref, swipe-left #ref, key esc, done #ref, back
  drift [screens...] [--native] [--json]

Write (validated before writing; approved screens move back to in_review)
  op <screen> <op>...          set, insert, move, remove, use, state, on, off, head, status
  new <screen|pattern> <id>    create from stdin
  put <brief.md|ia.json|fixtures/x.json|journeys/x.md>   write a discovery file from stdin (status in_review)
  ask <topic> <question> --option <text>... [--recommended n]
  comments done <id> --fix <sha> [reply]
  comments add <anchor> <text>

Make
  render <screen> [--state s] [--platform web|ios|android] [--theme t] [--out f] [--proto] [--no-frame]
  gen <screens...|--all> [--target react|expo|html] [--out dir] [--dry]
                               html: static clickable pages for any stack (site/<id>.html)

Global: --root <dir> (default: nearest parent with design/), --version";

struct Args {
    pos: Vec<String>,
    flags: BTreeMap<String, Vec<String>>,
}

const VALUE_FLAGS: &[&str] = &["assets", "root", "theme", "state", "platform", "out", "node", "target", "base", "fix", "option", "recommended", "player", "by"];

fn parse_args(raw: Vec<String>) -> Args {
    let mut pos = Vec::new();
    let mut flags: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut it = raw.into_iter();
    while let Some(a) = it.next() {
        if let Some(f) = a.strip_prefix("--") {
            let (k, v) = match f.split_once('=') {
                Some((k, v)) => (k.to_string(), Some(v.to_string())),
                None => (f.to_string(), None),
            };
            let v = match v {
                Some(v) => v,
                None if VALUE_FLAGS.contains(&k.as_str()) => it.next().unwrap_or_default(),
                None => String::new(),
            };
            flags.entry(k).or_default().push(v);
        } else {
            pos.push(a);
        }
    }
    Args { pos, flags }
}

impl Args {
    fn flag(&self, k: &str) -> Option<&str> {
        self.flags.get(k).and_then(|v| v.last()).map(String::as_str)
    }
    fn has(&self, k: &str) -> bool {
        self.flags.contains_key(k)
    }
}

fn find_root(start: &Path) -> Option<PathBuf> {
    let mut cur = Some(start);
    while let Some(d) = cur {
        if d.join("design").is_dir() {
            return Some(d.to_path_buf());
        }
        cur = d.parent();
    }
    None
}

fn walk(dir: &Path, base: &Path, out: &mut BTreeMap<String, String>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let rel = p.strip_prefix(base).unwrap_or(&p).to_string_lossy().replace('\\', "/");
        if p.is_dir() {
            if rel == "design/generated" || rel.ends_with("/node_modules") {
                continue;
            }
            walk(&p, base, out);
        } else if [".json", ".md", ".screen", ".svg"].iter().any(|x| rel.ends_with(x)) {
            if let Ok(s) = fs::read_to_string(&p) {
                out.insert(rel, s);
            }
        } else if [".png", ".jpg", ".jpeg", ".webp", ".avif"].iter().any(|x| rel.ends_with(x)) {
            // binary assets: only their presence matters here
            out.insert(rel, String::new());
        }
    }
}

fn load(root: &Path) -> Design {
    let mut files = BTreeMap::new();
    walk(&root.join("design"), root, &mut files);
    Design::from_files(files)
}

fn design_rev(d: &Design) -> String {
    let mut all = String::new();
    for (p, s) in &d.files {
        all.push_str(p);
        all.push_str(&gen::rev(s));
    }
    gen::rev(&all)
}

struct Out {
    buf: String,
}

impl Out {
    fn line(&mut self, s: impl AsRef<str>) {
        self.buf.push_str(s.as_ref());
        self.buf.push('\n');
    }
}

type R = Result<ExitCode, String>;

fn screen_file(d: &Design, id: &str) -> Option<String> {
    if d.screens.contains_key(id) {
        Some(format!("design/screens/{id}.screen"))
    } else if d.patterns.contains_key(id) {
        Some(format!("design/patterns/{id}.screen"))
    } else {
        None
    }
}

fn write_file(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    let p = root.join(rel);
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    fs::write(&p, content).map_err(|e| format!("{rel}: {e}"))
}

fn diag_lines(o: &mut Out, diags: &[(String, designhub_core::screen::Diag)]) -> (usize, usize) {
    let (mut e, mut w) = (0, 0);
    for (f, x) in diags {
        if x.warn {
            w += 1;
        } else {
            e += 1;
        }
        o.line(format!("{}{f}:{} {} {}", if x.warn { "warn " } else { "" }, x.line, x.rule, x.msg));
    }
    (e, w)
}

fn cmd(root: &Path, a: &Args, o: &mut Out) -> R {
    let c = a.pos.first().map(String::as_str).unwrap_or("");
    let rest: Vec<String> = a.pos.iter().skip(1).cloned().collect();
    let d = load(root);
    match c {
        "ctx" => {
            let code: Vec<(String, String)> = rest.iter().filter_map(|p| fs::read_to_string(root.join(p)).ok().map(|s| (p.clone(), s))).collect();
            o.line(format!("rev {}", design_rev(&d)));
            for l in query::ctx(&d, &code) {
                o.line(l);
            }
        }
        "q" => {
            let q = rest.join(" ");
            if q.is_empty() {
                return Err("q needs search text".into());
            }
            for l in query::search(&d, &q, 20) {
                o.line(l);
            }
        }
        "tokens" => {
            let glob = rest.first().map(String::as_str).unwrap_or("*");
            for l in query::tokens(&d, glob, a.flag("theme"), !a.has("raw")) {
                o.line(l);
            }
        }
        "component" => {
            let n = rest.first().ok_or("component needs a name")?;
            let c = d.contracts.get(n).ok_or_else(|| format!("no component {n}; have {}", d.contracts.keys().cloned().collect::<Vec<_>>().join(", ")))?;
            if a.has("json") {
                o.line(serde_json::to_string_pretty(c).unwrap_or_default());
            } else {
                o.line(format!("component {n} [{}] impl={}", d.contract_status(n).unwrap_or_default(), c.get("impl").and_then(|x| x.as_str()).unwrap_or("")));
                if let Some(desc) = c.get("description").and_then(|x| x.as_str()) {
                    o.line(format!("  {desc}"));
                }
                for (k, v) in d.contract_props(n) {
                    o.line(format!("  prop {k}={}", v.join("|")));
                }
                o.line(format!("  anatomy {}", d.contract_list(n, "anatomy").join(" ")));
                o.line(format!("  states {}", d.contract_list(n, "states").join(" ")));
                if let Some(t) = c.get("tokens").and_then(|x| x.as_object()) {
                    for (k, v) in t {
                        o.line(format!("  {k}: {}", v.as_str().unwrap_or("")));
                    }
                }
                if let Some(a11y) = c.get("a11y") {
                    o.line(format!("  a11y {a11y}"));
                }
                for r in d.contract_list(n, "rules") {
                    o.line(format!("  rule {r}"));
                }
            }
        }
        "screens" => {
            for (id, s) in d.screens.iter().chain(d.patterns.iter()) {
                let open = d.comments.iter().filter(|c| c.status == "open" && c.on.split('#').next() == Some(id)).count();
                o.line(format!(
                    "{} {id} [{}] states={} platform={}{}{}{}{}",
                    s.kind,
                    s.status,
                    s.all_states().join(","),
                    s.platforms().join(","),
                    s.overlay().map(|k| format!(" overlay={k}")).unwrap_or_default(),
                    if s.fidelity() == "wire" { " fidelity=wire" } else { "" },
                    s.variant_of().map(|(b, _)| format!(" variant-of={b}")).unwrap_or_default(),
                    if open > 0 { format!(" comments={open}") } else { String::new() }
                ));
            }
        }
        "screen" => {
            let id = rest.first().ok_or("screen needs an id")?;
            let s = d.screen_or_pattern(id).ok_or_else(|| format!("no screen {id}"))?;
            o.line(format!("rev {}", gen::rev(&s.source)));
            if let Some(r) = a.flag("node") {
                let e = d.expanded(id).unwrap_or_else(|| s.clone());
                let i = e.resolve(r).ok_or_else(|| format!("no node {r} in {id}"))?;
                o.line(query::node_source(&e, i));
            } else if let Some(st) = a.flag("state") {
                for l in query::state_view(s, st) {
                    o.line(l);
                }
            } else if a.has("outline") {
                for l in query::outline(s) {
                    o.line(l);
                }
            } else {
                o.buf.push_str(&s.source);
                if !s.source.ends_with('\n') {
                    o.buf.push('\n');
                }
                if a.has("full") {
                    for c in d.comments.iter().filter(|c| c.status != "resolved" && c.on.split('#').next() == Some(id.as_str())) {
                        o.line(format!("-- comment {} [{}] {}: {}", c.id, c.status, c.on, c.body.lines().next().unwrap_or("")));
                    }
                }
            }
        }
        "flow" => match rest.first() {
            Some(start) => {
                for s in interact::flow_screens(&d, start) {
                    o.line(s);
                }
            }
            None => {
                for e in interact::edges(&d) {
                    o.line(e.line());
                }
                o.line(format!("entries {}", interact::entries(&d).join(" ")));
            }
        },
        "comments" => match rest.first().map(String::as_str) {
            Some("done") => {
                let id = rest.get(1).ok_or("comments done needs an id")?;
                let fix = a.flag("fix").filter(|f| !f.is_empty()).ok_or("comments done needs --fix <commit>")?;
                let reply = rest.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
                let c = d.comments.iter().find(|c| &c.id == id).ok_or_else(|| format!("no comment {id}"))?;
                if c.status == "resolved" {
                    return Err(format!("{id} is resolved"));
                }
                let src = d.files.get(&c.path).cloned().unwrap_or_default();
                let mut lines: Vec<String> = src.lines().map(String::from).collect();
                let mut in_fm = false;
                let mut has_fix = false;
                let mut end = 0;
                for (i, l) in lines.iter_mut().enumerate() {
                    if l.trim() == "---" {
                        if in_fm {
                            end = i;
                            break;
                        }
                        in_fm = true;
                        continue;
                    }
                    if in_fm && l.starts_with("status:") {
                        *l = "status: addressed".into();
                    }
                    if in_fm && l.starts_with("fix:") {
                        *l = format!("fix: {fix}");
                        has_fix = true;
                    }
                }
                if !has_fix && end > 0 {
                    lines.insert(end, format!("fix: {fix}"));
                }
                let mut out = lines.join("\n");
                if !reply.is_empty() {
                    out.push_str(&format!("\n\n> agent: {reply}"));
                }
                out.push('\n');
                write_file(root, &c.path, &out)?;
                o.line(format!("{id} addressed fix={fix}"));
            }
            Some("add") => {
                let anchor = rest.get(1).ok_or("comments add needs an anchor like screen#node")?;
                let text = rest.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
                if text.is_empty() {
                    return Err("comments add needs text".into());
                }
                let n = d.comments.iter().filter_map(|c| c.id.strip_prefix("c-").and_then(|x| x.parse::<u32>().ok())).max().unwrap_or(0) + 1;
                let id = format!("c-{n:04}");
                let by = a.flag("by").unwrap_or("agent");
                let body = format!("---\non: {anchor}\nstatus: open\nby: {by}\nat: {}\n---\n{text}\n", today());
                write_file(root, &format!("design/comments/{id}.md"), &body)?;
                o.line(format!("{id} open on {anchor}"));
            }
            _ => {
                let all = a.has("all");
                for c in d.comments.iter().filter(|c| c.status == "open" || (all && c.status != "resolved")) {
                    o.line(format!("{} [{}] {} by {}{}", c.id, c.status, c.on, c.by, c.fix.as_ref().map(|f| format!(" fix={f}")).unwrap_or_default()));
                    for l in c.body.lines().filter(|l| !l.trim().is_empty()) {
                        o.line(format!("  {l}"));
                    }
                }
            }
        },
        "questions" => {
            let all = a.has("all");
            for q in d.questions.iter().filter(|q| all || q.status == "open") {
                o.line(format!("{} [{}] {}: {}", q.id, q.status, q.topic, q.ask));
                for (i, opt) in q.options.iter().enumerate() {
                    o.line(format!("  {}. {opt}{}", i + 1, if q.recommended == Some(i + 1) { " (recommended)" } else { "" }));
                }
                if let Some(ans) = &q.answer {
                    o.line(format!("  answer: {ans}"));
                }
            }
        }
        "ask" => {
            let topic = rest.first().ok_or("ask needs a topic")?;
            let question = rest.iter().skip(1).cloned().collect::<Vec<_>>().join(" ");
            let opts = a.flags.get("option").cloned().unwrap_or_default();
            if question.is_empty() || opts.len() < 2 || opts.len() > 5 {
                return Err("ask needs a question and 2 to 5 --option values".into());
            }
            let n = d.questions.iter().filter_map(|q| q.id.strip_prefix("q-").and_then(|x| x.parse::<u32>().ok())).max().unwrap_or(0) + 1;
            let id = format!("q-{n:03}");
            let rec = a.flag("recommended").map(|r| format!("recommended: {r}\n")).unwrap_or_default();
            let body = format!(
                "---\ntopic: {topic}\nstatus: open\n{rec}---\n{question}\n\n{}\n",
                opts.iter().map(|x| format!("- {x}")).collect::<Vec<_>>().join("\n")
            );
            write_file(root, &format!("design/questions/{id}.md"), &body)?;
            o.line(format!("{id} open ({topic})"));
        }
        "check" => {
            let diags = validate::validate_all(&d);
            if a.has("json") {
                let v: Vec<serde_json::Value> =
                    diags.iter().map(|(f, x)| serde_json::json!({"file": f, "line": x.line, "rule": x.rule, "msg": x.msg, "warn": x.warn})).collect();
                o.line(serde_json::to_string(&v).unwrap_or_default());
            } else {
                let (e, w) = diag_lines(o, &diags);
                o.line(format!("{} screens, {} patterns: {e} errors, {w} warnings", d.screens.len(), d.patterns.len()));
            }
            if diags.iter().any(|(_, x)| !x.warn) {
                return Ok(ExitCode::from(1));
            }
        }
        "play" => {
            let start = rest.first().ok_or("play needs a start screen")?;
            let steps: Vec<String> = rest.iter().skip(1).cloned().collect();
            for l in interact::play(&d, start, &steps)? {
                o.line(l);
            }
        }
        "drift" => {
            let mut code = BTreeMap::new();
            let native = a.has("native");
            for (id, s) in &d.screens {
                let p = gen::default_path(s, if native { "expo" } else { "react" });
                if let Ok(src) = fs::read_to_string(root.join(&p)) {
                    code.insert(p, src);
                }
                let _ = id;
            }
            let f = drift::check(&d, &code, &rest, native);
            if a.has("json") {
                let v: Vec<serde_json::Value> =
                    f.iter().map(|x| serde_json::json!({"screen": x.screen, "file": x.file, "rule": x.rule, "msg": x.msg, "warn": x.warn})).collect();
                o.line(serde_json::to_string(&v).unwrap_or_default());
            } else {
                for x in &f {
                    o.line(format!("{}{} {} {}: {}", if x.warn { "warn " } else { "" }, x.file, x.screen, x.rule, x.msg));
                }
                let errs = f.iter().filter(|x| !x.warn).count();
                o.line(format!("drift: {errs} errors, {} warnings", f.len() - errs));
            }
            if f.iter().any(|x| !x.warn) {
                return Ok(ExitCode::from(1));
            }
        }
        "op" => {
            let id = rest.first().ok_or("op needs a screen id")?;
            let file = screen_file(&d, id).ok_or_else(|| format!("no screen {id}"))?;
            let mut list: Vec<String> = rest.iter().skip(1).cloned().collect();
            if list.is_empty() || list == ["-"] {
                let mut s = String::new();
                std::io::stdin().read_to_string(&mut s).map_err(|e| e.to_string())?;
                list = s.lines().filter(|l| !l.trim().is_empty()).map(String::from).collect();
            }
            let src = d.files.get(&file).cloned().unwrap_or_default();
            let r = ops::apply(&d, &src, &list)?;
            let mut files = d.files.clone();
            files.insert(file.clone(), r.source.clone());
            let d2 = Design::from_files(files);
            let errs: Vec<(String, designhub_core::screen::Diag)> = validate::validate_all(&d2).into_iter().filter(|(f, x)| f == &file && !x.warn).collect();
            if !errs.is_empty() && !a.has("force") {
                let mut msg = String::from("not written:\n");
                for (f, x) in errs {
                    msg.push_str(&format!("{f}:{} {} {}\n", x.line, x.rule, x.msg));
                }
                return Err(msg.trim_end().to_string());
            }
            if !a.has("dry") {
                write_file(root, &file, &r.source)?;
            }
            for c in r.changes {
                o.line(c);
            }
            o.line(format!("rev {}", gen::rev(&r.source)));
        }
        "new" => {
            let kind = rest.first().map(String::as_str).ok_or("new needs screen or pattern")?;
            let id = rest.get(1).ok_or("new needs an id")?;
            if !matches!(kind, "screen" | "pattern") {
                return Err("new: screen or pattern".into());
            }
            if screen_file(&d, id).is_some() {
                return Err(format!("{id} exists; use op"));
            }
            let mut body = String::new();
            std::io::stdin().read_to_string(&mut body).map_err(|e| e.to_string())?;
            if !body.trim_start().starts_with(&format!("{kind} {id}")) {
                body = format!("{kind} {id}\n{body}");
            }
            let file = format!("design/{kind}s/{id}.screen");
            let mut files = d.files.clone();
            files.insert(file.clone(), body.clone());
            let d2 = Design::from_files(files);
            let diags: Vec<(String, designhub_core::screen::Diag)> = validate::validate_all(&d2).into_iter().filter(|(f, _)| f == &file).collect();
            if diags.iter().any(|(_, x)| !x.warn) && !a.has("force") {
                let mut e = Out { buf: String::new() };
                diag_lines(&mut e, &diags);
                return Err(format!("not written:\n{}", e.buf.trim_end()));
            }
            if !a.has("dry") {
                write_file(root, &file, &body)?;
            }
            diag_lines(o, &diags);
            o.line(format!("{file} rev {}{}", gen::rev(&body), if a.has("dry") { " (dry run, not written)" } else { "" }));
        }
        "put" => {
            let rel = rest.first().ok_or("put needs a path inside design/")?.trim_start_matches("design/").to_string();
            let ok_path = rel == "brief.md"
                || rel == "research.md"
                || rel == "ia.json"
                || (rel.starts_with("assets/") && rel.ends_with(".svg"))
                || (rel.starts_with("fixtures/") && rel.ends_with(".json"))
                || (rel.starts_with("journeys/") && rel.ends_with(".md"));
            if !ok_path || rel.contains("..") {
                return Err(
                    "put writes brief.md, research.md, ia.json, fixtures/<name>.json, journeys/<name>.md or assets/<name>.svg; screens use new and op".into()
                );
            }
            let mut body = String::new();
            std::io::stdin().read_to_string(&mut body).map_err(|e| e.to_string())?;
            if rel.ends_with(".svg") {
                if let Some(p) = svg_problem(&body) {
                    return Err(format!("not written: {p}"));
                }
            } else if rel.ends_with(".json") {
                let mut v: serde_json::Value = serde_json::from_str(&body).map_err(|e| format!("invalid JSON: {e}"))?;
                if rel == "ia.json" {
                    v["$extensions"] = serde_json::json!({ "designhub": { "status": "in_review", "by": "agent" } });
                }
                body = serde_json::to_string_pretty(&v).unwrap_or_default() + "\n";
            } else {
                let (_, text) = designhub_core::design::front_matter(&body);
                let mut problems = validate::copy_problems(&text);
                if rel == "research.md" && !text.contains("https://") {
                    problems.push("research.md cites its sources: add a link for each pattern".into());
                }
                if !problems.is_empty() {
                    return Err(format!("not written: {}", problems.join("; ")));
                }
                body = format!("---\nstatus: in_review\nby: agent\n---\n{}", text.trim_start());
                if !body.ends_with('\n') {
                    body.push('\n');
                }
            }
            let file = format!("design/{rel}");
            write_file(root, &file, &body)?;
            o.line(format!("{file} in_review"));
        }
        "diff" => {
            let id = rest.first().ok_or("diff needs a screen id")?;
            let file = screen_file(&d, id).ok_or_else(|| format!("no screen {id}"))?;
            let base = a.flag("base").unwrap_or("HEAD");
            let old = std::process::Command::new("git")
                .current_dir(root)
                .args(["show", &format!("{base}:./{file}")])
                .output()
                .ok()
                .filter(|x| x.status.success())
                .map(|x| String::from_utf8_lossy(&x.stdout).to_string())
                .unwrap_or_default();
            let mut files = d.files.clone();
            if old.is_empty() {
                files.remove(&file);
            } else {
                files.insert(file.clone(), old);
            }
            let d_old = Design::from_files(files);
            for l in tree_diff(&d_old, &d, id) {
                o.line(l);
            }
        }
        "render" => {
            let id = rest.first().ok_or("render needs a screen id")?;
            let tokens_css = fs::read_to_string(root.join("design/generated/tokens.css")).unwrap_or_default();
            let opts = render::Opts {
                state: a.flag("state").unwrap_or("default").into(),
                platform: a
                    .flag("platform")
                    .map(String::from)
                    .unwrap_or_else(|| d.screens.get(id).and_then(|s| s.platforms().first().cloned()).unwrap_or("web".into())),
                theme: a.flag("theme").unwrap_or("light").into(),
                tokens_css,
                frame: !a.has("no-frame"),
                player: Some(a.flag("player").unwrap_or("inline").into()),
                assets: a.flag("assets").map(String::from).unwrap_or_else(|| {
                    let abs = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
                    format!("file://{}/design/", abs.to_string_lossy().replace('\\', "/"))
                }),
            };
            let html = if a.has("proto") { render::prototype(&d, id, &opts)? } else { render::render(&d, id, &opts)? };
            match a.flag("out") {
                Some(p) if !p.is_empty() => {
                    fs::write(p, &html).map_err(|e| format!("{p}: {e}"))?;
                    o.line(format!("{p} {} bytes", html.len()));
                }
                _ => o.buf.push_str(&html),
            }
        }
        "gen" => {
            let target = a.flag("target").unwrap_or("react");
            let ids: Vec<String> = if a.has("all") || rest.is_empty() {
                d.screens
                    .iter()
                    .filter(|(_, s)| s.kind == "screen" && s.variant_of().is_none() && (target != "expo" || s.is_native()))
                    .filter(|(_, s)| a.has("all") || s.status == "approved")
                    .map(|(k, _)| k.clone())
                    .collect()
            } else {
                rest.clone()
            };
            if ids.is_empty() {
                o.line("no approved screens to build (pass ids or --all)");
                return Ok(ExitCode::SUCCESS);
            }
            for id in &ids {
                if let Some(s) = d.screens.get(id) {
                    if s.status != "approved" && !a.has("all") && !a.has("unapproved") {
                        return Err(format!("{id} is {}; code is built from approved screens (pass --unapproved for a preview)", s.status));
                    }
                }
            }
            let files = if target == "html" {
                // static export: one clickable page per screen (every reachable screen and state), plus the player
                let tokens_css = fs::read_to_string(root.join("design/generated/tokens.css")).unwrap_or_default();
                let mut v = vec![gen::GenFile { path: "site/dh-player.js".into(), code: render::PLAYER_JS.into() }];
                for id in &ids {
                    let opts = render::Opts {
                        theme: a.flag("theme").unwrap_or("light").into(),
                        tokens_css: tokens_css.clone(),
                        frame: false,
                        player: Some("dh-player.js".into()),
                        assets: "../design/".into(),
                        ..render::Opts::default()
                    };
                    let page = if id.contains('.') { id.replace('.', "-") } else { id.clone() };
                    v.push(gen::GenFile { path: format!("site/{page}.html"), code: render::prototype(&d, id, &opts)? });
                }
                v
            } else {
                gen::gen(&d, &ids, target)?
            };
            let out_dir = a.flag("out").map(PathBuf::from).unwrap_or_else(|| root.to_path_buf());
            for f in files {
                if a.has("dry") {
                    o.line(format!("== {}", f.path));
                    o.buf.push_str(&f.code);
                } else {
                    write_file(&out_dir, &f.path, &f.code)?;
                    o.line(format!("{} {} lines", f.path, f.code.lines().count()));
                }
            }
        }
        "" | "help" => o.line(HELP),
        x => return Err(format!("unknown command {x}\n\n{HELP}")),
    }
    Ok(ExitCode::SUCCESS)
}

/// Node-level diff of one screen between two designs.
fn tree_diff(old: &Design, new: &Design, id: &str) -> Vec<String> {
    let line_of = |d: &Design| -> BTreeMap<String, String> {
        let mut m = BTreeMap::new();
        if let Some(s) = d.screen_or_pattern(id) {
            for i in s.walk() {
                let n = &s.nodes[i];
                let mut l = format!("{}{} {}", n.conds.iter().map(|c| format!("@{c} ")).collect::<String>(), n.kind, designhub_core::lex::join(&n.args));
                for h in &n.handlers {
                    l.push_str(&format!(" | on {} -> {}", h.event_label(), h.action_label()));
                }
                m.insert(n.path.clone(), l.trim_end().to_string());
            }
            m.insert("header".into(), format!("{} {}", s.id, designhub_core::lex::join(&s.head)));
            m.insert("states".into(), s.states.join(" "));
            m.insert("status".into(), s.status.clone());
            m.insert("data".into(), s.data.clone().unwrap_or_default());
            m.insert("goal".into(), s.goal.clone().unwrap_or_default());
            for ov in &s.overrides {
                m.insert(format!("@{} {}", ov.conds.join(" @"), ov.target), designhub_core::lex::join(&ov.args));
            }
            for h in &s.handlers {
                m.insert(format!("on {}", h.event_label()), h.action_label());
            }
        }
        m
    };
    let a = line_of(old);
    let b = line_of(new);
    let mut out = Vec::new();
    if a.is_empty() {
        out.push(format!("new screen {id}"));
    }
    for (k, v) in &a {
        match b.get(k) {
            None => out.push(format!("- {k}: {v}")),
            Some(w) if w != v => out.push(format!("~ {k}: {v} => {w}")),
            _ => {}
        }
    }
    for (k, v) in &b {
        if !a.contains_key(k) && !a.is_empty() {
            out.push(format!("+ {k}: {v}"));
        }
    }
    if out.is_empty() {
        out.push("no changes".into());
    }
    out
}

fn today() -> String {
    // days since epoch -> civil date (UTC)
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let z = secs / 86400 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let dd = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, dd)
}

fn main() -> ExitCode {
    let a = parse_args(std::env::args().skip(1).collect());
    if a.has("version") {
        println!("{VERSION}");
        return ExitCode::SUCCESS;
    }
    if a.has("help") {
        println!("{HELP}");
        return ExitCode::SUCCESS;
    }
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let root = match a.flag("root") {
        Some(r) => PathBuf::from(r),
        None => match find_root(&cwd) {
            Some(r) => r,
            None if a.pos.first().map(String::as_str).unwrap_or("help") == "help" => cwd.clone(),
            None => {
                eprintln!("no design/ folder here or in a parent (run `designhub init`, or pass --root)");
                return ExitCode::from(2);
            }
        },
    };
    let mut o = Out { buf: String::new() };
    let code = match cmd(&root, &a, &mut o) {
        Ok(c) => c,
        Err(e) => {
            let _ = std::io::stdout().write_all(o.buf.as_bytes());
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    let _ = std::io::stdout().write_all(o.buf.as_bytes());
    code
}

/// Assets are data, not code: an SVG with scripts, event handlers or remote references is refused.
fn svg_problem(svg: &str) -> Option<String> {
    let t = svg.trim_start();
    let lower = t.to_ascii_lowercase();
    if !(lower.starts_with("<svg") || lower.starts_with("<?xml")) {
        return Some("not an SVG".into());
    }
    if svg.len() > 64 * 1024 {
        return Some(format!("{} KB; keep assets under 64 KB", svg.len() / 1024));
    }
    if lower.contains("<script") || lower.contains("<foreignobject") {
        return Some("scripts and foreignObject are not allowed".into());
    }
    if lower.split(|c: char| c.is_whitespace()).any(|w| w.starts_with("on") && w.contains('=')) {
        return Some("event handler attributes are not allowed".into());
    }
    if lower.contains("href=\"http") || lower.contains("url(http") {
        return Some("remote references are not allowed; embed what the asset needs".into());
    }
    None
}
