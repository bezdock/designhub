//! Screen -> code, with no model in the loop.
//!
//! `react`: a React component styled with Tailwind v4 utilities that read the design's CSS variables
//! (`gap-(--space-4)`, `text-(color:--color-text-muted)`, `[font:var(--type-body-md)]`).
//! `expo`: a React Native component with resolved token values (colors as hex, dimensions as numbers).
//!
//! Every element carries the node path (`data-dh` on web, `testID` on native) so `drift` can compare the
//! code with the screen. The header records the screen rev the code was built from.

use crate::design::{css_var, is_alias, Design};
use crate::lex::Tok;
use crate::screen::{breakpoint, is_primitive, Handler, Node, Screen, PLATFORMS};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

#[derive(Debug, Clone)]
pub struct GenFile {
    pub path: String,
    pub code: String,
}

/// Stable short content hash (FNV-1a 64), used as a screen rev.
pub fn rev(src: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in src.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")[..12].to_string()
}

pub fn pascal(s: &str) -> String {
    s.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|p| !p.is_empty())
        .map(|p| {
            let mut c = p.chars();
            c.next().map(|f| f.to_ascii_uppercase().to_string() + c.as_str()).unwrap_or_default()
        })
        .collect()
}

pub fn camel(s: &str) -> String {
    let p = pascal(s);
    let mut c = p.chars();
    c.next().map(|f| f.to_ascii_lowercase().to_string() + c.as_str()).unwrap_or_default()
}

fn js(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

fn jsx_text(s: &str) -> String {
    if s.chars().any(|c| matches!(c, '{' | '}' | '<' | '>' | '&' | '"' | '\'')) || s.trim() != s {
        format!("{{{}}}", js(s))
    } else {
        s.to_string()
    }
}

/// Relative import from one file to another, without extension.
pub fn rel_import(from: &str, to: &str) -> String {
    let from_dir: Vec<&str> = from.split('/').collect::<Vec<_>>()[..from.split('/').count().saturating_sub(1)].to_vec();
    let to_parts: Vec<&str> = to.split('/').collect();
    let mut common = 0;
    while common < from_dir.len() && common + 1 < to_parts.len() && from_dir[common] == to_parts[common] {
        common += 1;
    }
    let ups = from_dir.len() - common;
    let mut p = if ups == 0 { "./".to_string() } else { "../".repeat(ups) };
    p.push_str(&to_parts[common..].join("/"));
    for ext in [".tsx", ".ts", ".jsx", ".js"] {
        if let Some(s) = p.strip_suffix(ext) {
            return s.to_string();
        }
    }
    p
}

/// TypeScript type for a fixture value.
fn ts_type(v: &Value, indent: usize) -> String {
    match v {
        Value::String(_) => "string".into(),
        Value::Number(_) => "number".into(),
        Value::Bool(_) => "boolean".into(),
        Value::Null => "unknown".into(),
        Value::Array(a) => {
            // merge object rows so optional keys are typed
            let mut merged = serde_json::Map::new();
            let mut other = None;
            for x in a {
                match x {
                    Value::Object(o) => {
                        for (k, v) in o {
                            merged.entry(k.clone()).or_insert(v.clone());
                        }
                    }
                    x => other = Some(x.clone()),
                }
            }
            let inner =
                if !merged.is_empty() { ts_type(&Value::Object(merged), indent) } else { other.map(|o| ts_type(&o, indent)).unwrap_or("unknown".into()) };
            format!("{inner}[]")
        }
        Value::Object(o) => {
            let pad = "  ".repeat(indent + 1);
            let mut s = "{\n".to_string();
            for (k, v) in o {
                let key = if k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') { k.clone() } else { js(k) };
                let _ = writeln!(s, "{pad}{key}: {};", ts_type(v, indent + 1));
            }
            s.push_str(&"  ".repeat(indent));
            s.push('}');
            s
        }
    }
}

/// Default code path for a screen.
pub fn default_path(s: &Screen, target: &str) -> String {
    if target == "expo" {
        // impl-native= points at the app's screen in any stack (Expo, SwiftUI, Compose); drift reads it
        return s.head_word("impl-native").unwrap_or_else(|| format!("src/native/screens/{}.tsx", pascal(&s.id)));
    }
    s.impl_path().unwrap_or_else(|| format!("src/screens/{}.tsx", pascal(&s.id)))
}

fn key_name(k: &str) -> String {
    match k {
        "esc" | "escape" => "Escape".into(),
        "enter" => "Enter".into(),
        "space" => " ".into(),
        "tab" => "Tab".into(),
        "up" => "ArrowUp".into(),
        "down" => "ArrowDown".into(),
        "left" => "ArrowLeft".into(),
        "right" => "ArrowRight".into(),
        k => k.to_string(),
    }
}

const BOOL_STATES: &[&str] = &["loading", "disabled", "selected"];

// ---------------------------------------------------------------- shared walker state

struct G<'a> {
    d: &'a Design,
    s: &'a Screen,
    native: bool,
    out: String,
    components: BTreeSet<String>,
    icons: BTreeSet<String>,
    uses_gestures: bool,
    actions: BTreeSet<String>,
    /// default fixture data, to tell row fields from screen fields
    data: Value,
    /// tokens used (native: resolved into the token module)
    tokens: BTreeSet<String>,
    /// list field whose rows are in scope (`row`)
    row_field: Option<String>,
    /// local assets imported by the screen: design path -> identifier
    assets: BTreeMap<String, String>,
}

fn args_of(n: &Node) -> &[Tok] {
    &n.args
}

impl G<'_> {
    fn line(&mut self, depth: usize, s: &str) {
        for _ in 0..depth {
            self.out.push_str("  ");
        }
        self.out.push_str(s);
        self.out.push('\n');
    }

    fn path(&self, i: usize) -> String {
        format!("{}#{}", self.s.id, self.s.nodes[i].path)
    }

    fn bind_expr(&self, b: &str, row: Option<&str>) -> String {
        let path = b.trim_start_matches('.');
        let first = path.split('.').next().unwrap_or("");
        if let Some(r) = row {
            let row_has = self.row_sample(r).map(|v| v.get(first).is_some()).unwrap_or(true);
            if row_has || self.data.get(first).is_none() {
                return format!("{r}.{path}");
            }
        }
        format!("data.{path}")
    }

    fn row_sample(&self, _r: &str) -> Option<Value> {
        self.row_field.as_ref().and_then(|f| self.data.get(f)).and_then(|a| a.as_array()).and_then(|a| a.first()).cloned()
    }

    fn text_expr(&self, t: &Tok, row: Option<&str>) -> Option<String> {
        match t {
            Tok::Str(s) => Some(jsx_text(s)),
            Tok::Bind(b) => Some(format!("{{{}}}", self.bind_expr(b, row))),
            _ => None,
        }
    }

    /// prop value expression: `"x"` or `{expr}`
    fn prop_expr(&self, t: &Tok, row: Option<&str>) -> String {
        match t {
            Tok::Str(s) | Tok::Word(s) => js(s),
            Tok::Bind(b) => format!("{{{}}}", self.bind_expr(b, row)),
            _ => "{undefined}".into(),
        }
    }

    fn value_expr(&self, t: &Tok, row: Option<&str>) -> String {
        match t {
            Tok::Str(s) | Tok::Word(s) => js(s),
            Tok::Bind(b) => self.bind_expr(b, row),
            _ => "undefined".into(),
        }
    }
}

// ---------------------------------------------------------------- tailwind (web)

fn tw_var(name: &str) -> String {
    format!("({})", css_var(name))
}

fn tw_for(d: &Design, kind: &str, args: &[Tok]) -> Vec<String> {
    let mut c: Vec<String> = Vec::new();
    let container = matches!(kind, "stack" | "shell" | "safe-area" | "row" | "grid" | "list" | "frame" | "scroll" | "use");
    for t in args {
        match t {
            Tok::Kv(k, v) => {
                let w = v.word().unwrap_or("");
                let tv = tw_var(w);
                match (k.as_str(), w) {
                    ("gap", _) => c.push(format!("gap-{tv}")),
                    ("pad", _) => c.push(format!("p-{tv}")),
                    ("padx", _) => c.push(format!("px-{tv}")),
                    ("pady", _) => c.push(format!("py-{tv}")),
                    ("radius", _) => c.extend([format!("rounded-{tv}"), "overflow-hidden".into()]),
                    ("w", "fill") => c.extend(["w-full".into(), "self-stretch".into()]),
                    ("w", "hug") => c.extend(["w-auto".into(), "self-start".into()]),
                    ("w", _) => c.push(format!("w-{tv}")),
                    ("h", "fill") => c.push("flex-1".into()),
                    ("h", "screen") => c.push("min-h-dvh".into()),
                    ("h", _) => c.extend([format!("h-{tv}"), "flex-none".into()]),
                    ("maxw", _) if kind == "text" => c.push(format!("max-w-{tv}")),
                    ("maxw", _) => c.extend([format!("max-w-{tv}"), "w-full".into(), "mx-auto".into()]),
                    ("minh", _) => c.push(format!("min-h-{tv}")),
                    ("maxh", _) => c.push(format!("max-h-{tv}")),
                    ("minw", _) => c.push(format!("min-w-{tv}")),
                    ("size", _) => c.push(format!("size-{tv}")),
                    ("inset", _) => c.extend(["absolute".into(), format!("inset-{tv}")]),
                    ("top" | "bottom" | "left" | "right", _) => c.extend(["absolute".into(), format!("{k}-{tv}")]),
                    ("z", z) => c.push(format!("z-{z}")),
                    ("glass", _) => c.extend([format!("backdrop-blur-{tv}"), "backdrop-saturate-140".into()]),
                    ("enter", _) => c.push(format!("animate-[dh-{}_var({})_both]", crate::render::enter_preset(d, w), css_var(w))),
                    ("place", p) => c.extend(std::iter::once("absolute".to_string()).chain(place_tw(p).split(' ').map(String::from))),
                    ("bg", _) if d.token_type(w).as_deref() == Some("gradient") => c.push(format!("bg-(image:{})", css_var(w))),
                    ("bg", _) => c.push(format!("bg-{tv}")),
                    ("fg", _) => c.push(format!("text-(color:{})", css_var(w))),
                    ("border", _) => c.extend(["border".into(), format!("border-{tv}")]),
                    ("shadow", _) => c.push(format!("shadow-{tv}")),
                    ("type", _) => c.push(format!("[font:var({})]", css_var(w))),
                    ("align", a) => c.push(format!("items-{a}")),
                    ("justify", j) => c.push(format!("justify-{j}")),
                    ("cols", n) => c.push(format!("grid-cols-{n}")),
                    ("ratio", r) => c.push(format!("aspect-[{}]", r.replace(':', "/"))),
                    _ => {}
                }
            }
            Tok::Word(w) if w.contains('.') => match d.token_type(w).as_deref() {
                Some("typography") => c.push(format!("[font:var({})]", css_var(w))),
                Some("color") => c.push(format!("text-(color:{})", css_var(w))),
                Some("dimension") if kind == "icon" => c.push(format!("size-{}", tw_var(w))),
                Some("shadow") => c.push(format!("shadow-{}", tw_var(w))),
                _ => {}
            },
            Tok::Word(w) => match w.as_str() {
                "wrap" => c.push("flex-wrap".into()),
                "grow" => c.extend(["flex-1".into(), "min-w-0".into()]),
                "hide" => c.push("hidden".into()),
                "show" => c.push(if container { "flex".into() } else { "block".into() }),
                "sticky" => c.extend(["sticky".into(), "top-0".into(), "z-10".into()]),
                "clip" => c.push("overflow-hidden".into()),
                "layer" => c.push("absolute".into()),
                "marquee" => c.push("dh-marquee".into()),
                "center" => c.push("text-center".into()),
                "end" if !container => c.push("text-end".into()),
                _ => {}
            },
            _ => {}
        }
    }
    c
}

/// Tailwind edges for a layer placed inside a frame (see render::place_css).
fn place_tw(p: &str) -> &'static str {
    match p {
        "top-start" => "top-0 left-0",
        "top" => "top-0 left-1/2 -translate-x-1/2",
        "top-end" => "top-0 right-0",
        "start" => "top-1/2 left-0 -translate-y-1/2",
        "center" => "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
        "end" => "top-1/2 right-0 -translate-y-1/2",
        "bottom-start" => "bottom-0 left-0",
        "bottom" => "bottom-0 left-1/2 -translate-x-1/2",
        "bottom-end" => "bottom-0 right-0",
        _ => "inset-0",
    }
}

fn base_tw(kind: &str) -> &'static str {
    match kind {
        "stack" | "shell" | "safe-area" | "list" => "flex flex-col",
        "row" => "flex flex-row items-center",
        "grid" => "grid",
        "scroll" => "overflow-auto",
        "frame" => "relative",
        "spacer" => "flex-1",
        "use" => "contents",
        "divider" => "border-0 border-t border-current opacity-20",
        "nav-bar" => "sticky top-0 z-10 flex items-center gap-2",
        "tab-bar" => "sticky bottom-0 z-10 flex justify-around",
        "tab" => "flex flex-col items-center",
        "media" => "block bg-current/10",
        _ => "",
    }
}

/// className expression for a node: base + args, breakpoint overrides as `md:` classes,
/// state overrides as conditional classes.
fn class_expr(g: &G, i: usize) -> String {
    let n = &g.s.nodes[i];
    let base = if n.kind == "media" && n.attr("src").is_some() { "block" } else { base_tw(&n.kind) };
    let mut fixed: Vec<String> = base.split(' ').filter(|s| !s.is_empty()).map(String::from).collect();
    for c in tw_for(g.d, &n.kind, args_of(n)) {
        if !fixed.contains(&c) {
            fixed.push(c);
        }
    }
    // breakpoint-only node
    if let Some(bp) = n.conds.iter().find(|c| breakpoint(c).is_some()) {
        let disp = if base_tw(&n.kind).starts_with("flex") {
            "flex"
        } else if n.kind == "grid" {
            "grid"
        } else {
            "block"
        };
        fixed.insert(0, "hidden".into());
        fixed.push(format!("{bp}:{disp}"));
    }
    let mut cond: Vec<(String, Vec<String>)> = Vec::new();
    for ov in &g.s.overrides {
        if g.s.resolve(&ov.target) != Some(i) {
            continue;
        }
        let bp: Vec<&String> = ov.conds.iter().filter(|c| breakpoint(c).is_some()).collect();
        let st: Vec<&String> = ov.conds.iter().filter(|c| breakpoint(c).is_none() && !PLATFORMS.contains(&c.as_str())).collect();
        if ov.conds.iter().any(|c| PLATFORMS.contains(&c.as_str()) && c != "web") {
            continue;
        }
        let mut cls = tw_for(g.d, &n.kind, &ov.args);
        cls.dedup();
        for b in &bp {
            cls = cls.into_iter().map(|c| format!("{b}:{c}")).collect();
        }
        if cls.is_empty() {
            continue;
        }
        if st.is_empty() {
            fixed.extend(cls);
        } else {
            let test = st.iter().map(|s| format!("state === {}", js(s))).collect::<Vec<_>>().join(" && ");
            cond.push((test, cls));
        }
    }
    if cond.is_empty() {
        return if fixed.is_empty() { String::new() } else { format!(" className=\"{}\"", fixed.join(" ")) };
    }
    let mut t = format!(" className={{`{}", fixed.join(" "));
    for (test, cls) in cond {
        let _ = write!(t, "${{{test} ? ' {}' : ''}}", cls.join(" "));
    }
    t.push_str("`}");
    t
}

// ---------------------------------------------------------------- handlers

fn nav_call(g: &G, h: &Handler, row: Option<&str>) -> String {
    let with = h.with().map(|w| format!(", with: {}", js(w))).unwrap_or_default();
    match h.verb.as_str() {
        "go" => {
            let target = h.target.clone().unwrap_or_default();
            let mut params: Vec<String> = h.attrs.iter().filter(|(k, _)| k != "with").map(|(k, v)| format!("{k}: {}", g.value_expr(v, row))).collect();
            if params.is_empty() {
                if let (Some(r), Some(route)) = (row, g.d.screens.get(&target).and_then(|s| s.route())) {
                    for seg in route.split('/').filter_map(|s| s.strip_prefix(':')) {
                        params.push(format!("{seg}: {r}.{seg}"));
                    }
                }
            }
            let p = if params.is_empty() { String::new() } else { format!(", params: {{ {} }}", params.join(", ")) };
            format!("nav({{ go: {}{p}{with} }})", js(&target))
        }
        "back" => format!("nav({{ back: true{with} }})"),
        "open" => {
            let t = h.target.clone().unwrap_or_default();
            let (kind, id) = t.split_once(' ').unwrap_or(("sheet", t.as_str()));
            format!("nav({{ open: {}, overlay: {}{with} }})", js(id), js(kind))
        }
        "close" => format!("nav({{ close: true{with} }})"),
        "state" => format!("setState({})", js(h.target.as_deref().unwrap_or("default"))),
        "toggle" => {
            let t = js(h.target.as_deref().unwrap_or("default"));
            format!("setState((s) => (s === {t} ? 'default' : {t}))")
        }
        "focus" => {
            let r = h.target.clone().unwrap_or_default();
            let path = g.s.resolve(&r).map(|i| g.path(i)).unwrap_or(r);
            if g.native {
                format!("focus({})", js(&path))
            } else {
                format!("document.querySelector<HTMLElement>(`[data-dh=\"{path}\"]`)?.focus()")
            }
        }
        "set" => {
            let kv: Vec<String> = h.attrs.iter().filter(|(k, _)| k != "with").map(|(k, v)| format!("{k}: {}", g.value_expr(v, row))).collect();
            format!("actions?.set?.({{ {} }})", kv.join(", "))
        }
        "haptic" => {
            if g.native {
                "haptic()".into()
            } else {
                "navigator.vibrate?.(10)".into()
            }
        }
        v => format!("/* {v} */ undefined"),
    }
}

/// Body for one event on a node, folding `done`/`error` into an awaited action.
fn event_body(g: &mut G, i: usize, h: &Handler, row: Option<&str>) -> String {
    let n = &g.s.nodes[i];
    let done = n.handlers.iter().find(|x| x.event == "done");
    let err = n.handlers.iter().find(|x| x.event == "error");
    let main = nav_call(g, h, row);
    if (done.is_some() || err.is_some()) && matches!(h.event.as_str(), "click" | "submit") {
        let action = camel(&n.id);
        g.actions.insert(action.clone());
        let arg = row.map(|r| r.to_string()).unwrap_or_default();
        let ok = done.map(|d| format!(" {};", nav_call(g, d, row))).unwrap_or_default();
        let bad = err.map(|e| format!(" {};", nav_call(g, e, row))).unwrap_or_default();
        return format!("async () => {{ {main}; try {{ await actions?.{action}?.({arg});{ok} }} catch {{{bad} }} }}");
    }
    format!("() => {main}")
}

fn handler_props(g: &mut G, i: usize, row: Option<&str>) -> Vec<String> {
    let hs = g.s.nodes[i].handlers.clone();
    let mut props = Vec::new();
    let mut gestures = Vec::new();
    for h in &hs {
        let ev = h.event.as_str();
        if matches!(ev, "done" | "error") {
            continue;
        }
        let f = event_body(g, i, h, row);
        let name = match (ev, g.native) {
            ("click", false) | ("submit", false) => "onClick",
            ("click", true) | ("submit", true) => "onPress",
            ("hover", false) => "onMouseEnter",
            ("focus", _) => "onFocus",
            ("long-press", true) => "onLongPress",
            ("scroll-end", false) => {
                props.push(format!("onScroll={{(e) => {{ const t = e.currentTarget; if (t.scrollTop + t.clientHeight >= t.scrollHeight - 1) ({f})(); }}}}"));
                continue;
            }
            ("swipe-left", _) | ("swipe-right", _) | ("long-press", false) => {
                gestures.push(format!("{}: {f}", camel(&format!("on-{ev}"))));
                continue;
            }
            _ => continue,
        };
        props.push(format!("{name}={{{f}}}"));
    }
    if !gestures.is_empty() {
        g.uses_gestures = true;
        props.push(format!("{{...gestures({{ {} }})}}", gestures.join(", ")));
    }
    props
}

// ---------------------------------------------------------------- React (web)

fn comp_name(d: &Design, kind: &str) -> String {
    d.contracts
        .get(kind)
        .and_then(|c| c.get("impl"))
        .and_then(|v| v.as_str())
        .and_then(|p| p.rsplit('/').next())
        .map(|f| f.split('.').next().unwrap_or(f).to_string())
        .unwrap_or_else(|| pascal(kind))
}

/// Component props from args: contract prop values, boolean states, parts, label (children).
fn component_props(g: &G, i: usize, row: Option<&str>) -> (Vec<String>, Option<String>) {
    let n = &g.s.nodes[i];
    let props = g.d.contract_props(&n.kind);
    let parts = g.d.contract_list(&n.kind, "anatomy");
    let cstates = g.d.contract_list(&n.kind, "states");
    let mut out: Vec<String> = Vec::new();
    let mut label = None;
    let mut bools: BTreeSet<String> = BTreeSet::new();
    for t in &n.args {
        match t {
            Tok::Word(w) if !w.contains('.') => {
                if let Some((p, _)) = props.iter().find(|(_, vs)| vs.contains(w)) {
                    out.push(format!("{}={}", camel(p), js(w)));
                } else if cstates.contains(w) || BOOL_STATES.contains(&w.as_str()) {
                    bools.insert(w.clone());
                }
            }
            Tok::Str(_) | Tok::Bind(_) if label.is_none() => label = g.text_expr(t, row),
            Tok::Kv(k, v) if k != "slot" => {
                if props.iter().any(|(p, _)| p == k)
                    || parts.contains(k)
                    || matches!(k.as_str(), "icon" | "placeholder" | "label" | "value" | "href" | "badge" | "title" | "alt")
                {
                    out.push(format!("{}={}", camel(k), g.prop_expr(v, row)));
                }
            }
            _ => {}
        }
    }
    // state overrides that toggle boolean states or swap prop values
    let mut cond_bools: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for ov in &g.s.overrides {
        if g.s.resolve(&ov.target) != Some(i) || ov.conds.iter().any(|c| breakpoint(c).is_some()) {
            continue;
        }
        if ov.conds.iter().any(|c| PLATFORMS.contains(&c.as_str()) && c != if g.native { "ios" } else { "web" }) {
            continue;
        }
        let st: Vec<String> = ov.conds.iter().filter(|c| !PLATFORMS.contains(&c.as_str())).cloned().collect();
        if st.is_empty() {
            continue;
        }
        let test = st.iter().map(|s| format!("state === {}", js(s))).collect::<Vec<_>>().join(" && ");
        for t in &ov.args {
            if let Tok::Word(w) = t {
                if cstates.contains(w) || BOOL_STATES.contains(&w.as_str()) {
                    cond_bools.entry(w.clone()).or_default().push(test.clone());
                } else if let Some((p, _)) = props.iter().find(|(_, vs)| vs.contains(w)) {
                    let pn = camel(p);
                    let base = out.iter().position(|x| x.starts_with(&format!("{pn}=")));
                    let prev = base.map(|b| out.remove(b).split_once('=').map(|x| x.1.to_string()).unwrap_or_default()).unwrap_or("undefined".into());
                    out.push(format!("{pn}={{{test} ? {} : {prev}}}", js(w)));
                }
            }
        }
    }
    for b in bools {
        cond_bools.remove(&b);
        out.push(camel(&b));
    }
    for (b, tests) in cond_bools {
        out.push(format!("{}={{{}}}", camel(&b), tests.join(" || ")));
    }
    (out, label)
}

fn react_node(g: &mut G, i: usize, depth: usize, row: Option<&str>) {
    let n = g.s.nodes[i].clone();
    // platform-only nodes for other platforms are not part of web code
    if n.conds.iter().any(|c| PLATFORMS.contains(&c.as_str()) && c != "web") {
        return;
    }
    let state_conds: Vec<&String> = n.conds.iter().filter(|c| breakpoint(c).is_none() && !PLATFORMS.contains(&c.as_str())).collect();
    let mut d = depth;
    if !state_conds.is_empty() {
        let test = state_conds.iter().map(|s| format!("state === {}", js(s))).collect::<Vec<_>>().join(" && ");
        g.line(d, &format!("{{{test} && ("));
        d += 1;
    }
    let dh = format!("data-dh=\"{}\"", g.path(i));
    let cls = class_expr(g, i);
    let mut hp = handler_props(g, i, row);
    let key = "";
    let hps = if hp.is_empty() { String::new() } else { format!(" {}", hp.join(" ")) };
    let text = n.args.iter().find(|t| matches!(t, Tok::Str(_) | Tok::Bind(_))).and_then(|t| g.text_expr(t, row)).unwrap_or_default();

    if !is_primitive(&n.kind) {
        let name = comp_name(g.d, &n.kind);
        g.components.insert(n.kind.clone());
        if let Some(ic) = n.attr_word("icon") {
            g.icons.insert(ic.to_string());
        }
        let (props, label) = component_props(g, i, row);
        let ps = if props.is_empty() { String::new() } else { format!(" {}", props.join(" ")) };
        let extra = tw_for(g.d, &n.kind, &n.args);
        let cls = if extra.is_empty() { String::new() } else { cls };
        match label {
            Some(l) => g.line(d, &format!("<{name}{key} {dh}{cls}{ps}{hps}>{l}</{name}>")),
            None => g.line(d, &format!("<{name}{key} {dh}{cls}{ps}{hps} />")),
        }
    } else {
        match n.kind.as_str() {
            "text" => {
                let tag = match n.attr_word("as") {
                    Some(h @ ("h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "strong" | "code")) => h,
                    Some("caption") => "small",
                    Some("label") => "span",
                    _ => "p",
                };
                g.line(d, &format!("<{tag}{key} {dh}{cls}{hps}>{text}</{tag}>"));
            }
            "icon" => {
                let name = n.words().find(|w| !w.contains('.')).or_else(|| n.attr_word("name")).unwrap_or("").to_string();
                g.icons.insert(name.clone());
                g.line(d, &format!("<Icon{key} {dh}{cls} name={}{hps} />", js(&name)));
            }
            "media" => {
                let alt = n.attr("alt").map(|t| g.prop_expr(t, row)).unwrap_or("\"\"".into());
                let src = match n.attr("src").map(|t| (t, local_asset(t))) {
                    Some((_, Some(a))) => format!("{{{}}}", g.asset_ident(&a)),
                    Some((t, None)) => g.prop_expr(t, row),
                    None => "{undefined}".into(),
                };
                let fit = n.attr_word("fit").unwrap_or("cover");
                g.line(d, &format!("<img{key} {dh}{cls} src={src} alt={alt} style={{{{ objectFit: '{fit}' }}}}{hps} />"));
            }
            "divider" => g.line(d, &format!("<hr{key} {dh}{cls} />")),
            "spacer" => g.line(d, &format!("<div{key} {dh}{cls} />")),
            "link" => {
                let href = n.attr("href").map(|t| g.prop_expr(t, row)).unwrap_or("\"#\"".into());
                g.line(d, &format!("<a{key} {dh}{cls} href={href}{hps}>{text}</a>"));
            }
            "list" => {
                let max = n.attr_word("max").map(|m| format!(".slice(0, {m})")).unwrap_or_default();
                g.line(d, &format!("<ul{key} {dh}{cls} role=\"list\"{hps}>"));
                let Some(each) = n.attr_word("each").map(String::from) else {
                    for &c in &n.children {
                        g.line(d + 1, "<li className=\"contents\">");
                        react_node(g, c, d + 2, row);
                        g.line(d + 1, "</li>");
                    }
                    g.line(d, "</ul>");
                    if !state_conds.is_empty() {
                        g.line(depth, ")}");
                    }
                    return;
                };
                g.line(d + 1, &format!("{{data.{each}{max}.map((row, i) => ("));
                g.line(d + 2, "<li key={i} className=\"contents\">");
                let prev = g.row_field.replace(each);
                for &c in &n.children {
                    react_node(g, c, d + 3, Some("row"));
                }
                g.row_field = prev;
                g.line(d + 2, "</li>");
                g.line(d + 1, "))}");
                g.line(d, "</ul>");
            }
            "nav-bar" => {
                let title = n.attr("title").and_then(|t| g.text_expr(t, row)).unwrap_or(text);
                g.line(d, &format!("<header{key} {dh}{cls}>"));
                if n.has_word("back") {
                    let back = hp.drain(..).next().unwrap_or("onClick={() => nav({ back: true })}".into());
                    g.icons.insert("arrow-left".into());
                    g.line(d + 1, &format!("<button type=\"button\" data-dh=\"{}/back\" aria-label=\"Back\" {back}>", g.path(i)));
                    g.line(d + 2, "<Icon name=\"arrow-left\" />");
                    g.line(d + 1, "</button>");
                }
                g.line(d + 1, &format!("<h1 className=\"flex-1\">{title}</h1>"));
                for &c in &n.children {
                    react_node(g, c, d + 1, row);
                }
                g.line(d, "</header>");
            }
            "tab-bar" => {
                g.line(d, &format!("<nav{key} {dh}{cls}{hps}>"));
                for &c in &n.children {
                    react_node(g, c, d + 1, row);
                }
                g.line(d, "</nav>");
            }
            "tab" => {
                let sel = n.has_word("selected");
                let icon = n.attr_word("icon").map(String::from);
                g.line(d, &format!("<button type=\"button\"{key} {dh}{cls}{}{hps}>", if sel { " aria-current=\"page\"" } else { "" }));
                if let Some(ic) = icon {
                    g.icons.insert(ic.clone());
                    g.line(d + 1, &format!("<Icon name={} />", js(&ic)));
                }
                g.line(d + 1, &format!("<span>{text}</span>"));
                g.line(d, "</button>");
            }
            "slot" => g.line(d, "{children}"),
            _ => {
                let tag = match n.kind.as_str() {
                    "shell" => "main",
                    _ => "div",
                };
                if n.has_word("marquee") {
                    // the track holds the items twice so the loop has no seam; the copy is hidden from assistive tech
                    g.line(d, &format!("<{tag}{key} {dh}{cls}{hps}>"));
                    g.line(d + 1, "<div className=\"dh-track\">");
                    for &c in &n.children {
                        react_node(g, c, d + 2, row);
                    }
                    g.line(d + 2, "<div className=\"dh-dup\" aria-hidden=\"true\">");
                    for &c in &n.children {
                        react_node(g, c, d + 3, row);
                    }
                    g.line(d + 2, "</div>");
                    g.line(d + 1, "</div>");
                    g.line(d, &format!("</{tag}>"));
                } else if n.children.is_empty() {
                    g.line(d, &format!("<{tag}{key} {dh}{cls}{hps} />"));
                } else {
                    g.line(d, &format!("<{tag}{key} {dh}{cls}{hps}>"));
                    for &c in &n.children {
                        react_node(g, c, d + 1, row);
                    }
                    g.line(d, &format!("</{tag}>"));
                }
            }
        }
    }
    if !state_conds.is_empty() {
        g.line(depth, ")}");
    }
}

fn header(s: &Screen, src_rev: &str) -> String {
    format!(
        "// Built from design/screens/{}.screen rev {src_rev} by `designhub gen`.\n// Change the screen first, then regenerate or edit to match. Keep every data-dh / testID: `designhub drift` checks them.\n",
        s.id
    )
}

fn data_type(g: &G) -> (String, bool) {
    let v = &g.data;
    if v.is_null() || v.as_object().is_some_and(|o| o.is_empty()) {
        return (String::new(), false);
    }
    (format!("export type {}Data = {};\n\n", pascal(&g.s.id), ts_type(v, 0)), true)
}

fn keys_effect(g: &mut G, depth: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let hs: Vec<Handler> = g.s.handlers.iter().filter(|h| h.event == "key").cloned().collect();
    if hs.is_empty() {
        return lines;
    }
    let pad = "  ".repeat(depth);
    lines.push(format!("{pad}useEffect(() => {{"));
    lines.push(format!("{pad}  const onKey = (e: KeyboardEvent) => {{"));
    lines
        .push(format!("{pad}    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]') && e.key !== 'Escape') return;"));
    for h in &hs {
        let k = key_name(h.event_arg.as_deref().unwrap_or(""));
        lines.push(format!("{pad}    if (e.key === {}) {};", js(&k), nav_call(g, h, None)));
    }
    lines.push(format!("{pad}  }};"));
    lines.push(format!("{pad}  window.addEventListener('keydown', onKey);"));
    lines.push(format!("{pad}  return () => window.removeEventListener('keydown', onKey);"));
    lines.push(format!("{pad}}}, [onNavigate]);"));
    lines
}

fn enter_effect(g: &mut G, depth: usize) -> Vec<String> {
    let hs: Vec<Handler> = g.s.handlers.iter().filter(|h| h.event == "enter").cloned().collect();
    if hs.is_empty() {
        return vec![];
    }
    let pad = "  ".repeat(depth);
    let calls: Vec<String> = hs.iter().map(|h| nav_call(g, h, None)).collect();
    vec![format!("{pad}useEffect(() => {{ {}; }}, []); // on enter", calls.join("; "))]
}

fn react(d: &Design, s: &Screen, src_rev: &str) -> Vec<GenFile> {
    let path = default_path(s, "react");
    let data = d.data(s, "default");
    let mut g = G::new(d, s, false, data);
    let comp = pascal(&s.id);
    for &r in &s.roots {
        react_node(&mut g, r, 3, None);
    }
    let body = std::mem::take(&mut g.out);
    let keys = keys_effect(&mut g, 1);
    let enter = enter_effect(&mut g, 1);
    let states = s.all_states();
    let (dtype, has_data) = data_type(&g);
    let mut o = header(s, src_rev);
    let mut react_imports = vec!["useState"];
    if !keys.is_empty() || !enter.is_empty() {
        react_imports.push("useEffect");
    }
    let _ = writeln!(o, "import {{ {} }} from 'react';", react_imports.join(", "));
    for c in &g.components {
        if let Some(p) = d.contracts.get(c).and_then(|x| x.get("impl")).and_then(|v| v.as_str()) {
            let _ = writeln!(o, "import {{ {} }} from {};", comp_name(d, c), js(&rel_import(&path, p)));
        }
    }
    for (a, ident) in &g.assets {
        let _ = writeln!(o, "import {ident} from {};", js(&rel_import(&path, a)));
    }
    let helper = format!("{}/dh", path.rsplit_once('/').map(|x| x.0).unwrap_or("."));
    let mut hi = vec!["type Nav"];
    if !g.icons.is_empty() {
        hi.push("Icon");
    }
    if g.uses_gestures {
        hi.push("gestures");
    }
    let _ = writeln!(o, "import {{ {} }} from {};\n", hi.join(", "), js(&rel_import(&path, &format!("{helper}.tsx"))));
    o.push_str(&dtype);
    let _ = writeln!(o, "export type {comp}State = {};\n", states.iter().map(|x| js(x)).collect::<Vec<_>>().join(" | "));
    let mut props = Vec::new();
    if has_data {
        props.push(format!("  data: {comp}Data;"));
    }
    props.push(format!("  state?: {comp}State;"));
    props.push("  onNavigate?: (to: Nav) => void;".into());
    if !g.actions.is_empty() || o.contains("actions?.") || body.contains("actions?.") {
        let mut acts: Vec<String> = g.actions.iter().map(|a| format!("{a}?: (row?: unknown) => Promise<unknown>")).collect();
        if body.contains("actions?.set") {
            acts.push("set?: (values: Record<string, unknown>) => void".into());
        }
        props.push(format!("  actions?: {{ {} }};", acts.join("; ")));
    }
    let _ = writeln!(o, "type Props = {{\n{}\n}};\n", props.join("\n"));
    let mut destr = vec![];
    if has_data {
        destr.push("data");
    }
    destr.push("state: initial = 'default'");
    destr.push("onNavigate");
    if props.iter().any(|p| p.contains("actions?:")) {
        destr.push("actions");
    }
    let _ = writeln!(o, "export function {comp}({{ {} }}: Props) {{", destr.join(", "));
    let _ = writeln!(o, "  const [state, setState] = useState<{comp}State>(initial);");
    o.push_str("  const nav = (to: Nav) => onNavigate?.(to);\n");
    for l in keys.iter().chain(enter.iter()) {
        o.push_str(l);
        o.push('\n');
    }
    if !body.contains("setState") {
        o.push_str("  void setState;\n");
    }
    let overlay = s.overlay();
    let _ = writeln!(
        o,
        "  return (\n    <div data-dh-screen={} data-dh-state={{state}}{}>",
        js(&s.id),
        overlay.map(|k| format!(" role=\"dialog\" aria-modal=\"true\" data-overlay={}", js(&k))).unwrap_or_default()
    );
    o.push_str(&body);
    o.push_str("    </div>\n  );\n}\n");
    vec![GenFile { path, code: o }]
}

/// Shared helper module for generated web screens: Nav type, Icon, gestures.
pub fn react_helper(d: &Design, dir: &str, icons: &BTreeSet<String>) -> GenFile {
    let mut o = String::from("// Shared by screens built with `designhub gen`. Regenerated with them; do not edit.\n");
    o.push_str("import type { PointerEvent } from 'react';\nimport './dh.css';\n\n");
    o.push_str("export type Nav = {\n  go?: string;\n  params?: Record<string, unknown>;\n  back?: true;\n  open?: string;\n  overlay?: string;\n  close?: true;\n  /** transition token, e.g. motion.transition.push */\n  with?: string;\n};\n\n");
    o.push_str("const ICONS: Record<string, string> = {\n");
    for name in icons {
        if let Some(svg) = d.icon_file(name) {
            let inner = svg.split_once('>').map(|x| x.1).unwrap_or("").rsplit_once("</svg>").map(|x| x.0).unwrap_or("");
            let inner = match (inner.find("<metadata>"), inner.find("</metadata>")) {
                (Some(a), Some(b)) => format!("{}{}", &inner[..a], &inner[b + 11..]),
                _ => inner.to_string(),
            };
            let _ = writeln!(o, "  {}: {},", js(name), js(inner.trim()));
        }
    }
    o.push_str("};\n\n");
    o.push_str("export function Icon({ name, className, ...rest }: { name: string; className?: string; 'data-dh'?: string }) {\n");
    o.push_str("  return (\n    <svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" aria-hidden=\"true\" className={className} {...rest} dangerouslySetInnerHTML={{ __html: ICONS[name] ?? '' }} />\n  );\n}\n\n");
    o.push_str("type Gestures = { onSwipeLeft?: () => void; onSwipeRight?: () => void; onLongPress?: () => void };\n\n");
    o.push_str("/** Pointer handlers for swipe and long-press. Every gesture also has a visible control on the screen. */\n");
    o.push_str("export function gestures(g: Gestures) {\n  let x = 0;\n  let timer: ReturnType<typeof setTimeout> | undefined;\n  return {\n");
    o.push_str("    onPointerDown(e: PointerEvent) {\n      x = e.clientX;\n      if (g.onLongPress) timer = setTimeout(g.onLongPress, 500);\n    },\n");
    o.push_str("    onPointerUp(e: PointerEvent) {\n      clearTimeout(timer);\n      const dx = e.clientX - x;\n      if (dx < -48) g.onSwipeLeft?.();\n      else if (dx > 48) g.onSwipeRight?.();\n    },\n");
    o.push_str("    onPointerCancel() {\n      clearTimeout(timer);\n    },\n  };\n}\n");
    GenFile { path: format!("{dir}/dh.tsx"), code: o }
}

/// Keyframes for `enter=` and `marquee`, shared by generated web screens.
pub fn react_css(dir: &str) -> GenFile {
    let code = "/* Shared by screens built with `designhub gen`. Regenerated with them; do not edit. */\n\
@keyframes dh-rise{from{opacity:0;transform:translateY(16px)}}\n\
@keyframes dh-fade{from{opacity:0}}\n\
@keyframes dh-scale{from{transform:scale(.94);opacity:0}}\n\
@keyframes dh-slide-up{from{transform:translateY(100%)}}\n\
.dh-marquee{display:flex;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)}\n\
.dh-track{display:flex;flex:none;gap:inherit;width:max-content;animation:dh-marquee 40s linear infinite}\n\
.dh-dup{display:contents}\n\
@keyframes dh-marquee{to{transform:translateX(-50%)}}\n\
@media (prefers-reduced-motion:reduce){.dh-track{animation:none}[class*=\"animate-[dh-\"]{animation-name:dh-fade}}\n";
    GenFile { path: format!("{dir}/dh.css"), code: code.into() }
}

/// `src=assets/x.svg` (a file under design/) -> "design/assets/x.svg"; URLs and bound values -> None.
fn local_asset(t: &Tok) -> Option<String> {
    let s = match t {
        Tok::Word(w) => w.as_str(),
        Tok::Str(s) => s.as_str(),
        _ => return None,
    };
    (!s.starts_with("https://") && !s.starts_with('{') && s.contains('.')).then(|| format!("design/{s}"))
}

// ---------------------------------------------------------------- Expo (native)

/// OKLCH (L 0..1, C, H degrees) -> #rrggbb
pub fn oklch_hex(l: f64, c: f64, h: f64, alpha: Option<f64>) -> String {
    let hr = h.to_radians();
    let (a, b) = (c * hr.cos(), c * hr.sin());
    let l_ = l + 0.3963377774 * a + 0.2158037573 * b;
    let m_ = l - 0.1055613458 * a - 0.0638541728 * b;
    let s_ = l - 0.0894841775 * a - 1.2914855480 * b;
    let (l3, m3, s3) = (l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_);
    let r = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    let g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    let bb = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
    let enc = |x: f64| {
        let x = x.clamp(0.0, 1.0);
        let v = if x <= 0.0031308 { 12.92 * x } else { 1.055 * x.powf(1.0 / 2.4) - 0.055 };
        (v * 255.0).round().clamp(0.0, 255.0) as u8
    };
    let mut s = format!("#{:02x}{:02x}{:02x}", enc(r), enc(g), enc(bb));
    if let Some(al) = alpha.filter(|a| *a < 1.0) {
        let _ = write!(s, "{:02x}", (al * 255.0).round() as u8);
    }
    s
}

fn color_hex(v: &Value) -> Option<String> {
    if let Some(h) = v.get("hex").and_then(|x| x.as_str()) {
        return Some(h.to_string());
    }
    let cs = v.get("colorSpace")?.as_str()?;
    let c = v.get("components")?.as_array()?;
    let n = |i: usize| c.get(i).and_then(|x| x.as_f64()).unwrap_or(0.0);
    let alpha = v.get("alpha").and_then(|x| x.as_f64());
    match cs {
        "oklch" => Some(oklch_hex(n(0), n(1), n(2), alpha)),
        "srgb" => Some(format!("#{:02x}{:02x}{:02x}", (n(0) * 255.0).round() as u8, (n(1) * 255.0).round() as u8, (n(2) * 255.0).round() as u8)),
        _ => None,
    }
}

fn dim_num(v: &Value) -> Option<f64> {
    let n = v.get("value")?.as_f64()?;
    Some(if v.get("unit").and_then(|u| u.as_str()) == Some("rem") { n * 16.0 } else { n })
}

fn fmt_num(n: f64) -> String {
    let s = format!("{n:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

/// Resolved RN value for a token in one theme, as TS source.
fn rn_value(d: &Design, name: &str, theme: Option<&str>) -> Option<String> {
    let v = d.resolve(name, theme)?;
    match d.token_type(name).as_deref()? {
        "color" => color_hex(&v).map(|h| js(&h)),
        "dimension" => dim_num(&v).map(fmt_num),
        "typography" => {
            let mut parts = Vec::new();
            let sub = |x: &Value| -> Value {
                match is_alias(x) {
                    Some(a) => d.resolve(a, theme).unwrap_or(Value::Null),
                    None => x.clone(),
                }
            };
            let size = sub(&v["fontSize"]);
            if let Some(n) = dim_num(&size) {
                parts.push(format!("fontSize: {}", fmt_num(n)));
                let lh = sub(&v["lineHeight"]);
                if let Some(f) = lh.as_f64() {
                    parts.push(format!("lineHeight: {}", fmt_num((f * n).round())));
                } else if let Some(l) = dim_num(&lh) {
                    parts.push(format!("lineHeight: {}", fmt_num(l)));
                }
            }
            let w = sub(&v["fontWeight"]);
            // React Native accepts weights in steps of 100
            let weight = w.as_f64().map(|n| (((n / 100.0).round() * 100.0).clamp(100.0, 900.0) as i64).to_string());
            // a font the app loads per weight (faces on the fontFamily token) replaces family and weight
            let face = weight.as_ref().and_then(|w| {
                d.follow(is_alias(&v["fontFamily"])?, theme)?.ext.as_ref()?.get("faces")?.get(w)?.as_str()
            });
            if let Some(f) = face {
                parts.push(format!("fontFamily: {}", js(f)));
            } else {
                if let Some(w) = weight {
                    parts.push(format!("fontWeight: '{w}'"));
                }
                let fam = sub(&v["fontFamily"]);
                let fam = match &fam {
                    Value::Array(a) => a.first().and_then(|x| x.as_str()).map(String::from),
                    Value::String(s) => Some(s.clone()),
                    _ => None,
                };
                if let Some(f) = fam {
                    parts.push(format!("fontFamily: {}", js(&f)));
                }
            }
            let ls = sub(&v["letterSpacing"]);
            if let Some(n) = dim_num(&ls) {
                parts.push(format!("letterSpacing: {}", fmt_num(n)));
            }
            Some(format!("{{ {} }}", parts.join(", ")))
        }
        "duration" => dim_num(&v).map(fmt_num),
        _ => None,
    }
}

fn rn_style(g: &mut G, kind: &str, args: &[Tok]) -> Vec<String> {
    let mut st: Vec<String> = Vec::new();
    let tok = |g: &mut G, w: &str| -> String {
        g.tokens.insert(w.to_string());
        format!("t[{}]", js(w))
    };
    match kind {
        "row" => st.extend(["flexDirection: 'row'".into(), "alignItems: 'center'".into()]),
        "spacer" => st.push("flex: 1".into()),
        "grid" => st.extend(["flexDirection: 'row'".into(), "flexWrap: 'wrap'".into()]),
        _ => {}
    }
    for t in args {
        match t {
            Tok::Kv(k, v) => {
                let w = v.word().unwrap_or("").to_string();
                let is_tok = w.contains('.');
                match (k.as_str(), w.as_str()) {
                    ("gap", _) if is_tok => st.push(format!("gap: {}", tok(g, &w))),
                    ("pad", _) if is_tok => st.push(format!("padding: {}", tok(g, &w))),
                    ("padx", _) if is_tok => st.push(format!("paddingHorizontal: {}", tok(g, &w))),
                    ("pady", _) if is_tok => st.push(format!("paddingVertical: {}", tok(g, &w))),
                    ("radius", _) if is_tok => st.extend([format!("borderRadius: {}", tok(g, &w)), "overflow: 'hidden'".into()]),
                    ("w", "fill") => st.push("alignSelf: 'stretch'".into()),
                    ("w", "hug") => st.push("alignSelf: 'flex-start'".into()),
                    ("w", _) if is_tok => st.push(format!("width: {}", tok(g, &w))),
                    ("h", "fill") | ("h", "screen") => st.push("flex: 1".into()),
                    ("h", _) if is_tok => st.push(format!("height: {}", tok(g, &w))),
                    ("maxw", _) if is_tok && kind == "text" => st.push(format!("maxWidth: {}", tok(g, &w))),
                    ("maxw", _) if is_tok => st.extend([format!("maxWidth: {}", tok(g, &w)), "width: '100%'".into(), "alignSelf: 'center'".into()]),
                    ("minh", _) if is_tok => st.push(format!("minHeight: {}", tok(g, &w))),
                    ("maxh", _) if is_tok => st.push(format!("maxHeight: {}", tok(g, &w))),
                    ("minw", _) if is_tok => st.push(format!("minWidth: {}", tok(g, &w))),
                    ("inset", _) if is_tok => {
                        let v = tok(g, &w);
                        st.extend(["position: 'absolute'".into(), format!("top: {v}"), format!("right: {v}"), format!("bottom: {v}"), format!("left: {v}")]);
                    }
                    ("top" | "bottom" | "left" | "right", _) if is_tok => st.extend(["position: 'absolute'".into(), format!("{k}: {}", tok(g, &w))]),
                    ("z", z) => st.push(format!("zIndex: {z}")),
                    ("place", p) => st.extend(std::iter::once("position: 'absolute'".to_string()).chain(place_rn(p).into_iter().map(String::from))),
                    ("size", _) if is_tok => {
                        let v = tok(g, &w);
                        st.extend([format!("width: {v}"), format!("height: {v}")]);
                    }
                    ("bg", _) if is_tok => st.push(format!("backgroundColor: {}", tok(g, &w))),
                    ("fg", _) if is_tok => st.push(format!("color: {}", tok(g, &w))),
                    ("border", _) if is_tok => st.extend(["borderWidth: 1".into(), format!("borderColor: {}", tok(g, &w))]),
                    ("type", _) if is_tok => st.push(format!("...{}", tok(g, &w))),
                    ("align", a) => st.push(format!(
                        "alignItems: '{}'",
                        match a {
                            "start" => "flex-start",
                            "end" => "flex-end",
                            x => x,
                        }
                    )),
                    ("justify", j) => st.push(format!(
                        "justifyContent: '{}'",
                        match j {
                            "start" => "flex-start",
                            "end" => "flex-end",
                            "between" => "space-between",
                            "around" => "space-around",
                            x => x,
                        }
                    )),
                    ("ratio", r) => st.push(format!("aspectRatio: {}", r.replace(':', " / "))),
                    _ => {}
                }
            }
            Tok::Word(w) if w.contains('.') => match g.d.token_type(w).as_deref() {
                Some("typography") => st.push(format!("...{}", tok(g, w))),
                Some("color") => st.push(format!("color: {}", tok(g, w))),
                Some("dimension") if kind == "icon" => {
                    let v = tok(g, w);
                    st.extend([format!("width: {v}"), format!("height: {v}")]);
                }
                _ => {}
            },
            Tok::Word(w) => match w.as_str() {
                "wrap" => st.push("flexWrap: 'wrap'".into()),
                "grow" => st.extend(["flex: 1".into(), "minWidth: 0".into()]),
                "hide" => st.push("display: 'none'".into()),
                "clip" | "marquee" => st.push("overflow: 'hidden'".into()),
                "layer" => st.push("position: 'absolute'".into()),
                "center" => st.push("textAlign: 'center'".into()),
                "end" => st.push("textAlign: 'right'".into()),
                _ => {}
            },
            _ => {}
        }
    }
    st
}

/// React Native edges for a layer placed inside a frame (see render::place_css).
fn place_rn(p: &str) -> Vec<&'static str> {
    let x = "transform: [{ translateX: '-50%' }]";
    let y = "transform: [{ translateY: '-50%' }]";
    let xy = "transform: [{ translateX: '-50%' }, { translateY: '-50%' }]";
    match p {
        "top-start" => vec!["top: 0", "left: 0"],
        "top" => vec!["top: 0", "left: '50%'", x],
        "top-end" => vec!["top: 0", "right: 0"],
        "start" => vec!["top: '50%'", "left: 0", y],
        "center" => vec!["top: '50%'", "left: '50%'", xy],
        "end" => vec!["top: '50%'", "right: 0", y],
        "bottom-start" => vec!["bottom: 0", "left: 0"],
        "bottom" => vec!["bottom: 0", "left: '50%'", x],
        "bottom-end" => vec!["bottom: 0", "right: 0"],
        _ => vec!["top: 0", "right: 0", "bottom: 0", "left: 0"],
    }
}

fn native_platform_ok(n: &Node) -> bool {
    let plats: Vec<&String> = n.conds.iter().filter(|c| PLATFORMS.contains(&c.as_str())).collect();
    plats.is_empty() || plats.iter().any(|c| c.as_str() != "web")
}

fn platform_test(n: &Node) -> Option<String> {
    let plats: Vec<&String> = n.conds.iter().filter(|c| PLATFORMS.contains(&c.as_str()) && c.as_str() != "web").collect();
    if plats.is_empty() {
        None
    } else {
        Some(plats.iter().map(|p| format!("Platform.OS === {}", js(p))).collect::<Vec<_>>().join(" || "))
    }
}

fn style_attr(g: &mut G, i: usize) -> String {
    let n = g.s.nodes[i].clone();
    let mut st = rn_style(g, &n.kind, &n.args);
    let mut cond: Vec<String> = Vec::new();
    for ov in g.s.overrides.clone() {
        if g.s.resolve(&ov.target) != Some(i) || ov.conds.iter().any(|c| breakpoint(c).is_some() || c == "web") {
            continue;
        }
        let extra = rn_style(g, &n.kind, &ov.args);
        if extra.is_empty() {
            continue;
        }
        let tests: Vec<String> = ov
            .conds
            .iter()
            .map(|c| if PLATFORMS.contains(&c.as_str()) { format!("Platform.OS === {}", js(c)) } else { format!("state === {}", js(c)) })
            .collect();
        if tests.is_empty() {
            st.extend(extra);
        } else {
            cond.push(format!("{} ? {{ {} }} : null", tests.join(" && "), extra.join(", ")));
        }
    }
    if st.is_empty() && cond.is_empty() {
        return String::new();
    }
    if cond.is_empty() {
        return format!(" style={{{{ {} }}}}", st.join(", "));
    }
    format!(" style={{[{{ {} }}, {}]}}", st.join(", "), cond.join(", "))
}

fn expo_node(g: &mut G, i: usize, depth: usize, row: Option<&str>) {
    let n = g.s.nodes[i].clone();
    if !native_platform_ok(&n) {
        return;
    }
    let mut tests: Vec<String> =
        n.conds.iter().filter(|c| breakpoint(c).is_none() && !PLATFORMS.contains(&c.as_str())).map(|s| format!("state === {}", js(s))).collect();
    if let Some(p) = platform_test(&n) {
        tests.push(format!("({p})"));
    }
    // breakpoint-only nodes are wide-layout content; phones do not show them
    if n.conds.iter().any(|c| breakpoint(c).is_some()) {
        return;
    }
    let mut d = depth;
    if !tests.is_empty() {
        g.line(d, &format!("{{{} && (", tests.join(" && ")));
        d += 1;
    }
    let tid = format!("testID=\"{}\"", g.path(i));
    let key = "";
    let style = style_attr(g, i);
    let hp = handler_props(g, i, row);
    let hps = if hp.is_empty() { String::new() } else { format!(" {}", hp.join(" ")) };
    let text = n.args.iter().find(|t| matches!(t, Tok::Str(_) | Tok::Bind(_))).and_then(|t| g.text_expr(t, row)).unwrap_or_default();
    let pressable = !hp.is_empty();
    if !is_primitive(&n.kind) {
        g.components.insert(n.kind.clone());
        if let Some(ic) = n.attr_word("icon") {
            g.icons.insert(ic.to_string());
        }
        let (props, label) = component_props(g, i, row);
        let mut ps = props;
        if let Some(l) = label {
            let l = l.strip_prefix('{').and_then(|x| x.strip_suffix('}')).map(String::from).unwrap_or_else(|| js(&l));
            ps.insert(0, format!("label={{{l}}}"));
        }
        let ps = if ps.is_empty() { String::new() } else { format!(" {}", ps.join(" ")) };
        g.line(d, &format!("<{}{key} {tid}{style}{ps}{hps} />", pascal(&n.kind)));
    } else {
        match n.kind.as_str() {
            "text" => {
                let role = if n.attr_word("as").is_some_and(|a| a.starts_with('h')) { " accessibilityRole=\"header\"" } else { "" };
                g.line(d, &format!("<Text{key} {tid}{role}{style}{hps}>{text}</Text>"));
            }
            "icon" => {
                let name = n.words().find(|w| !w.contains('.')).or_else(|| n.attr_word("name")).unwrap_or("").to_string();
                g.icons.insert(name.clone());
                g.line(d, &format!("<Icon{key} {tid} name={}{style} />", js(&name)));
            }
            "media" => {
                let alt = n.attr("alt").map(|t| g.prop_expr(t, row)).unwrap_or("\"\"".into());
                match n.attr("src").map(|t| (t, local_asset(t))) {
                    Some((_, Some(a))) if a.ends_with(".svg") => {
                        let id = g.asset_ident(&a);
                        g.line(d, &format!("<SvgXml{key} {tid}{style} xml={{{id}}} width=\"100%\" height=\"100%\" accessibilityLabel={alt} />"));
                    }
                    Some((_, Some(a))) => {
                        let id = g.asset_ident(&a);
                        g.line(d, &format!("<Image{key} {tid}{style} source={{{id}}} resizeMode=\"cover\" accessibilityLabel={alt} />"));
                    }
                    other => {
                        let src = other.map(|(t, _)| g.value_expr(t, row)).unwrap_or("undefined".into());
                        g.line(d, &format!("<Image{key} {tid}{style} source={{{{ uri: {src} }}}} accessibilityLabel={alt} />"));
                    }
                }
            }
            "divider" => g.line(d, &format!("<View{key} {tid} style={{{{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }}}} />")),
            "spacer" => g.line(d, &format!("<View{key} {tid}{style} />")),
            "link" => g.line(d, &format!("<Text{key} {tid} accessibilityRole=\"link\"{style}{hps}>{text}</Text>")),
            "list" => {
                let max = n.attr_word("max").map(|m| format!(".slice(0, {m})")).unwrap_or_default();
                g.line(d, &format!("<View{key} {tid} accessibilityRole=\"list\"{style}>"));
                let Some(each) = n.attr_word("each").map(String::from) else {
                    for &c in &n.children {
                        expo_node(g, c, d + 1, row);
                    }
                    g.line(d, "</View>");
                    if !tests.is_empty() {
                        g.line(depth, ")}");
                    }
                    return;
                };
                g.line(d + 1, &format!("{{data.{each}{max}.map((row, i) => ("));
                g.line(d + 2, "<View key={i}>");
                let prev = g.row_field.replace(each);
                for &c in &n.children {
                    expo_node(g, c, d + 3, Some("row"));
                }
                g.row_field = prev;
                g.line(d + 2, "</View>");
                g.line(d + 1, "))}");
                g.line(d, "</View>");
            }
            "nav-bar" => {
                let title = n.attr("title").and_then(|t| g.text_expr(t, row)).unwrap_or(text);
                let large = n.attr_word("style") == Some("large") || n.has_word("large");
                g.line(
                    d,
                    &format!("<View{key} {tid} style={{{{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 16, gap: 8 }}}}>"),
                );
                if n.has_word("back") {
                    let back = hp.iter().find(|p| p.starts_with("onPress=")).cloned().unwrap_or("onPress={() => nav({ back: true })}".into());
                    g.icons.insert("arrow-left".into());
                    g.line(
                        d + 1,
                        &format!("<Pressable testID=\"{}/back\" accessibilityRole=\"button\" accessibilityLabel=\"Back\" hitSlop={{12}} {back}>", g.path(i)),
                    );
                    g.line(d + 2, "<Icon name=\"arrow-left\" />");
                    g.line(d + 1, "</Pressable>");
                }
                if large {
                    g.line(d + 1, "<View style={{ flex: 1 }} />");
                } else {
                    g.line(d + 1, &format!("<Text accessibilityRole=\"header\" style={{{{ flex: 1, ...t.title }}}}>{title}</Text>"));
                }
                for &c in &n.children {
                    expo_node(g, c, d + 1, row);
                }
                g.line(d, "</View>");
                if large {
                    g.line(d, &format!("<Text accessibilityRole=\"header\" style={{{{ paddingHorizontal: 16, ...t.largeTitle }}}}>{title}</Text>"));
                }
            }
            "tab-bar" => {
                g.line(d, &format!("<View{key} {tid} accessibilityRole=\"tablist\" style={{{{ flexDirection: 'row', justifyContent: 'space-around', minHeight: 49, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }}}}>"));
                for &c in &n.children {
                    expo_node(g, c, d + 1, row);
                }
                g.line(d, "</View>");
            }
            "tab" => {
                let sel = n.has_word("selected");
                let icon = n.attr_word("icon").map(String::from);
                g.line(d, &format!("<Pressable{key} {tid} accessibilityRole=\"tab\" accessibilityState={{{{ selected: {sel} }}}} style={{{{ alignItems: 'center', minHeight: 44, justifyContent: 'center' }}}}{hps}>"));
                if let Some(ic) = icon {
                    g.icons.insert(ic.clone());
                    g.line(d + 1, &format!("<Icon name={} color={{{}}} />", js(&ic), if sel { "t.accent" } else { "t.muted" }));
                }
                g.line(d + 1, &format!("<Text style={{{{ color: {} }}}}>{text}</Text>", if sel { "t.accent" } else { "t.muted" }));
                g.line(d, "</Pressable>");
            }
            "scroll" => {
                g.line(d, &format!("<ScrollView{key} {tid}{}{hps}>", style.replace(" style=", " contentContainerStyle=")));
                for &c in &n.children {
                    expo_node(g, c, d + 1, row);
                }
                g.line(d, "</ScrollView>");
            }
            "slot" => g.line(d, "{children}"),
            "safe-area" | "shell" => {
                g.line(d, &format!("<SafeAreaView{key} {tid} style={{{{ flex: 1, backgroundColor: t.surface }}}}>"));
                g.line(d + 1, &format!("<View{}>", if style.is_empty() { " style={{ flex: 1 }}".to_string() } else { style.clone() }));
                for &c in &n.children {
                    expo_node(g, c, d + 2, row);
                }
                g.line(d + 1, "</View>");
                g.line(d, "</SafeAreaView>");
            }
            _ => {
                let tag = if pressable { "Pressable" } else { "View" };
                let role = if pressable { " accessibilityRole=\"button\"" } else { "" };
                if n.children.is_empty() {
                    g.line(d, &format!("<{tag}{key} {tid}{role}{style}{hps} />"));
                } else {
                    g.line(d, &format!("<{tag}{key} {tid}{role}{style}{hps}>"));
                    for &c in &n.children {
                        expo_node(g, c, d + 1, row);
                    }
                    g.line(d, &format!("</{tag}>"));
                }
            }
        }
    }
    if !tests.is_empty() {
        g.line(depth, ")}");
    }
}

/// Contract-tier native component: a Pressable or View with the contract's parts as Text, styled with tokens.
fn expo_component(g: &mut G, name: &str) -> String {
    let c = g.d.contracts.get(name).cloned().unwrap_or(Value::Null);
    let role = c.pointer("/a11y/role").and_then(|v| v.as_str()).unwrap_or("");
    let min = c.pointer("/a11y/minTarget").and_then(|v| v.as_u64());
    let parts: Vec<String> = g.d.contract_list(name, "anatomy").into_iter().filter(|p| p != "root" && p != "icon").collect();
    let props = g.d.contract_props(name);
    let mut root: Vec<String> = Vec::new();
    let mut part_styles: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut variant_styles: Vec<(String, String, String, String)> = Vec::new(); // prop, value, part, decl
    if let Some(map) = c.get("tokens").and_then(|t| t.as_object()) {
        for (k, v) in map {
            if k.contains('@') {
                continue; // interaction states are platform feedback on native
            }
            let Some(r) = v.as_str().and_then(|s| s.strip_prefix('{')).and_then(|s| s.strip_suffix('}')) else { continue };
            let segs: Vec<&str> = k.split('.').collect();
            let (variant, part, prop) = match segs.as_slice() {
                [p, pr] => (None, *p, *pr),
                [v, p, pr] => (Some(*v), *p, *pr),
                _ => continue,
            };
            g.tokens.insert(r.to_string());
            let tv = format!("t[{}]", js(r));
            let decl = match prop {
                "bg" => format!("backgroundColor: {tv}"),
                "fg" | "color" => format!("color: {tv}"),
                "border" => format!("borderColor: {tv}, borderWidth: StyleSheet.hairlineWidth"),
                "radius" => format!("borderRadius: {tv}"),
                "padding" => format!("padding: {tv}"),
                "padding-x" => format!("paddingHorizontal: {tv}"),
                "padding-y" => format!("paddingVertical: {tv}"),
                "gap" => format!("gap: {tv}"),
                "height" => format!("minHeight: {tv}"),
                "type" => format!("...{tv}"),
                _ => continue,
            };
            match variant {
                Some(v) => {
                    if let Some((p, _)) = props.iter().find(|(_, vs)| vs.iter().any(|x| x == v)) {
                        variant_styles.push((camel(p), v.to_string(), part.to_string(), decl));
                    }
                }
                None if part == "root" => root.push(decl),
                None => part_styles.entry(part.to_string()).or_default().push(decl),
            }
        }
    }
    if let Some(m) = min {
        let floor = format!("Math.max({m}, Platform.OS === 'android' ? 48 : 44)");
        match root.iter().position(|d| d.starts_with("minHeight: ")) {
            Some(p) => {
                let v = root[p].trim_start_matches("minHeight: ").to_string();
                root[p] = format!("minHeight: Math.max({v}, {floor})");
            }
            None => root.push(format!("minHeight: {floor}")),
        }
    }
    let comp = pascal(name);
    let mut o = String::new();
    let mut ptypes: Vec<String> = vec![
        "testID?: string".into(),
        "label?: string".into(),
        "style?: StyleProp<ViewStyle>".into(),
        "onPress?: () => void".into(),
        "onLongPress?: () => void".into(),
    ];
    for (p, vs) in &props {
        ptypes.push(format!("{}?: {}", camel(p), vs.iter().map(|v| js(v)).collect::<Vec<_>>().join(" | ")));
    }
    for p in &parts {
        if p != "label" {
            ptypes.push(format!("{}?: string", camel(p)));
        }
    }
    ptypes.push("icon?: string".into());
    ptypes.push("placeholder?: string".into());
    ptypes.push("loading?: boolean".into());
    ptypes.push("disabled?: boolean".into());
    ptypes.push("onTouchStart?: (e: GestureResponderEvent) => void".into());
    ptypes.push("onTouchEnd?: (e: GestureResponderEvent) => void".into());
    let _ = writeln!(o, "type {comp}Props = {{ {} }};\n", ptypes.join("; "));
    let names: Vec<String> = props.iter().map(|(p, _)| camel(p)).chain(parts.iter().filter(|p| *p != "label").map(|p| camel(p))).collect();
    let _ = writeln!(
        o,
        "function {comp}({{ testID, label, style, onPress, onLongPress, icon, placeholder, loading, disabled, onTouchStart, onTouchEnd{} }}: {comp}Props) {{",
        names.iter().map(|n| format!(", {n}")).collect::<String>()
    );
    o.push_str("  const t = useTokens();\n");
    let vstyle = |part: &str| -> String {
        let xs: Vec<String> =
            variant_styles.iter().filter(|(_, _, p, _)| p == part).map(|(pn, v, _, decl)| format!("{pn} === {} ? {{ {decl} }} : null", js(v))).collect();
        if xs.is_empty() {
            String::new()
        } else {
            format!(", {}", xs.join(", "))
        }
    };
    let interactive = matches!(role, "button" | "link" | "tab" | "option" | "switch" | "checkbox");
    let tag = if interactive { "Pressable" } else { "View" };
    let a11y = if interactive {
        format!(" accessibilityRole=\"{role}\" accessibilityState={{{{ disabled: !!disabled, busy: !!loading }}}} disabled={{disabled}} onPress={{onPress}} onLongPress={{onLongPress}}")
    } else {
        String::new()
    };
    let _ = writeln!(o, "  return (\n    <{tag} testID={{testID}} onTouchStart={{onTouchStart}} onTouchEnd={{onTouchEnd}}{a11y} style={{[{{ flexDirection: 'row', alignItems: 'center', {} }}{}, style]}}>", root.join(", "), vstyle("root"));
    o.push_str("      {icon ? <Icon name={icon} /> : null}\n");
    let has_label = parts.iter().any(|p| p == "label");
    let secondary = ["meta", "description", "hint", "subtitle", "detail"];
    let trailing = ["amount", "value", "trailing", "badge", "status", "count"];
    o.push_str("      <View style={{ flex: 1 }}>\n");
    if has_label || parts.is_empty() {
        let _ = writeln!(
            o,
            "        {{label ? <Text style={{[{{ {} }}{}]}}>{{label}}</Text> : null}}",
            part_styles.get("label").map(|v| v.join(", ")).unwrap_or_default(),
            vstyle("label")
        );
    }
    if role == "textbox" {
        let _ = writeln!(o, "        <TextInput placeholder={{placeholder}} accessibilityLabel={{label}} placeholderTextColor={{t.muted}} style={{{{ color: t.text, minHeight: 44 }}}} />");
    }
    for p in parts.iter().filter(|p| secondary.contains(&p.as_str())) {
        let v = camel(p);
        let _ = writeln!(
            o,
            "        {{{v} ? <Text style={{[{{ {} }}{}]}}>{{{v}}}</Text> : null}}",
            part_styles.get(p).map(|v| v.join(", ")).unwrap_or_default(),
            vstyle(p)
        );
    }
    o.push_str("      </View>\n");
    for p in parts.iter().filter(|p| trailing.contains(&p.as_str())) {
        let v = camel(p);
        let _ = writeln!(
            o,
            "      {{{v} ? <Text style={{[{{ fontVariant: ['tabular-nums'], {} }}{}]}}>{{{v}}}</Text> : null}}",
            part_styles.get(p).map(|v| v.join(", ")).unwrap_or_default(),
            vstyle(p)
        );
    }
    o.push_str("      {loading ? <ActivityIndicator /> : null}\n");
    let _ = writeln!(o, "    </{tag}>\n  );\n}}\n");
    o
}

const RN_IMPORTS: &str = "import { ActivityIndicator, Image, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';\n";

/// Keeps only the react-native names the screen file uses, so the output passes a no-unused-imports lint.
fn trim_rn_imports(o: String) -> String {
    let Some(at) = o.find(RN_IMPORTS) else { return o };
    let rest = &o[at + RN_IMPORTS.len()..];
    let used = |name: &str| {
        rest.match_indices(name).any(|(i, _)| {
            let before = rest[..i].chars().last().map_or(true, |c| !(c.is_alphanumeric() || c == '_' || c == '.'));
            let after = rest[i + name.len()..].chars().next().map_or(true, |c| !(c.is_alphanumeric() || c == '_'));
            before && after
        })
    };
    let names: Vec<&str> =
        RN_IMPORTS["import { ".len()..RN_IMPORTS.find(" }").unwrap_or(0)].split(", ").filter(|n| used(n.trim_start_matches("type "))).collect();
    let line = if names.is_empty() { String::new() } else { format!("import {{ {} }} from 'react-native';\n", names.join(", ")) };
    format!("{}{}{}", &o[..at], line, rest)
}

fn expo(d: &Design, s: &Screen, src_rev: &str) -> Vec<GenFile> {
    let path = default_path(s, "expo");
    let data = d.data(s, "default");
    let mut g = G::new(d, s, true, data);
    let comp = pascal(&s.id);
    for &r in &s.roots {
        expo_node(&mut g, r, 3, None);
    }
    let body = std::mem::take(&mut g.out);
    let mut comps = String::new();
    for c in g.components.clone() {
        comps.push_str(&expo_component(&mut g, &c));
    }
    let (dtype, has_data) = data_type(&g);
    let states = s.all_states();
    let mut o = header(s, src_rev);
    o.push_str("import { useState } from 'react';\n");
    o.push_str(RN_IMPORTS);
    let _ = writeln!(
        o,
        "import {{ Icon, {}useTokens, type Nav }} from {};\n",
        if g.uses_gestures { "gestures, " } else { "" },
        js(&rel_import(&path, &format!("{}/dh.tsx", path.rsplit_once('/').map(|x| x.0).unwrap_or("."))))
    );
    if g.assets.keys().any(|a| a.ends_with(".svg")) {
        o.insert_str(o.rfind("import { Icon").unwrap_or(o.len()), "import { SvgXml } from 'react-native-svg';\n");
    }
    for (a, id) in &g.assets {
        if a.ends_with(".svg") {
            let xml = d.files.get(a).map(|x| x.trim().to_string()).unwrap_or_default();
            let _ = writeln!(o, "const {id} = {};\n", js(&xml));
        } else {
            let _ = writeln!(o, "const {id} = require({});\n", js(&rel_import(&path, a)));
        }
    }
    o.push_str(&dtype);
    let _ = writeln!(o, "export type {comp}State = {};\n", states.iter().map(|x| js(x)).collect::<Vec<_>>().join(" | "));
    let mut props = Vec::new();
    if has_data {
        props.push(format!("  data: {comp}Data;"));
    }
    props.push(format!("  state?: {comp}State;"));
    props.push("  onNavigate?: (to: Nav) => void;".into());
    let has_actions = body.contains("actions?.");
    if has_actions {
        let mut acts: Vec<String> = g.actions.iter().map(|a| format!("{a}?: (row?: unknown) => Promise<unknown>")).collect();
        if body.contains("actions?.set") {
            acts.push("set?: (values: Record<string, unknown>) => void".into());
        }
        props.push(format!("  actions?: {{ {} }};", acts.join("; ")));
    }
    let _ = writeln!(o, "type Props = {{\n{}\n}};\n", props.join("\n"));
    o.push_str(&comps);
    let mut destr = vec![];
    if has_data {
        destr.push("data");
    }
    destr.push("state: initial = 'default'");
    destr.push("onNavigate");
    if has_actions {
        destr.push("actions");
    }
    let _ = writeln!(o, "export function {comp}({{ {} }}: Props) {{", destr.join(", "));
    o.push_str("  const t = useTokens();\n");
    let _ = writeln!(o, "  const [state, setState] = useState<{comp}State>(initial);");
    o.push_str("  const nav = (to: Nav) => onNavigate?.(to);\n");
    if !body.contains("setState") {
        o.push_str("  void setState;\n");
    }
    if !body.contains("t[") && !body.contains("t.") {
        o.push_str("  void t;\n");
    }
    let _ = writeln!(o, "  return (\n    <View testID={} style={{{{ flex: 1, backgroundColor: t.surface }}}}>", js(&s.id));
    o.push_str(&body);
    o.push_str("    </View>\n  );\n}\n");
    let o = trim_rn_imports(o);
    vec![GenFile { path, code: o }]
}

/// Native helper: Nav type, Icon (react-native-svg), and resolved tokens per color scheme.
pub fn expo_helper(d: &Design, dir: &str, icons: &BTreeSet<String>, tokens: &BTreeSet<String>) -> GenFile {
    let mut o = String::from("// Shared by screens built with `designhub gen --target expo`. Regenerated with them; do not edit.\n");
    o.push_str("import { useColorScheme, type GestureResponderEvent } from 'react-native';\nimport { SvgXml } from 'react-native-svg';\n\n");
    o.push_str("export type Nav = {\n  go?: string;\n  params?: Record<string, unknown>;\n  back?: true;\n  open?: string;\n  overlay?: string;\n  close?: true;\n  with?: string;\n};\n\n");
    let themes: Vec<Option<String>> = if d.themes.is_empty() { vec![None] } else { d.themes.iter().map(|t| Some(t.clone())).collect() };
    let pick = |ty: &str, prefer: &[&str]| -> Option<String> {
        for p in prefer {
            if let Some(n) = d.tokens.keys().find(|k| k.ends_with(p) && d.token_type(k).as_deref() == Some(ty)) {
                return Some(n.clone());
            }
        }
        None
    };
    let aliases: Vec<(&str, Option<String>)> = vec![
        ("surface", pick("color", &["surface.default", "surface", "bg.default", "background"])),
        ("text", pick("color", &["text.default", "text", "fg.default"])),
        ("muted", pick("color", &["text.muted", "muted"])),
        ("border", pick("color", &["border.default", "border"])),
        ("accent", pick("color", &["action.primary", "accent", "primary"])),
        ("title", pick("typography", &["heading.md", "title.md", "heading.sm", "title"])),
        ("largeTitle", pick("typography", &["heading.lg", "title.lg", "display.sm", "heading.xl"])),
    ];
    let mut all: BTreeSet<String> = tokens.clone();
    for (_, n) in &aliases {
        if let Some(n) = n {
            all.insert(n.clone());
        }
    }
    o.push_str("const THEMES = {\n");
    for th in &themes {
        let _ = writeln!(o, "  {}: {{", th.clone().unwrap_or("light".into()));
        for n in &all {
            if let Some(v) = rn_value(d, n, th.as_deref()) {
                let _ = writeln!(o, "    {}: {v},", js(n));
            }
        }
        for (a, n) in &aliases {
            if let Some(v) = n.as_ref().and_then(|n| rn_value(d, n, th.as_deref())) {
                let _ = writeln!(o, "    {a}: {v},");
            }
        }
        o.push_str("  },\n");
    }
    o.push_str("} as const;\n\n");
    let first = themes.first().cloned().flatten().unwrap_or("light".into());
    let has_dark = themes.iter().any(|t| t.as_deref() == Some("dark"));
    let _ = writeln!(o, "type Tokens = (typeof THEMES)[{}] & Record<string, any>;\n", js(&first));
    if has_dark {
        let _ = writeln!(
            o,
            "export function useTokens(): Tokens {{\n  return (useColorScheme() === 'dark' ? THEMES.dark : THEMES[{}]) as Tokens;\n}}\n",
            js(&first)
        );
    } else {
        let _ = writeln!(o, "export function useTokens(): Tokens {{\n  useColorScheme();\n  return THEMES[{}] as Tokens;\n}}\n", js(&first));
    }
    o.push_str("const ICONS: Record<string, string> = {\n");
    for name in icons {
        if let Some(svg) = d.icon_file(name) {
            let clean = match (svg.find("<metadata>"), svg.find("</metadata>")) {
                (Some(a), Some(b)) => format!("{}{}", &svg[..a], &svg[b + 11..]),
                _ => svg.clone(),
            };
            let _ = writeln!(o, "  {}: {},", js(name), js(clean.trim()));
        }
    }
    o.push_str("};\n\n");
    o.push_str("type Gestures = { onSwipeLeft?: () => void; onSwipeRight?: () => void };\n\n");
    o.push_str("/** Touch handlers for horizontal swipes. Long-press uses onLongPress. Every gesture also has a visible control. */\n");
    o.push_str("export function gestures(g: Gestures) {\n  let x = 0;\n  return {\n    onTouchStart(e: GestureResponderEvent) {\n      x = e.nativeEvent.pageX;\n    },\n    onTouchEnd(e: GestureResponderEvent) {\n      const dx = e.nativeEvent.pageX - x;\n      if (dx < -48) g.onSwipeLeft?.();\n      else if (dx > 48) g.onSwipeRight?.();\n    },\n  };\n}\n\n");
    o.push_str("type IconStyle = { color?: string; width?: number; height?: number };\n\nexport function Icon({ name, color, testID, style }: { name: string; color?: string; testID?: string; style?: IconStyle }) {\n  const t = useTokens();\n  return <SvgXml testID={testID} xml={ICONS[name] ?? null} width={style?.width ?? 24} height={style?.height ?? 24} color={color ?? style?.color ?? t.text} accessibilityElementsHidden />;\n}\n");
    GenFile { path: format!("{dir}/dh.tsx"), code: o }
}

impl<'a> G<'a> {
    fn asset_ident(&mut self, path: &str) -> String {
        let n = self.assets.len();
        let stem = path.rsplit('/').next().unwrap_or("asset").split('.').next().unwrap_or("asset");
        let id = format!("asset{}", pascal(stem));
        let id = if self.assets.values().any(|v| *v == id) { format!("{id}{n}") } else { id };
        self.assets.entry(path.to_string()).or_insert(id).clone()
    }

    fn new(d: &'a Design, s: &'a Screen, native: bool, data: Value) -> Self {
        G {
            d,
            s,
            native,
            out: String::new(),
            components: BTreeSet::new(),
            icons: BTreeSet::new(),
            uses_gestures: false,
            actions: BTreeSet::new(),
            data,
            tokens: BTreeSet::new(),
            row_field: None,
            assets: BTreeMap::new(),
        }
    }
}

/// Generate code for screens. Returns screen files plus one shared helper per output directory.
pub fn gen(d: &Design, ids: &[String], target: &str) -> Result<Vec<GenFile>, String> {
    let mut out = Vec::new();
    let mut icons_by_dir: BTreeMap<String, (BTreeSet<String>, BTreeSet<String>)> = BTreeMap::new();
    for id in ids {
        let raw = d.screens.get(id).ok_or(format!("no screen {id}"))?;
        if raw.kind != "screen" {
            continue;
        }
        let s = d.expanded(id).ok_or(format!("no screen {id}"))?;
        let r = rev(&raw.source);
        let (files, icons, tokens) = match target {
            "react" => {
                let mut g = G::new(d, &s, false, Value::Null);
                // collect icons by walking once; react() builds its own G
                let files = react(d, &s, &r);
                for &root in &s.roots {
                    react_node(&mut g, root, 0, None);
                }
                (files, g.icons, BTreeSet::new())
            }
            "expo" => {
                if !s.is_native() {
                    return Err(format!("{id}: platform= does not include ios or android"));
                }
                let mut g = G::new(d, &s, true, d.data(&s, "default"));
                let files = expo(d, &s, &r);
                for &root in &s.roots {
                    expo_node(&mut g, root, 0, None);
                }
                for c in g.components.clone() {
                    expo_component(&mut g, &c);
                }
                (files, g.icons, g.tokens)
            }
            t => return Err(format!("unknown target {t} (react, expo)")),
        };
        for f in files {
            let dir = f.path.rsplit_once('/').map(|x| x.0.to_string()).unwrap_or(".".into());
            let e = icons_by_dir.entry(dir).or_default();
            e.0.extend(icons.iter().cloned());
            e.1.extend(tokens.iter().cloned());
            out.push(f);
        }
    }
    for (dir, (icons, tokens)) in icons_by_dir {
        if target == "expo" {
            out.push(expo_helper(d, &dir, &icons, &tokens));
        } else {
            out.push(react_helper(d, &dir, &icons));
            out.push(react_css(&dir));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn oklch_to_hex() {
        assert_eq!(oklch_hex(1.0, 0.0, 0.0, None), "#ffffff");
        assert_eq!(oklch_hex(0.0, 0.0, 0.0, None), "#000000");
        // oklch(62.8% 0.2577 29.23) is sRGB red
        assert_eq!(oklch_hex(0.628, 0.2577, 29.23, None), "#ff0000");
    }
    #[test]
    fn text_style_names_the_font_for_its_weight() {
        let ty = |ext: &str| {
            let src = format!(
                r#"{{"$extensions":{{"designhub":{{"status":"approved","by":"ana"}}}},"type":{{"family":{{"$type":"fontFamily","body":{{"$value":["Inter"]{ext}}}}},"label":{{"$type":"typography","$value":{{"fontFamily":"{{type.family.body}}","fontWeight":600,"fontSize":{{"value":14,"unit":"px"}},"lineHeight":1.5}}}}}}}}"#
            );
            let d = Design::from_files([("design/tokens/type.tokens.json".to_string(), src)].into());
            rn_value(&d, "type.label", None).unwrap()
        };
        assert_eq!(ty(""), "{ fontSize: 14, lineHeight: 21, fontWeight: '600', fontFamily: 'Inter' }");
        assert_eq!(
            ty(r#","$extensions":{"designhub":{"faces":{"600":"Inter_600SemiBold"}}}"#),
            "{ fontSize: 14, lineHeight: 21, fontFamily: 'Inter_600SemiBold' }"
        );
    }

    #[test]
    fn imports() {
        assert_eq!(rel_import("src/screens/Ledger.tsx", "src/components/ListRow.tsx"), "../components/ListRow");
        assert_eq!(rel_import("src/screens/Ledger.tsx", "src/screens/dh.tsx"), "./dh");
        assert_eq!(rel_import("app/x/page.tsx", "src/components/B.tsx"), "../../src/components/B");
    }
    #[test]
    fn names() {
        assert_eq!(pascal("add-entry"), "AddEntry");
        assert_eq!(camel("list-row"), "listRow");
    }
}
