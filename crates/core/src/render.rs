//! Screen -> static HTML and CSS (contract tier), plus prototype documents.
//!
//! Output is self-contained apart from the design's generated tokens.css, which the caller passes in.
//! Every element carries `data-dh="<screen>#<path>"` so checks, comments and drift can point at nodes.

use crate::design::{css_var, Design};
use crate::lex::Tok;
use crate::screen::{breakpoint, is_primitive, Handler, Node, Screen, PLATFORMS};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fmt::Write as _;

pub const PLAYER_JS: &str = include_str!("../assets/player.js");
pub const BASE_CSS: &str = include_str!("../assets/base.css");

#[derive(Debug, Clone)]
pub struct Opts {
    pub state: String,
    pub platform: String,
    pub theme: String,
    /// design/generated/tokens.css contents
    pub tokens_css: String,
    /// wrap native platforms in a device frame
    pub frame: bool,
    /// `inline` to embed the player, or a URL for <script src>
    pub player: Option<String>,
    /// prefix for `src=assets/...` (a file:// URL to design/, or the review app's raw file URL)
    pub assets: String,
}

impl Default for Opts {
    fn default() -> Self {
        Opts {
            state: "default".into(),
            platform: "web".into(),
            theme: "light".into(),
            tokens_css: String::new(),
            frame: true,
            player: None,
            assets: String::new(),
        }
    }
}

pub fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            _ => o.push(c),
        }
    }
    o
}

/// Keyframes name for an entrance: the transition token's preset (rise, fade, scale, slide-up).
pub fn enter_preset(d: &Design, token: &str) -> String {
    let p = d.tokens.get(token).and_then(|t| t.ext.as_ref()).and_then(|e| e.get("preset")).and_then(|v| v.as_str()).unwrap_or("rise");
    match p {
        "fade" | "scale" | "slide-up" | "rise" => p.to_string(),
        _ => "rise".into(),
    }
}

/// Edges for a layer placed inside a frame.
pub fn place_css(p: &str) -> String {
    match p {
        "top-start" => "top:0;left:0;",
        "top" => "top:0;left:50%;translate:-50% 0;",
        "top-end" => "top:0;right:0;",
        "start" => "top:50%;left:0;translate:0 -50%;",
        "center" => "top:50%;left:50%;translate:-50% -50%;",
        "end" => "top:50%;right:0;translate:0 -50%;",
        "bottom-start" => "bottom:0;left:0;",
        "bottom" => "bottom:0;left:50%;translate:-50% 0;",
        "bottom-end" => "bottom:0;right:0;",
        _ => "inset:0;",
    }
    .to_string()
}

/// Percent-encode for a data: URL.
fn pct(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b' ' | b'-' | b'.' | b'_' | b'=' | b':' | b'/' | b',' | b';' | b'(' | b')' => o.push(b as char),
            b'\n' | b'\r' | b'\t' => o.push(' '),
            _ => o.push_str(&format!("%{b:02X}")),
        }
    }
    o
}

fn var(name: &str) -> String {
    format!("var({})", css_var(name))
}

/// Pick a token by name preference, for page defaults.
fn pick(d: &Design, ty: &str, prefer: &[&str]) -> Option<String> {
    for p in prefer {
        if let Some(n) = d.tokens.keys().find(|k| k.ends_with(p) && d.token_type(k).as_deref() == Some(ty)) {
            return Some(n.clone());
        }
    }
    None
}

struct Cx<'a> {
    d: &'a Design,
    s: &'a Screen,
    o: &'a Opts,
    css: String,
    comp_css: BTreeMap<String, String>,
    data: Value,
    /// node index -> effective args (base + state and platform overrides)
    args: Vec<Vec<Tok>>,
}

fn bind<'v>(data: &'v Value, path: &str) -> Option<&'v Value> {
    let mut cur = data;
    for seg in path.trim_start_matches('.').split('.').filter(|s| !s.is_empty()) {
        cur = cur.get(seg)?;
    }
    Some(cur)
}

fn val_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        x => x.to_string(),
    }
}

fn cond_ok(c: &str, o: &Opts) -> bool {
    if breakpoint(c).is_some() {
        return true;
    }
    if PLATFORMS.contains(&c) {
        return c == o.platform;
    }
    c == o.state
}

impl Cx<'_> {
    fn tok_text(&self, t: &Tok, row: &Value) -> Option<String> {
        match t {
            Tok::Str(s) => Some(s.clone()),
            Tok::Bind(b) => Some(bind(row, b).or_else(|| bind(&self.data, b)).map(val_text).unwrap_or_default()),
            Tok::Word(w) => Some(w.clone()),
            _ => None,
        }
    }

    fn icon_svg(&self, name: &str) -> String {
        match self.d.icon_file(name) {
            Some(svg) => {
                let mut s = svg.clone();
                if let (Some(a), Some(b)) = (s.find("<metadata>"), s.find("</metadata>")) {
                    s.replace_range(a..b + "</metadata>".len(), "");
                }
                s.replacen("<svg ", "<svg aria-hidden=\"true\" class=\"dh-icon\" ", 1)
            }
            None => format!("<span class=\"dh-icon dh-missing\" title=\"missing icon {}\"></span>", esc(name)),
        }
    }

    /// CSS declarations for layout attributes and positional tokens.
    fn decls(&self, kind: &str, args: &[Tok]) -> String {
        let mut c = String::new();
        let column = matches!(kind, "stack" | "shell" | "safe-area");
        for t in args {
            match t {
                Tok::Kv(k, v) => {
                    let w = v.word().unwrap_or("");
                    let tokv = if w.contains('.') { var(w) } else { String::new() };
                    match (k.as_str(), w) {
                        ("gap", _) => write!(c, "gap:{tokv};").ok(),
                        ("pad", _) => write!(c, "padding:{tokv};").ok(),
                        ("padx", _) => write!(c, "padding-inline:{tokv};").ok(),
                        ("pady", _) => write!(c, "padding-block:{tokv};").ok(),
                        ("radius", _) => write!(c, "border-radius:{tokv};overflow:hidden;").ok(),
                        ("w", "fill") => write!(c, "width:100%;align-self:stretch;").ok(),
                        ("w", "hug") => write!(c, "width:auto;align-self:{};", if column { "auto" } else { "flex-start" }).ok(),
                        ("w", _) => write!(c, "width:{tokv};").ok(),
                        ("h", "fill") => write!(c, "flex:1 1 auto;min-height:100%;").ok(),
                        ("h", "screen") => write!(c, "min-height:100dvh;").ok(),
                        ("h", _) => write!(c, "height:{tokv};flex:none;").ok(),
                        // text keeps its alignment: maxw sets the measure; containers center
                        ("maxw", _) if kind == "text" => write!(c, "max-width:{tokv};").ok(),
                        ("maxw", _) => write!(c, "max-width:{tokv};width:100%;margin-inline:auto;").ok(),
                        ("minh", _) => write!(c, "min-height:{tokv};").ok(),
                        ("size", _) => write!(c, "width:{tokv};height:{tokv};").ok(),
                        ("bg", _) => write!(c, "background:{tokv};").ok(),
                        ("fg", _) => write!(c, "color:{tokv};").ok(),
                        ("border", _) => write!(c, "border:1px solid {tokv};").ok(),
                        ("shadow", _) => write!(c, "box-shadow:{tokv};").ok(),
                        ("type", _) => write!(c, "font:{tokv};letter-spacing:var({}-letter-spacing,normal);", css_var(w)).ok(),
                        ("align", a) => write!(
                            c,
                            "align-items:{};",
                            match a {
                                "start" => "flex-start",
                                "end" => "flex-end",
                                x => x,
                            }
                        )
                        .ok(),
                        ("justify", j) => write!(
                            c,
                            "justify-content:{};",
                            match j {
                                "start" => "flex-start",
                                "end" => "flex-end",
                                "between" => "space-between",
                                "around" => "space-around",
                                x => x,
                            }
                        )
                        .ok(),
                        ("cols", n) => write!(c, "grid-template-columns:repeat({n},minmax(0,1fr));").ok(),
                        ("maxh", _) => write!(c, "max-height:{tokv};").ok(),
                        ("minw", _) => write!(c, "min-width:{tokv};").ok(),
                        ("inset", _) => write!(c, "position:absolute;inset:{tokv};").ok(),
                        ("top", _) | ("bottom", _) | ("left", _) | ("right", _) => write!(c, "position:absolute;{k}:{tokv};").ok(),
                        ("z", z) => write!(c, "z-index:{z};").ok(),
                        ("glass", _) => write!(c, "backdrop-filter:blur({tokv}) saturate(1.4);-webkit-backdrop-filter:blur({tokv}) saturate(1.4);").ok(),
                        ("enter", _) => write!(c, "animation:dh-{} {tokv} both;", enter_preset(self.d, w)).ok(),
                        ("place", p) => write!(c, "position:absolute;{}", place_css(p)).ok(),
                        ("ratio", r) => write!(c, "aspect-ratio:{};", r.replace(':', "/")).ok(),
                        _ => None,
                    };
                }
                Tok::Word(w) if w.contains('.') => match self.d.token_type(w).as_deref() {
                    Some("typography") => {
                        let _ = write!(c, "font:{};letter-spacing:var({}-letter-spacing,normal);", var(w), css_var(w));
                    }
                    Some("color") => {
                        let _ = write!(c, "color:{};", var(w));
                    }
                    Some("dimension") if kind == "icon" => {
                        let _ = write!(c, "width:{0};height:{0};", var(w));
                    }
                    Some("shadow") => {
                        let _ = write!(c, "box-shadow:{};", var(w));
                    }
                    _ => {}
                },
                Tok::Word(w) => match w.as_str() {
                    "wrap" => c.push_str("flex-wrap:wrap;"),
                    "grow" => c.push_str("flex:1 1 0;min-width:0;"),
                    "hide" => c.push_str("display:none;"),
                    "show" => c.push_str("display:revert;"),
                    "sticky" => c.push_str("position:sticky;top:0;z-index:2;"),
                    "clip" => c.push_str("overflow:hidden;"),
                    "layer" => c.push_str("position:absolute;"),
                    "center" => c.push_str("text-align:center;"),
                    "end" => c.push_str("text-align:end;"),
                    _ => {}
                },
                _ => {}
            }
        }
        c
    }

    /// Generate CSS for one component contract once.
    fn component_css(&mut self, name: &str) {
        if self.comp_css.contains_key(name) {
            return;
        }
        let Some(c) = self.d.contracts.get(name) else { return };
        let props: Vec<String> = self.d.contract_props(name).into_iter().flat_map(|(_, v)| v).collect();
        let mut css = String::new();
        let mut rules: Vec<(u8, String, String)> = Vec::new();
        if let Some(map) = c.get("tokens").and_then(|t| t.as_object()) {
            for (k, v) in map {
                let Some(r) = v.as_str().and_then(|s| s.strip_prefix('{')).and_then(|s| s.strip_suffix('}')) else { continue };
                let (key, state) = k.split_once('@').map(|(a, b)| (a, Some(b))).unwrap_or((k.as_str(), None));
                let segs: Vec<&str> = key.split('.').collect();
                let (variant, part, prop) = match segs.as_slice() {
                    [p, pr] => (None, *p, *pr),
                    [v, p, pr] => (Some(*v), *p, *pr),
                    _ => continue,
                };
                let mut sel = format!(".c-{name}");
                if let Some(v) = variant {
                    if props.iter().any(|x| x == v) {
                        let _ = write!(sel, "[data-p~=\"{v}\"]");
                    }
                }
                if let Some(st) = state {
                    sel.push_str(&match st {
                        "hover" => ":hover".to_string(),
                        "focus-visible" => ":focus-visible".to_string(),
                        "active" => ":active".to_string(),
                        "disabled" => "[aria-disabled=\"true\"]".to_string(),
                        s => format!("[data-s~=\"{s}\"]"),
                    });
                }
                let target = match part {
                    "root" => sel,
                    // icons follow the label colour
                    "label" if matches!(prop, "fg" | "color") => format!("{sel} .p-label,{sel} .p-icon"),
                    _ => format!("{sel} .p-{part}"),
                };
                let val = var(r);
                let decl = match prop {
                    "bg" => format!("background:{val};"),
                    "fg" | "color" | "icon-color" => format!("color:{val};"),
                    "border" => format!("border:1px solid {val};"),
                    "outline" => format!("outline:1px solid {val};"),
                    "radius" => format!("border-radius:{val};"),
                    "padding" => format!("padding:{val};"),
                    "padding-x" => format!("padding-inline:{val};"),
                    "padding-y" => format!("padding-block:{val};"),
                    "gap" => format!("gap:{val};"),
                    "height" => format!("min-height:max({val},var(--dh-min,0px));"),
                    "width" => format!("width:{val};"),
                    "size" => format!("width:{val};height:{val};"),
                    "border-width" => format!("border-width:{val};"),
                    "shadow" => format!("box-shadow:{val};"),
                    "type" => format!("font:{val};letter-spacing:var({}-letter-spacing,normal);", css_var(r)),
                    "duration" => format!("transition-duration:{val};"),
                    _ => continue,
                };
                let rank = u8::from(variant.is_some()) * 2 + u8::from(state.is_some());
                rules.push((rank, target, decl));
            }
        }
        rules.sort_by_key(|r| r.0);
        for (_, sel, decl) in rules {
            let _ = writeln!(css, "{sel}{{{decl}}}");
        }
        if let Some(f) = c.pointer("/a11y/focusRing").and_then(|v| v.as_str()).and_then(|s| s.strip_prefix('{')).and_then(|s| s.strip_suffix('}')) {
            let _ = writeln!(css, ".c-{name}:focus-visible,.c-{name} :focus-visible{{outline:2px solid {};outline-offset:2px;}}", var(f));
        }
        if let Some(m) = c.pointer("/a11y/minTarget").and_then(|v| v.as_u64()) {
            let _ = writeln!(css, ".c-{name}{{min-height:max({m}px,var(--dh-min,0px));}}");
        }
        self.comp_css.insert(name.to_string(), css);
    }

    fn component(&mut self, i: usize, n: &Node, args: &[Tok], row: &Value, attrs: &str) -> String {
        self.component_css(&n.kind);
        let name = n.kind.clone();
        let contract = self.d.contracts.get(&name).cloned().unwrap_or(Value::Null);
        let role = contract.pointer("/a11y/role").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let parts = self.d.contract_list(&name, "anatomy");
        let cstates = self.d.contract_list(&name, "states");
        let props = self.d.contract_props(&name);
        let mut pvals: Vec<String> = Vec::new();
        let mut states: Vec<String> = Vec::new();
        let mut content: BTreeMap<String, String> = BTreeMap::new();
        let mut label: Option<String> = None;
        let mut icon: Option<String> = None;
        let mut placeholder = String::new();
        let mut value = String::new();
        for t in args {
            match t {
                Tok::Word(w) if !w.contains('.') => {
                    if props.iter().any(|(_, vs)| vs.contains(w)) {
                        pvals.push(w.clone());
                    } else if cstates.contains(w) || w == "loading" || w == "disabled" || w == "selected" {
                        states.push(w.clone());
                    }
                }
                Tok::Str(_) | Tok::Bind(_) if label.is_none() => label = self.tok_text(t, row),
                Tok::Kv(k, v) => {
                    if props.iter().any(|(p, _)| p == k) {
                        if let Some(w) = v.word() {
                            pvals.push(w.to_string());
                        }
                    } else if k == "icon" {
                        icon = v.word().map(String::from);
                    } else if k == "placeholder" {
                        placeholder = self.tok_text(v, row).unwrap_or_default();
                    } else if k == "value" && role == "textbox" {
                        value = self.tok_text(v, row).unwrap_or_default();
                    } else if parts.contains(k) || k == "label" {
                        content.insert(k.clone(), self.tok_text(v, row).unwrap_or_default());
                    }
                }
                _ => {}
            }
        }
        // defaults for unset props: first value, or md
        for (_, vs) in &props {
            if !vs.iter().any(|v| pvals.contains(v)) {
                if let Some(v) = if vs.iter().any(|x| x == "md") { Some("md".to_string()) } else { vs.first().cloned() } {
                    pvals.push(v);
                }
            }
        }
        let label_part = parts.iter().find(|p| ["label", "title", "name", "text"].contains(&p.as_str())).cloned().unwrap_or_else(|| "label".into());
        if let Some(l) = label {
            content.entry(label_part.clone()).or_insert(l);
        }
        let trailing = ["amount", "value", "trailing", "badge", "status", "count"];
        let secondary = ["meta", "description", "hint", "subtitle", "detail", "kind"];
        let mut inner = String::new();
        let textbox = role == "textbox";
        if let Some(ic) = &icon {
            inner.push_str(&format!("<span class=\"p-icon\">{}</span>", self.icon_svg(ic)));
        }
        let mut stack = String::new();
        let mut tail = String::new();
        for p in parts.iter().filter(|p| p.as_str() != "root" && p.as_str() != "icon") {
            if textbox && (p == "field" || p == "input") {
                let lbl = content.get(&label_part).cloned().unwrap_or_default();
                let val = if value.is_empty() { String::new() } else { format!(" value=\"{}\"", esc(&value)) };
                stack.push_str(&format!(
                    "<input class=\"p-{p}\" placeholder=\"{}\"{val} aria-label=\"{}\" data-dh-part=\"{p}\">",
                    esc(&placeholder),
                    esc(&lbl)
                ));
                continue;
            }
            let Some(text) = content.get(p) else { continue };
            let el = format!("<span class=\"p-{p}\" data-dh-part=\"{p}\">{}</span>", esc(text));
            if trailing.contains(&p.as_str()) {
                tail.push_str(&el);
            } else {
                stack.push_str(&el);
            }
        }
        let grouped = !textbox && parts.iter().any(|p| secondary.contains(&p.as_str())) && !stack.is_empty();
        if grouped {
            inner.push_str(&format!("<span class=\"dh-col\">{stack}</span>"));
        } else {
            inner.push_str(&stack);
        }
        if !tail.is_empty() {
            inner.push_str(&format!("<span class=\"dh-tail\">{tail}</span>"));
        }
        if states.iter().any(|s| s == "loading") {
            inner.push_str("<span class=\"dh-spinner\" aria-hidden=\"true\"></span>");
        }
        let primary = pvals.iter().any(|v| v == "primary");
        let common = format!(
            "class=\"c-{name} dh-c dh-role-{role} n{i}\" data-dh=\"{}\" data-dh-kind=\"{name}\" data-p=\"{}\" data-s=\"{}\"{}{}{attrs}",
            esc(&self.path(i, row)),
            pvals.join(" "),
            states.join(" "),
            if primary { " data-dh-primary" } else { "" },
            if states.iter().any(|s| s == "loading") { " aria-busy=\"true\"" } else { "" },
        );
        match role.as_str() {
            "button" => format!("<button type=\"button\" {common}>{inner}</button>"),
            "link" => format!("<a href=\"#\" {common}>{inner}</a>"),
            "textbox" => format!("<label {common}>{inner}</label>"),
            "" => format!("<div {common}>{inner}</div>"),
            r => format!("<div role=\"{r}\" tabindex=\"0\" {common}>{inner}</div>"),
        }
    }

    fn path(&self, i: usize, row: &Value) -> String {
        let _ = row;
        format!("{}#{}", self.s.id, self.s.nodes[i].path)
    }

    fn visible(&self, i: usize) -> bool {
        self.s.nodes[i].conds.iter().all(|c| cond_ok(c, self.o))
    }

    fn node(&mut self, i: usize, row: &Value, row_ix: Option<usize>) -> String {
        if !self.visible(i) {
            return String::new();
        }
        let n = self.s.nodes[i].clone();
        let args = self.args[i].clone();
        let handlers = !n.handlers.is_empty();
        let mut attrs = String::new();
        if handlers {
            attrs.push_str(" data-dh-on");
        }
        if let Some(r) = row_ix {
            let _ = write!(attrs, " data-dh-row=\"{r}\"");
        }
        // breakpoint-only nodes start hidden
        if n.conds.iter().any(|c| breakpoint(c).is_some()) {
            attrs.push_str(" data-dh-bp");
        }
        let decl = self.decls(&n.kind, &args);
        if !decl.is_empty() {
            let rule = format!("[data-dh-screen=\"{}\"] .n{i}{{{decl}}}\n", self.s.id);
            if !self.css.contains(&rule) {
                self.css.push_str(&rule);
            }
        }
        if !is_primitive(&n.kind) {
            return self.component(i, &n, &args, row, &attrs);
        }
        let dh = format!("data-dh=\"{}\" data-dh-kind=\"{}\"{attrs}", esc(&self.path(i, row)), n.kind);
        let cls = format!("dh-{} n{i}", n.kind);
        let kids = |cx: &mut Self, row: &Value| -> String { n.children.iter().map(|&c| cx.node(c, row, None)).collect() };
        let text = n.args.iter().find(|t| matches!(t, Tok::Str(_) | Tok::Bind(_))).and_then(|t| self.tok_text(t, row)).unwrap_or_default();
        match n.kind.as_str() {
            "text" => {
                let tag = match n.attr_word("as") {
                    Some(h @ ("h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "strong" | "code")) => h.to_string(),
                    Some("caption") => "small".into(),
                    Some("label") => "span".into(),
                    _ => "p".into(),
                };
                format!("<{tag} class=\"{cls}\" {dh}>{}</{tag}>", esc(&text))
            }
            "icon" => {
                let name = n.words().find(|w| !w.contains('.')).or_else(|| n.attr_word("name")).unwrap_or("").to_string();
                format!("<span class=\"{cls}\" {dh}>{}</span>", self.icon_svg(&name))
            }
            "media" => {
                let alt = n.attr("alt").and_then(|t| self.tok_text(t, row)).unwrap_or_default();
                let fit = n.attr_word("fit").unwrap_or("cover");
                match n.attr("src").and_then(|t| self.tok_text(t, row)).filter(|s| !s.is_empty()) {
                    Some(src) => {
                        // SVG assets are inlined so a rendered page stands alone (review app, screenshots, CI)
                        let url = match self.d.files.get(&format!("design/{src}")) {
                            _ if src.starts_with("https://") => src,
                            Some(svg) if src.ends_with(".svg") && !svg.is_empty() => format!("data:image/svg+xml,{}", pct(svg)),
                            _ => format!("{}{src}", self.o.assets),
                        };
                        format!("<img class=\"{cls}\" src=\"{}\" alt=\"{}\" style=\"object-fit:{fit}\" {dh}>", esc(&url), esc(&alt))
                    }
                    None => format!("<div class=\"{cls}\" role=\"img\" aria-label=\"{}\" {dh}></div>", esc(&alt)),
                }
            }
            "divider" => format!("<hr class=\"{cls}\" {dh}>"),
            "spacer" => format!("<div class=\"{cls}\" {dh}></div>"),
            "slot" => format!("<div class=\"{cls}\" {dh}>{}</div>", esc(&n.words().next().unwrap_or("slot").to_string())),
            "link" => format!("<a href=\"#\" class=\"{cls}\" {dh}>{}{}</a>", esc(&text), kids(self, row)),
            "list" => {
                let each = n.attr_word("each").map(String::from);
                let max = n.attr_word("max").and_then(|m| m.parse::<usize>().ok()).unwrap_or(usize::MAX);
                let mut inner = String::new();
                match each.and_then(|f| self.data.get(&f).and_then(|v| v.as_array()).cloned()) {
                    Some(rows) => {
                        for (ri, r) in rows.iter().take(max).enumerate() {
                            for &c in &n.children {
                                let html = self.node(c, r, Some(ri));
                                inner.push_str(&format!("<div role=\"listitem\" class=\"dh-li\">{html}</div>"));
                            }
                        }
                    }
                    None => {
                        for &c in &n.children {
                            let html = self.node(c, row, None);
                            if !html.is_empty() {
                                inner.push_str(&format!("<div role=\"listitem\" class=\"dh-li\">{html}</div>"));
                            }
                        }
                    }
                }
                format!("<div role=\"list\" class=\"{cls}\" {dh}>{inner}</div>")
            }
            "nav-bar" => {
                let title = n.attr("title").and_then(|t| self.tok_text(t, row)).unwrap_or(text);
                let large = n.attr_word("style") == Some("large") || n.has_word("large");
                let back = if n.has_word("back") {
                    let icon = if self.d.icons.contains("arrow-left") { self.icon_svg("arrow-left") } else { "&#8249;".into() };
                    format!(
                        "<button type=\"button\" class=\"dh-back\" aria-label=\"Back\" data-dh=\"{}\"{}>{icon}</button>",
                        esc(&format!("{}#{}/back", self.s.id, n.path)),
                        if handlers { " data-dh-on" } else { "" }
                    )
                } else {
                    String::new()
                };
                let trailing = kids(self, row);
                if large && self.o.platform != "android" {
                    format!("<header class=\"{cls} dh-large\" {dh}><div class=\"dh-bar\">{back}<span class=\"dh-spacer\"></span>{trailing}</div><h1 class=\"dh-title\">{}</h1></header>", esc(&title))
                } else {
                    format!("<header class=\"{cls}\" {dh}><div class=\"dh-bar\">{back}<h1 class=\"dh-title\">{}</h1><span class=\"dh-spacer\"></span>{trailing}</div></header>", esc(&title))
                }
            }
            "tab-bar" => format!("<nav class=\"{cls}\" {dh}>{}</nav>", kids(self, row)),
            "tab" => {
                let icon = n.attr_word("icon").map(|i| self.icon_svg(i)).unwrap_or_default();
                let sel = n.has_word("selected");
                format!(
                    "<a href=\"#\" class=\"{cls}\"{} {dh}>{icon}<span>{}</span></a>",
                    if sel { " aria-current=\"page\" data-dh-accent" } else { "" },
                    esc(&text)
                )
            }
            "use" => format!("<div class=\"{cls}\" {dh}>{}</div>", kids(self, row)),
            "scroll" => format!("<div class=\"{cls}\" data-dir=\"{}\" {dh}>{}</div>", n.attr_word("dir").unwrap_or("y"), kids(self, row)),
            _ if n.has_word("marquee") => {
                let inner = kids(self, row);
                format!(
                    "<div class=\"{cls} dh-marquee\" {dh}><div class=\"dh-track\">{inner}<div class=\"dh-dup\" aria-hidden=\"true\">{inner}</div></div></div>"
                )
            }
            _ => format!("<div class=\"{cls}\" {dh}>{}</div>", kids(self, row)),
        }
    }
}

/// Effective args per node: base args, then matching state and platform overrides.
fn effective_args(s: &Screen, o: &Opts, d: &Design) -> Vec<Vec<Tok>> {
    let mut args: Vec<Vec<Tok>> = s.nodes.iter().map(|n| n.args.clone()).collect();
    for ov in &s.overrides {
        let non_bp: Vec<&String> = ov.conds.iter().filter(|c| breakpoint(c).is_none()).collect();
        if non_bp.is_empty() || !non_bp.iter().all(|c| cond_ok(c, o)) {
            continue;
        }
        if ov.conds.iter().any(|c| breakpoint(c).is_some()) {
            continue; // handled as media CSS
        }
        if let Some(i) = s.resolve(&ov.target) {
            crate::ops::merge_args(d, &s.nodes[i].kind, &mut args[i], &ov.args);
        }
    }
    args
}

fn media_css(cx: &Cx) -> String {
    let mut out = String::new();
    let mut by_bp: BTreeMap<u32, String> = BTreeMap::new();
    for ov in &cx.s.overrides {
        let Some(w) = ov.conds.iter().find_map(|c| breakpoint(c)) else { continue };
        if !ov.conds.iter().filter(|c| breakpoint(c).is_none()).all(|c| cond_ok(c, cx.o)) {
            continue;
        }
        let Some(i) = cx.s.resolve(&ov.target) else { continue };
        let decl = cx.decls(&cx.s.nodes[i].kind, &ov.args);
        if !decl.is_empty() {
            let _ = writeln!(by_bp.entry(w).or_default(), ".dh-screen .n{i}{{{decl}}}");
        }
    }
    for (i, n) in cx.s.nodes.iter().enumerate() {
        if let Some(w) = n.conds.iter().find_map(|c| breakpoint(c)) {
            let _ = writeln!(by_bp.entry(w).or_default(), ".dh-screen .n{i}[data-dh-bp]{{display:revert;}}");
        }
    }
    for (w, css) in by_bp {
        let _ = write!(out, "@media (min-width:{w}px){{\n{css}}}\n");
    }
    out
}

/// Render one screen in one state as an HTML fragment plus its CSS.
pub fn fragment(d: &Design, id: &str, o: &Opts) -> Result<(String, String), String> {
    let s = d.expanded(id).ok_or(format!("no screen {id}"))?;
    let data = d.data(&s, &o.state);
    let args = effective_args(&s, o, d);
    let mut cx = Cx { d, s: &s, o, css: String::new(), comp_css: BTreeMap::new(), data: data.clone(), args };
    let mut body = String::new();
    for &r in &s.roots.clone() {
        body.push_str(&cx.node(r, &data, None));
    }
    let mut css = String::new();
    for c in cx.comp_css.values() {
        css.push_str(c);
    }
    css.push_str(&cx.css);
    css.push_str(&media_css(&cx).replace(".dh-screen .n", &format!("[data-dh-screen=\"{id}\"] .n")));
    let overlay = s.overlay();
    let html = format!(
        "<div class=\"dh-screen{}\" data-dh-screen=\"{}\" data-dh-state=\"{}\"{} data-fidelity=\"{}\">{body}</div>",
        if overlay.is_some() { " dh-overlay" } else { "" },
        esc(id),
        esc(&o.state),
        overlay.map(|k| format!(" data-overlay=\"{k}\"")).unwrap_or_default(),
        s.fidelity()
    );
    Ok((html, css))
}

fn page_defaults(d: &Design) -> String {
    let bg = pick(d, "color", &["surface.default", "surface.page", "canvas", "bg.default", "background"]);
    let fg = pick(d, "color", &["text.default", "ink", "fg.default", "text"]);
    let font = pick(d, "typography", &["body.md", "body", "body.default", "text.body"]);
    let border = pick(d, "color", &["border.default", "line", "border"]);
    let accent = pick(d, "color", &["action.primary", "accent", "primary"]);
    let raised = pick(d, "color", &["surface.raised", "panel", "surface.alt"]);
    let muted = pick(d, "color", &["text.muted", "muted", "text.secondary", "fg.muted"]);
    let mut c = String::from(":root{");
    if let Some(m) = muted {
        let _ = write!(c, "--dh-muted:{};", var(&m));
    }
    if let Some(b) = bg {
        let _ = write!(c, "--dh-bg:{};", var(&b));
    }
    if let Some(f) = fg {
        let _ = write!(c, "--dh-fg:{};", var(&f));
    }
    if let Some(f) = font {
        let _ = write!(c, "--dh-font:{};", var(&f));
    }
    if let Some(b) = border {
        let _ = write!(c, "--dh-line:{};", var(&b));
    }
    if let Some(a) = accent {
        let _ = write!(c, "--dh-accent:{};", var(&a));
    }
    if let Some(r) = raised {
        let _ = write!(c, "--dh-raised:{};", var(&r));
    }
    c.push_str("}\n");
    c
}

fn doc(d: &Design, o: &Opts, title: &str, css: &str, body: &str, extra_head: &str) -> String {
    let native = o.platform != "web";
    let frame_open = if native && o.frame {
        format!(
            "<div class=\"dh-device\" data-platform=\"{0}\"><div class=\"dh-status\" aria-hidden=\"true\"><span>9:41</span><span class=\"dh-notch\"></span><span class=\"dh-sys\"></span></div><div class=\"dh-viewport\">",
            o.platform
        )
    } else {
        String::from("<div class=\"dh-viewport\">")
    };
    let frame_close = if native && o.frame { "</div><div class=\"dh-home\" aria-hidden=\"true\"></div></div>" } else { "</div>" };
    format!(
        "<!doctype html><html lang=\"en\" data-theme=\"{}\" data-platform=\"{}\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><title>{}</title><style>{}</style><style>{}{}{}</style>{extra_head}</head><body>{frame_open}{body}{frame_close}</body></html>",
        esc(&o.theme),
        esc(&o.platform),
        esc(title),
        o.tokens_css,
        BASE_CSS,
        page_defaults(d),
        css
    )
}

/// A full static HTML document for one screen and state.
pub fn render(d: &Design, id: &str, o: &Opts) -> Result<String, String> {
    let (html, css) = fragment(d, id, o)?;
    let s = d.screen_or_pattern(id).ok_or("no screen")?;
    if s.overlay().is_some() {
        // overlays render over a dimmed blank page so they read in context
        let body = format!("<div class=\"dh-scrim\"></div>{html}");
        return Ok(doc(d, o, &s.title(), &css, &body, ""));
    }
    Ok(doc(d, o, &s.title(), &css, &html, ""))
}

fn handler_json(h: &Handler, node: &str) -> Value {
    json!({
        "node": node,
        "event": h.event,
        "arg": h.event_arg,
        "verb": h.verb,
        "target": h.target,
        "with": h.with(),
    })
}

/// Motion presets for transition tokens used by handlers.
fn motion_json(d: &Design) -> Value {
    let mut m = serde_json::Map::new();
    for (n, t) in &d.tokens {
        if d.token_type(n).as_deref() == Some("transition") {
            let ext = t.ext.clone().unwrap_or(Value::Null);
            m.insert(n.clone(), json!({ "var": css_var(n), "preset": ext.get("preset"), "reduced": ext.get("reduced") }));
        }
    }
    Value::Object(m)
}

/// A clickable prototype: every screen and state reachable from `start`, as templates, with the player.
pub fn prototype(d: &Design, start: &str, o: &Opts) -> Result<String, String> {
    let ids = crate::interact::flow_screens(d, start);
    let mut overlays: Vec<String> = Vec::new();
    for e in crate::interact::edges(d) {
        if ids.contains(&e.from) && d.screens.get(&e.to).is_some_and(|s| s.overlay().is_some()) && !overlays.contains(&e.to) {
            overlays.push(e.to.clone());
        }
    }
    let mut templates = String::new();
    let mut css = String::new();
    let mut handlers = serde_json::Map::new();
    let mut states = serde_json::Map::new();
    for id in ids.iter().chain(overlays.iter()) {
        let s = d.expanded(id).ok_or(format!("no screen {id}"))?;
        let mut hs = Vec::new();
        for (n, h) in s.all_handlers() {
            let node = match n {
                Some(i) => {
                    let base = format!("{id}#{}", s.nodes[i].path);
                    if s.nodes[i].kind == "nav-bar" && h.event == "click" {
                        format!("{base}/back")
                    } else {
                        base
                    }
                }
                None => String::new(),
            };
            hs.push(handler_json(h, &node));
        }
        handlers.insert(id.clone(), Value::Array(hs));
        states.insert(id.clone(), json!(s.all_states()));
        for st in s.all_states() {
            let so = Opts { state: st.clone(), ..o.clone() };
            let (html, c) = fragment(d, id, &so)?;
            if !css.contains(&c) {
                css.push_str(&c);
            }
            let _ = write!(templates, "<template data-screen=\"{}\" data-state=\"{}\">{html}</template>", esc(id), esc(&st));
        }
    }
    let meta = json!({ "start": start, "handlers": handlers, "states": states, "motion": motion_json(d), "overlays": overlays });
    let player = match o.player.as_deref() {
        Some("inline") | None => format!("<script>{PLAYER_JS}</script>"),
        Some(url) => format!("<script src=\"{}\" defer></script>", esc(url)),
    };
    let head = format!("<script type=\"application/json\" id=\"dh-proto\">{}</script>", serde_json::to_string(&meta).unwrap_or_default().replace("</", "<\\/"));
    // the player runs after the stage exists
    let body = format!("{templates}<div id=\"dh-stage\" class=\"dh-stage\"></div><div id=\"dh-layer\" class=\"dh-layer\"></div>{player}");
    Ok(doc(d, o, &format!("Prototype: {start}"), &css, &body, &head))
}
