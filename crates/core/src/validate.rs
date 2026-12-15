//! Screen validation against the design system.

use crate::design::Design;
use crate::lex::Tok;
use crate::screen::{breakpoint, is_primitive, Diag, Node, Screen, OVERLAYS, PLATFORMS};

pub const EVENTS: &[&str] =
    &["click", "hover", "focus", "submit", "done", "error", "swipe-left", "swipe-right", "long-press", "scroll-end", "key", "enter", "leave"];
pub const VERBS: &[&str] = &["go", "back", "state", "open", "close", "focus", "toggle", "set", "haptic"];
pub const STATUSES: &[&str] = &["draft", "in_review", "approved", "deprecated"];

const DIM_ATTRS: &[&str] =
    &["gap", "pad", "padx", "pady", "radius", "w", "h", "maxw", "maxh", "minh", "minw", "size", "inset", "top", "bottom", "left", "right", "glass"];
/// Positions for a layer inside a `frame`.
pub const PLACES: &[&str] = &["top-start", "top", "top-end", "start", "center", "end", "bottom-start", "bottom", "bottom-end", "fill"];
const COLOR_ATTRS: &[&str] = &["bg", "fg", "border"];
const SIZE_WORDS: &[&str] = &["fill", "hug", "screen"];
const ENUM_ATTRS: &[(&str, &[&str])] = &[
    ("align", &["start", "center", "end", "stretch", "baseline"]),
    ("justify", &["start", "center", "end", "between", "around"]),
    ("as", &["h1", "h2", "h3", "h4", "h5", "h6", "p", "label", "caption", "strong", "code"]),
    ("dir", &["x", "y"]),
    ("fit", &["cover", "contain"]),
    ("style", &["large", "inline", "prominent"]),
    ("place", PLACES),
];
const FREE_ATTRS: &[&str] =
    &["each", "max", "cols", "ratio", "slot", "name", "alt", "title", "src", "label", "placeholder", "href", "badge", "detents", "value"];
const FLAGS: &[&str] = &["wrap", "grow", "hide", "show", "sticky", "center", "end", "back", "large", "selected", "scroll", "marquee", "clip", "layer"];

/// Words that read as filler or hype in product copy.
pub const SLOP: &[&str] = &[
    "seamless",
    "seamlessly",
    "effortless",
    "effortlessly",
    "revolutionary",
    "revolutionize",
    "cutting-edge",
    "game-changer",
    "game-changing",
    "supercharge",
    "unleash",
    "elevate",
    "empower",
    "delightful",
    "magical",
    "next-level",
    "world-class",
    "best-in-class",
    "robust",
    "leverage",
    "unlock",
    "reimagine",
    "reimagined",
    "all-in-one",
    "streamline",
    "harness",
    "skyrocket",
    "synergy",
    "groundbreaking",
    "unparalleled",
    "transformative",
    "stunning",
];

pub fn copy_problems(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    if s.contains('\u{2014}') {
        out.push("em dash in copy: use a comma, period or colon".into());
    }
    if s.contains('!') {
        out.push("exclamation mark in copy".into());
    }
    if s.chars().any(|c| matches!(c as u32, 0x1F300..=0x1FAFF | 0x2600..=0x27BF)) {
        out.push("emoji in copy: use an icon from design/icons".into());
    }
    let lower = s.to_lowercase();
    for w in SLOP {
        if lower.split(|c: char| !c.is_alphanumeric() && c != '-').any(|x| x == *w) {
            out.push(format!("filler word `{w}`: say what it does"));
        }
    }
    out
}

fn is_raw_value(w: &str) -> bool {
    w.starts_with('#') && w.len() > 3 && w[1..].chars().all(|c| c.is_ascii_hexdigit())
        || w.ends_with("px")
        || w.ends_with("rem")
        || w.ends_with("ms")
        || w.starts_with("rgb")
        || w.starts_with("oklch")
        || w.parse::<f64>().is_ok()
}

pub struct Ctx<'a> {
    pub d: &'a Design,
    pub s: &'a Screen,
    pub out: Vec<Diag>,
}

impl Ctx<'_> {
    fn e(&mut self, line: usize, rule: &'static str, msg: impl Into<String>) {
        self.out.push(Diag { line: line + 1, rule, msg: msg.into(), warn: false });
    }
    fn w(&mut self, line: usize, rule: &'static str, msg: impl Into<String>) {
        self.out.push(Diag { line: line + 1, rule, msg: msg.into(), warn: true });
    }

    fn token(&mut self, line: usize, name: &str, want: &[&str], what: &str) {
        match self.d.tokens.get(name) {
            None => {
                let close = crate::query::closest_token(self.d, name);
                self.e(line, "token", format!("{what}: unknown token {name}{}", close.map(|c| format!(" (did you mean {c}?)")).unwrap_or_default()))
            }
            Some(t) => {
                let ty = self.d.token_type(name).unwrap_or_default();
                if !want.is_empty() && !want.contains(&ty.as_str()) {
                    self.e(line, "token-type", format!("{what}: {name} is a {ty} token, expected {}", want.join(" or ")));
                }
                if t.status == "deprecated" {
                    self.e(line, "deprecated", format!("{name} is deprecated"));
                } else if t.status == "draft" {
                    self.w(line, "unapproved", format!("{name} is a draft token"));
                }
            }
        }
    }

    fn cond(&mut self, line: usize, c: &str) {
        if breakpoint(c).is_some() || PLATFORMS.contains(&c) {
            return;
        }
        if c == "sm" || c == "xs" || c.starts_with("max-") {
            self.e(line, "mobile-first", format!("@{c}: the base layout is the phone; use @md, @lg or @xl to change larger widths"));
            return;
        }
        if !self.s.all_states().iter().any(|s| s == c) {
            self.e(line, "state", format!("@{c} is not a breakpoint, platform or declared state (states: {})", self.s.all_states().join(" ")));
        }
    }

    fn args(&mut self, n: &Node, line: usize, args: &[Tok], kind: &str) {
        let comp = self.d.is_component(kind);
        let props = if comp { self.d.contract_props(kind) } else { vec![] };
        let parts = if comp { self.d.contract_list(kind, "anatomy") } else { vec![] };
        let cstates = if comp { self.d.contract_list(kind, "states") } else { vec![] };
        let mut strs = 0;
        for t in args {
            match t {
                Tok::Str(s) => {
                    strs += 1;
                    for p in copy_problems(s) {
                        self.e(line, "copy", p);
                    }
                    if s.chars().count() > 160 {
                        self.w(line, "copy", "text over 160 characters: split it or move it to content");
                    }
                }
                Tok::Bind(_) => {}
                Tok::Arrow => self.e(line, "syntax", "-> only belongs in `on` lines"),
                Tok::Word(w) => {
                    if w.contains('.') && !w.starts_with('.') {
                        let want: &[&str] = match kind {
                            "text" | "link" | "icon" => &["typography", "color", "dimension"],
                            _ if comp => &["color", "dimension", "typography"],
                            _ => &["color", "dimension", "typography", "shadow"],
                        };
                        self.token(line, w, want, kind);
                    } else if is_raw_value(w) {
                        self.e(line, "raw-value", format!("{w}: use a token name, raw values are not allowed"));
                    } else if comp {
                        let is_prop = props.iter().any(|(_, vals)| vals.iter().any(|v| v == w));
                        if !is_prop && !cstates.iter().any(|s| s == w) && !FLAGS.contains(&w.as_str()) {
                            self.e(line, "prop", format!("{kind}: `{w}` is not a prop value or state of the contract"));
                        }
                    } else if kind == "icon" || kind == "use" || kind == "slot" || kind == "tab" {
                        if kind == "icon" && !self.d.icons.contains(w.as_str()) {
                            self.e(line, "icon", format!("icon {w} is not in design/icons"));
                        }
                    } else if !FLAGS.contains(&w.as_str()) {
                        self.e(line, "arg", format!("{kind}: unknown word `{w}`"));
                    }
                }
                Tok::Kv(k, v) => {
                    let k = k.as_str();
                    if comp {
                        if let Some((_, vals)) = props.iter().find(|(p, _)| p == k) {
                            if let Some(w) = v.word() {
                                if !vals.is_empty() && !vals.iter().any(|x| x == w) {
                                    self.e(line, "prop", format!("{kind} {k}={w}: expected one of {}", vals.join(", ")));
                                }
                            }
                            continue;
                        }
                        if parts.iter().any(|p| p == k)
                            || k == "icon"
                            || k == "slot"
                            || k == "w"
                            || k == "grow"
                            || k == "label"
                            || k == "placeholder"
                            || k == "value"
                            || k == "badge"
                        {
                            if k == "icon" {
                                if let Some(w) = v.word() {
                                    if !self.d.icons.contains(w) {
                                        self.e(line, "icon", format!("icon {w} is not in design/icons"));
                                    }
                                }
                            }
                            continue;
                        }
                        self.e(
                            line,
                            "prop",
                            format!(
                                "{kind}: `{k}` is not a prop or anatomy part ({})",
                                props.iter().map(|(p, _)| p.as_str()).chain(parts.iter().map(String::as_str)).collect::<Vec<_>>().join(", ")
                            ),
                        );
                        continue;
                    }
                    if DIM_ATTRS.contains(&k) {
                        match v.word() {
                            Some(w) if SIZE_WORDS.contains(&w) && matches!(k, "w" | "h") => {}
                            Some(w) if w.contains('.') => self.token(line, w, &["dimension"], k),
                            Some(w) => self.e(line, "raw-value", format!("{k}={w}: use a dimension token (or fill, hug for w and h)")),
                            None => self.e(line, "arg", format!("{k} takes a token")),
                        }
                    } else if COLOR_ATTRS.contains(&k) {
                        match v.word() {
                            Some(w) if w.contains('.') && k == "fg" && self.d.token_type(w).as_deref() == Some("gradient") => {
                                self.e(line, "slop", "gradient text reads as generic AI styling: use a solid text color".to_string())
                            }
                            Some(w) if w.contains('.') && k == "bg" => self.token(line, w, &["color", "gradient"], k),
                            Some(w) if w.contains('.') => self.token(line, w, &["color"], k),
                            Some(w) => self.e(line, "raw-value", format!("{k}={w}: use a color token")),
                            None => self.e(line, "arg", format!("{k} takes a token")),
                        }
                    } else if k == "shadow" {
                        if let Some(w) = v.word() {
                            self.token(line, w, &["shadow"], k);
                        }
                    } else if k == "type" {
                        if let Some(w) = v.word() {
                            self.token(line, w, &["typography"], k);
                        }
                    } else if let Some((_, vals)) = ENUM_ATTRS.iter().find(|(a, _)| *a == k) {
                        if let Some(w) = v.word() {
                            if !vals.contains(&w) {
                                self.e(line, "arg", format!("{k}={w}: expected one of {}", vals.join(", ")));
                            }
                        }
                    } else if k == "icon" {
                        if let Some(w) = v.word() {
                            if !self.d.icons.contains(w) {
                                self.e(line, "icon", format!("icon {w} is not in design/icons"));
                            }
                        }
                    } else if k == "enter" {
                        if let Some(w) = v.word() {
                            self.token(line, w, &["transition"], k);
                        }
                    } else if k == "z" {
                        if !v.word().and_then(|w| w.parse::<u8>().ok()).is_some_and(|z| z <= 9) {
                            self.e(line, "arg", "z takes 0 to 9".to_string());
                        }
                    } else if k == "src" {
                        if let Some(src) = v.word().or(match v.as_ref() {
                            Tok::Str(s) => Some(s.as_str()),
                            _ => None,
                        }) {
                            if !src.starts_with("https://") && !self.d.files.contains_key(&format!("design/{src}")) {
                                self.e(line, "asset", format!("src {src}: put the file in design/assets/ (or use an https URL)"));
                            }
                        }
                    } else if k == "cols" || k == "max" {
                        if v.word().and_then(|w| w.parse::<u32>().ok()).is_none() {
                            self.e(line, "arg", format!("{k} takes a whole number"));
                        }
                    } else if !FREE_ATTRS.contains(&k) {
                        self.e(line, "arg", format!("{kind}: unknown attribute `{k}`"));
                    }
                    if let Tok::Str(s) = v.as_ref() {
                        for p in copy_problems(s) {
                            self.e(line, "copy", p);
                        }
                    }
                }
            }
        }
        if kind == "text" && line == n.line && strs == 0 && n.binds().next().is_none() && n.attr("label").is_none() {
            self.e(line, "text", "text needs a \"string\" or a {.binding}");
        }
    }

    fn data_has(&self, data: &serde_json::Value, path: &str) -> bool {
        let mut cur = data;
        for seg in path.trim_start_matches('.').split('.').filter(|s| !s.is_empty()) {
            match cur.get(seg) {
                Some(v) => cur = v,
                None => return false,
            }
        }
        true
    }
}

/// Validate one screen or pattern. `file_id` is the file name without extension.
pub fn validate_screen(d: &Design, s: &Screen, file_id: &str) -> Vec<Diag> {
    let mut c = Ctx { d, s, out: s.diags.clone() };
    if s.diags.iter().any(|d| d.rule == "header") {
        return c.out;
    }
    if s.id != file_id {
        c.e(s.header_line, "header", format!("id `{}` does not match the file name `{file_id}`", s.id));
    }
    if let Some((base, v)) = s.variant_of() {
        if !matches!(v.as_str(), "a" | "b" | "c") {
            c.e(s.header_line, "variant", format!("variant `{v}`: use a, b or c (up to 3 per screen)"));
        }
        if !d.screens.contains_key(&base) {
            c.e(s.header_line, "variant", format!("variant of `{base}`, which does not exist"));
        }
        if s.status == "approved" {
            c.e(s.header_line, "variant", "a variant is approved by picking it, which replaces the base".to_string());
        }
    }
    if !STATUSES.contains(&s.status.as_str()) {
        c.e(s.header_line, "status", format!("status `{}`: expected one of {}", s.status, STATUSES.join(", ")));
    }
    for t in &s.head {
        if let Tok::Kv(k, v) = t {
            match k.as_str() {
                "route" | "impl" | "impl-native" | "title" => {}
                "platform" => {
                    for p in s.platforms() {
                        if !PLATFORMS.contains(&p.as_str()) {
                            c.e(s.header_line, "platform", format!("platform {p}: expected web, ios or android"));
                        }
                    }
                }
                "fidelity" => {
                    if !matches!(v.word(), Some("wire" | "final")) {
                        c.e(s.header_line, "fidelity", "fidelity is wire or final");
                    }
                }
                "kind" => {
                    if !v.word().is_some_and(|w| OVERLAYS.contains(&w)) {
                        c.e(s.header_line, "kind", format!("kind: expected one of {}", OVERLAYS.join(", ")));
                    }
                }
                _ => c.e(s.header_line, "header", format!("unknown header attribute `{k}`")),
            }
        } else if !matches!(t.word(), Some("entry" | "end")) {
            c.e(s.header_line, "header", format!("unexpected `{t}` in the header (flags: entry, end)"));
        }
    }
    let ex = d
        .expanded(&s.id)
        .filter(|_| d.screen_or_pattern(&s.id).is_some_and(|x| std::ptr::eq(x, s)))
        .unwrap_or_else(|| crate::screen::expand(s, &|n| d.patterns.get(n).cloned()));
    let total = ex.nodes.len();
    if total > 200 {
        c.e(0, "size", format!("{total} nodes: split the screen or use patterns (max 200)"));
    } else if total > 120 {
        c.w(0, "size", format!("{total} nodes: consider patterns (warn above 120)"));
    }
    if s.kind == "screen" && s.roots.is_empty() {
        c.e(s.header_line, "empty", "screen has no nodes");
    }
    if s.kind == "screen" && s.goal.is_none() && d.files.contains_key("design/brief.md") {
        c.w(s.header_line, "goal", "name the brief goal this screen serves: `goal <id>` under the header");
    }
    let mut used_states: Vec<String> = Vec::new();
    for i in s.walk() {
        let n = &s.nodes[i];
        if n.depth >= 12 {
            c.e(n.line, "depth", "nested deeper than 12 levels");
        }
        for cd in &n.conds {
            c.cond(n.line, cd);
            used_states.push(cd.clone());
        }
        let kind = n.kind.as_str();
        if !is_primitive(kind) {
            match d.contract_status(kind).as_deref() {
                Some("draft") => c.e(n.line, "unapproved", format!("component {kind} is a draft")),
                Some("deprecated") => c.e(n.line, "deprecated", format!("component {kind} is deprecated")),
                Some("in_review") => c.w(n.line, "unapproved", format!("component {kind} is still in review")),
                _ => {}
            }
        }
        if kind == "use" {
            match n.words().next() {
                Some(p) if d.patterns.contains_key(p) => {
                    if d.patterns[p].status != "approved" && s.kind == "screen" {
                        c.w(n.line, "unapproved", format!("pattern {p} is {}", d.patterns[p].status));
                    }
                }
                Some(p) => c.e(n.line, "pattern", format!("pattern {p} is not in design/patterns")),
                None => c.e(n.line, "pattern", "use needs a pattern name"),
            }
        }
        if kind == "list" && n.attr("each").is_none() && n.children.is_empty() {
            c.e(n.line, "list", "list needs each=<field> and a row node");
        }
        let args = n.args.clone();
        c.args(n, n.line, &args, kind);
        for h in &n.handlers {
            for st in handler_states(h) {
                used_states.push(st);
            }
        }
    }
    slop_structure(&mut c);
    for o in &s.overrides {
        for cd in &o.conds {
            c.cond(o.line, cd);
            used_states.push(cd.clone());
        }
        match s.resolve(&o.target) {
            None => c.e(o.line, "ref", format!("{} does not match a node", o.target)),
            Some(i) => {
                let kind = s.nodes[i].kind.clone();
                let n = s.nodes[i].clone();
                c.args(&n, o.line, &o.args, &kind);
            }
        }
    }
    for st in s.all_states() {
        if st != "default" && !used_states.contains(&st) {
            c.e(
                s.meta_lines.iter().find(|(k, _)| k == "states").map(|x| x.1).unwrap_or(s.header_line),
                "state",
                format!("state {st} is declared but nothing changes in it: add @{st} nodes or overrides"),
            );
        }
    }
    // bindings against the fixture
    if s.kind == "screen" {
        let data = d.data(s, "default");
        if s.data.is_some() && data.is_null() {
            c.e(
                s.meta_lines.iter().find(|(k, _)| k == "data").map(|x| x.1).unwrap_or(0),
                "data",
                format!("fixture design/{} not found", s.data.clone().unwrap_or_default()),
            );
        } else if !data.is_null() {
            for i in s.walk() {
                let n = &s.nodes[i];
                let row = list_row(s, i, &data);
                let ctx = row.as_ref().unwrap_or(&data);
                let mut paths: Vec<String> = n.binds().map(String::from).collect();
                for t in &n.args {
                    if let Tok::Kv(_, v) = t {
                        if let Tok::Bind(b) = v.as_ref() {
                            paths.push(b.clone());
                        }
                    }
                }
                for p in paths {
                    if !c.data_has(ctx, &p) {
                        c.w(n.line, "data", format!("{{{p}}} is not in the fixture"));
                    }
                }
                if n.kind == "list" {
                    if let Some(f) = n.attr_word("each") {
                        if !data.get(f).is_some_and(|v| v.is_array()) {
                            c.w(n.line, "data", format!("each={f}: the fixture has no {f} list"));
                        }
                    }
                }
            }
        }
    }
    for (node, h) in s.all_handlers() {
        let _ = node;
        handler_checks(&mut c, h);
    }
    c.out
}

pub fn handler_states(h: &crate::screen::Handler) -> Vec<String> {
    if h.verb == "state" {
        h.target.iter().cloned().collect()
    } else {
        vec![]
    }
}

/// The fixture row a node inside `list each=x` binds to.
pub fn list_row(s: &Screen, i: usize, data: &serde_json::Value) -> Option<serde_json::Value> {
    let mut cur = s.nodes[i].parent;
    let mut me = i;
    while let Some(p) = cur {
        if s.nodes[p].kind == "list" && s.nodes[p].children.contains(&me) {
            let f = s.nodes[p].attr_word("each")?;
            return data.get(f)?.as_array()?.first().cloned();
        }
        me = p;
        cur = s.nodes[p].parent;
    }
    None
}

fn handler_checks(c: &mut Ctx, h: &crate::screen::Handler) {
    let d = c.d;
    if !EVENTS.contains(&h.event.as_str()) {
        c.e(h.line, "event", format!("event {}: expected one of {}", h.event, EVENTS.join(", ")));
    }
    if h.event == "key" && h.event_arg.is_none() {
        c.e(h.line, "event", "on key needs a key name: on key esc -> back");
    }
    if !VERBS.contains(&h.verb.as_str()) {
        c.e(h.line, "action", format!("action {}: expected one of {}", h.verb, VERBS.join(", ")));
        return;
    }
    let t = h.target.clone().unwrap_or_default();
    match h.verb.as_str() {
        "go" => {
            if !d.screens.contains_key(&t) {
                c.e(h.line, "target", format!("go {t}: no screen design/screens/{t}.screen"));
            } else if d.screens[&t].overlay().is_some() {
                c.e(h.line, "target", format!("go {t}: {t} is an overlay, use open"));
            }
        }
        "open" => {
            let (kind, id) = t.split_once(' ').unwrap_or(("", t.as_str()));
            match d.screens.get(id) {
                None => c.e(h.line, "target", format!("open {t}: no overlay screen design/screens/{id}.screen")),
                Some(o) => {
                    let ok = o.overlay();
                    if ok.is_none() {
                        c.e(
                            h.line,
                            "target",
                            format!("open {t}: {id} is not an overlay (add kind={} to its header)", if kind.is_empty() { "sheet" } else { kind }),
                        );
                    } else if !kind.is_empty() && ok.as_deref() != Some(kind) {
                        c.e(h.line, "target", format!("open {t}: {id} is a {}", ok.unwrap()));
                    }
                }
            }
        }
        "state" => {
            if !c.s.all_states().contains(&t) {
                c.e(h.line, "target", format!("state {t} is not declared in `states`"));
            }
        }
        "focus" | "toggle" => {
            if t.is_empty() {
                c.e(h.line, "target", format!("{} needs a target", h.verb));
            } else if t.starts_with('#') && c.s.resolve(&t).is_none() {
                c.e(h.line, "target", format!("{t} does not match a node"));
            }
        }
        "set" => {
            if !t.starts_with('{') {
                c.e(h.line, "target", "set needs a {.binding} and a value");
            }
        }
        _ => {}
    }
    if let Some(w) = h.with() {
        match d.tokens.get(w) {
            None => c.e(h.line, "token", format!("with={w}: unknown motion token")),
            Some(_) => {
                let ty = d.token_type(w).unwrap_or_default();
                if ty != "transition" && ty != "duration" {
                    c.e(h.line, "token-type", format!("with={w} is a {ty} token, expected a transition"));
                }
            }
        }
    }
    for (k, _) in &h.attrs {
        if !matches!(k.as_str(), "with" | "id" | "value" | "style" | "replace") {
            c.e(h.line, "action", format!("unknown action attribute `{k}`"));
        }
    }
}

/// Validate every screen and pattern. Returns (file path, diag).
pub fn validate_all(d: &Design) -> Vec<(String, Diag)> {
    let mut out = Vec::new();
    for (id, s) in &d.patterns {
        for x in validate_screen(d, s, id) {
            out.push((format!("design/patterns/{id}.screen"), x));
        }
    }
    for (id, s) in &d.screens {
        for x in validate_screen(d, s, id) {
            out.push((format!("design/screens/{id}.screen"), x));
        }
    }
    for x in crate::interact::check(d) {
        out.push(x);
    }
    for (p, m) in &d.problems {
        out.push((p.clone(), Diag { line: 0, rule: "json", msg: m.clone(), warn: false }));
    }
    for q in &d.comments {
        if !matches!(q.status.as_str(), "open" | "addressed" | "resolved") {
            out.push((
                q.path.clone(),
                Diag { line: 0, rule: "comment", msg: format!("status {}: expected open, addressed or resolved", q.status), warn: false },
            ));
        }
        if q.status == "addressed" && q.fix.is_none() {
            out.push((q.path.clone(), Diag { line: 0, rule: "comment", msg: "addressed comments need fix: <commit>".into(), warn: false }));
        }
    }
    out
}

/// Layouts that read as generated: the same icon-over-heading tile repeated, cards inside cards, more than one
/// entrance animation per section, purple-to-blue gradients.
fn slop_structure(c: &mut Ctx) {
    let s = c.s;
    let is_heading = |i: usize| s.nodes[i].kind == "text" && s.nodes[i].attr_word("as").is_some_and(|a| a.starts_with('h'));
    let is_card = |i: usize| s.nodes[i].kind.contains("card");
    for (i, n) in s.nodes.iter().enumerate() {
        let tiles = n
            .children
            .iter()
            .filter(|&&k| {
                let kids = &s.nodes[k].children;
                kids.len() >= 2 && s.nodes[kids[0]].kind == "icon" && is_heading(kids[1])
            })
            .count();
        if tiles >= 3 {
            c.w(n.line, "slop", format!("{tiles} sibling tiles each start with an icon over a heading: vary the layout or drop the icons"));
        }
        if is_card(i) {
            let mut p = n.parent;
            while let Some(x) = p {
                if is_card(x) {
                    c.w(n.line, "slop", "card inside a card: flatten it, use spacing or a divider".to_string());
                    break;
                }
                p = s.nodes[x].parent;
            }
        }
        let enters = n.children.iter().filter(|&&k| s.nodes[k].attr("enter").is_some()).count();
        if enters > 3 {
            c.w(n.line, "slop", format!("{enters} siblings animate in: animate the group once, not every item"));
        }
        for t in &n.args {
            if let Tok::Kv(k, v) = t {
                if k == "bg" {
                    if let Some(w) = v.word() {
                        if purple_blue(c.d, w) {
                            c.w(n.line, "slop", format!("{w} is a purple-to-blue gradient, the most common generated look: derive colors from the brief"));
                        }
                    }
                }
            }
        }
    }
}

/// A gradient whose stops all sit in the violet-to-blue hue band with visible chroma.
fn purple_blue(d: &Design, name: &str) -> bool {
    if d.token_type(name).as_deref() != Some("gradient") {
        return false;
    }
    let Some(v) = d.resolve(name, None) else { return false };
    let Some(stops) = v.as_array() else { return false };
    let mut n = 0;
    for st in stops {
        let col = match crate::design::is_alias(&st["color"]) {
            Some(a) => d.resolve(a, None).unwrap_or_default(),
            None => st["color"].clone(),
        };
        let comps = col.get("components").and_then(|c| c.as_array()).cloned().unwrap_or_default();
        if col.get("colorSpace").and_then(|x| x.as_str()) != Some("oklch") || comps.len() != 3 {
            return false;
        }
        let (ch, h) = (comps[1].as_f64().unwrap_or(0.0), comps[2].as_f64().unwrap_or(0.0));
        if ch < 0.08 {
            continue;
        }
        if !(240.0..=320.0).contains(&h) {
            return false;
        }
        n += 1;
    }
    n >= 2
}
