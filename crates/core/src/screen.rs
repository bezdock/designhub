//! Screen files: parser and tree.
//!
//! ```text
//! screen inbox route=/app platform=web,ios
//!   states default empty loading
//!   data fixtures/inbox.json
//!   status in_review by=agent
//!
//! #main stack gap=space.6
//!   #header row justify=between
//!     text type.title "Inbox"
//!   @empty text "Nothing to review"
//! @md #main pad=space.12
//! ```

use crate::lex::{lex, Tok};

pub const PRIMITIVES: &[&str] = &[
    "shell",
    "stack",
    "row",
    "grid",
    "frame",
    "scroll",
    "text",
    "media",
    "icon",
    "slot",
    "list",
    "spacer",
    "divider",
    "use",
    "safe-area",
    "nav-bar",
    "tab-bar",
    "tab",
    "link",
];
pub const BREAKPOINTS: &[(&str, u32)] = &[("md", 768), ("lg", 1280), ("xl", 1600)];
pub const PLATFORMS: &[&str] = &["web", "ios", "android"];
pub const OVERLAYS: &[&str] = &["sheet", "dialog", "popover", "toast", "action-sheet"];
pub const META: &[&str] = &["states", "data", "status", "goal"];

pub fn is_primitive(k: &str) -> bool {
    PRIMITIVES.contains(&k)
}
pub fn breakpoint(c: &str) -> Option<u32> {
    BREAKPOINTS.iter().find(|(n, _)| *n == c).map(|(_, w)| *w)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Diag {
    /// 1-based line, 0 for the whole file
    pub line: usize,
    pub rule: &'static str,
    pub msg: String,
    pub warn: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Handler {
    pub event: String,
    pub event_arg: Option<String>,
    pub verb: String,
    pub target: Option<String>,
    pub attrs: Vec<(String, Tok)>,
    /// 0-based source line
    pub line: usize,
    pub comment: Option<String>,
}

impl Handler {
    pub fn attr(&self, k: &str) -> Option<&Tok> {
        self.attrs.iter().find(|(a, _)| a == k).map(|(_, v)| v)
    }
    pub fn with(&self) -> Option<&str> {
        self.attr("with").and_then(|t| t.word())
    }
    /// `click`, `key esc`
    pub fn event_label(&self) -> String {
        match &self.event_arg {
            Some(a) => format!("{} {a}", self.event),
            None => self.event.clone(),
        }
    }
    /// `go detail with=motion.push`
    pub fn action_label(&self) -> String {
        let mut s = self.verb.clone();
        if let Some(t) = &self.target {
            s.push(' ');
            s.push_str(t);
        }
        for (k, v) in &self.attrs {
            s.push_str(&format!(" {k}={v}"));
        }
        s
    }
}

#[derive(Debug, Clone, Default)]
pub struct Node {
    pub id: String,
    pub explicit: bool,
    pub path: String,
    pub kind: String,
    pub args: Vec<Tok>,
    /// conditions: the node exists only when all hold (states, breakpoints, platforms)
    pub conds: Vec<String>,
    pub parent: Option<usize>,
    pub children: Vec<usize>,
    pub handlers: Vec<Handler>,
    /// 0-based first and last source line of this node and its subtree
    pub line: usize,
    pub end_line: usize,
    pub depth: usize,
    pub comment: Option<String>,
    /// set on nodes copied in from a pattern
    pub from_pattern: Option<String>,
}

impl Node {
    pub fn attr(&self, k: &str) -> Option<&Tok> {
        self.args.iter().find_map(|t| match t {
            Tok::Kv(a, v) if a == k => Some(v.as_ref()),
            _ => None,
        })
    }
    pub fn attr_word(&self, k: &str) -> Option<&str> {
        self.attr(k).and_then(|t| t.word())
    }
    pub fn words(&self) -> impl Iterator<Item = &str> {
        self.args.iter().filter_map(|t| t.word())
    }
    pub fn strs(&self) -> impl Iterator<Item = &str> {
        self.args.iter().filter_map(|t| if let Tok::Str(s) = t { Some(s.as_str()) } else { None })
    }
    pub fn text(&self) -> Option<&str> {
        self.strs().next()
    }
    pub fn binds(&self) -> impl Iterator<Item = &str> {
        self.args.iter().filter_map(|t| if let Tok::Bind(s) = t { Some(s.as_str()) } else { None })
    }
    pub fn has_word(&self, w: &str) -> bool {
        self.words().any(|x| x == w)
    }
}

#[derive(Debug, Clone, Default)]
pub struct Override {
    pub conds: Vec<String>,
    pub target: String,
    pub args: Vec<Tok>,
    pub line: usize,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Screen {
    /// "screen" or "pattern"
    pub kind: String,
    pub id: String,
    pub head: Vec<Tok>,
    pub states: Vec<String>,
    pub data: Option<String>,
    pub status: String,
    pub by: String,
    pub note: Option<String>,
    pub goal: Option<String>,
    pub nodes: Vec<Node>,
    pub roots: Vec<usize>,
    pub handlers: Vec<Handler>,
    pub overrides: Vec<Override>,
    pub diags: Vec<Diag>,
    pub source: String,
    /// 0-based line of each meta keyword (states, data, status, goal)
    pub meta_lines: Vec<(String, usize)>,
    pub header_line: usize,
}

impl Screen {
    pub fn head_attr(&self, k: &str) -> Option<&Tok> {
        self.head.iter().find_map(|t| match t {
            Tok::Kv(a, v) if a == k => Some(v.as_ref()),
            _ => None,
        })
    }
    pub fn head_word(&self, k: &str) -> Option<String> {
        self.head_attr(k).map(|t| match t {
            Tok::Word(w) | Tok::Str(w) => w.clone(),
            other => other.to_string(),
        })
    }
    pub fn has_flag(&self, w: &str) -> bool {
        self.head.iter().any(|t| t.word() == Some(w))
    }
    /// overlay kind for `screen actions kind=sheet`
    pub fn overlay(&self) -> Option<String> {
        self.head_word("kind").filter(|k| OVERLAYS.contains(&k.as_str()))
    }
    pub fn platforms(&self) -> Vec<String> {
        match self.head_word("platform") {
            Some(p) => p.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
            None => vec!["web".into()],
        }
    }
    pub fn is_native(&self) -> bool {
        self.platforms().iter().any(|p| p != "web")
    }
    /// `inbox.b` is variant b of `inbox`: an alternative proposal; picking one in review replaces the base.
    pub fn variant_of(&self) -> Option<(String, String)> {
        let (base, v) = self.id.rsplit_once('.')?;
        Some((base.to_string(), v.to_string()))
    }
    pub fn fidelity(&self) -> String {
        self.head_word("fidelity").unwrap_or_else(|| "final".into())
    }
    pub fn route(&self) -> Option<String> {
        self.head_word("route")
    }
    pub fn impl_path(&self) -> Option<String> {
        self.head_word("impl")
    }
    pub fn title(&self) -> String {
        self.head_word("title").unwrap_or_else(|| self.id.clone())
    }
    pub fn all_states(&self) -> Vec<String> {
        if self.states.is_empty() {
            vec!["default".into()]
        } else {
            self.states.clone()
        }
    }

    /// Resolve `#id`, `#id/child`, `path/to/node`, or a unique local id.
    pub fn resolve(&self, r: &str) -> Option<usize> {
        let r = r.trim();
        let (start, rest): (Option<usize>, &str) = if let Some(s) = r.strip_prefix('#') {
            let (head, rest) = s.split_once('/').unwrap_or((s, ""));
            let found = self.nodes.iter().position(|n| n.explicit && n.id == head).or_else(|| {
                let m: Vec<usize> = (0..self.nodes.len()).filter(|&i| self.nodes[i].id == head).collect();
                if m.len() == 1 {
                    Some(m[0])
                } else {
                    None
                }
            });
            (Some(found?), rest)
        } else {
            (None, r)
        };
        let mut cur = start;
        for seg in rest.split('/').filter(|s| !s.is_empty()) {
            let list = match cur {
                Some(i) => &self.nodes[i].children,
                None => &self.roots,
            };
            cur = Some(*list.iter().find(|&&c| self.nodes[c].id == seg).or_else(|| {
                // numeric index: list/0
                seg.parse::<usize>().ok().and_then(|n| list.get(n))
            })?);
        }
        cur
    }

    /// Node ref for messages: `#id` when explicit, else the path.
    pub fn node_ref(&self, i: usize) -> String {
        let n = &self.nodes[i];
        if n.explicit {
            format!("#{}", n.id)
        } else {
            n.path.clone()
        }
    }

    pub fn walk(&self) -> Vec<usize> {
        let mut out = Vec::with_capacity(self.nodes.len());
        fn rec(s: &Screen, i: usize, out: &mut Vec<usize>) {
            out.push(i);
            for &c in &s.nodes[i].children {
                rec(s, c, out);
            }
        }
        for &r in &self.roots {
            rec(self, r, &mut out);
        }
        out
    }

    pub fn all_handlers(&self) -> Vec<(Option<usize>, &Handler)> {
        let mut v: Vec<(Option<usize>, &Handler)> = self.handlers.iter().map(|h| (None, h)).collect();
        for i in self.walk() {
            for h in &self.nodes[i].handlers {
                v.push((Some(i), h));
            }
        }
        v
    }

    pub fn errors(&self) -> impl Iterator<Item = &Diag> {
        self.diags.iter().filter(|d| !d.warn)
    }
}

fn err(diags: &mut Vec<Diag>, line: usize, rule: &'static str, msg: impl Into<String>) {
    diags.push(Diag { line: line + 1, rule, msg: msg.into(), warn: false });
}

fn parse_handler(toks: &[Tok], line: usize, comment: Option<String>, diags: &mut Vec<Diag>) -> Option<Handler> {
    // on <event> [arg] -> <verb> [target] [attrs]
    let arrow = toks.iter().position(|t| *t == Tok::Arrow);
    let Some(arrow) = arrow else {
        err(diags, line, "syntax", "handler needs ->, like: on click -> go detail");
        return None;
    };
    let ev: Vec<&str> = toks[1..arrow].iter().filter_map(|t| t.word()).collect();
    if ev.is_empty() || ev.len() > 2 || ev.len() != arrow - 1 {
        err(diags, line, "syntax", "handler event is one word, or `key <name>`");
        return None;
    }
    let act = &toks[arrow + 1..];
    let Some(verb) = act.first().and_then(|t| t.word()) else {
        err(diags, line, "syntax", "handler needs an action after ->");
        return None;
    };
    let mut h = Handler { event: ev[0].into(), event_arg: ev.get(1).map(|s| s.to_string()), verb: verb.into(), line, comment, ..Default::default() };
    for t in &act[1..] {
        match t {
            Tok::Kv(k, v) => h.attrs.push((k.clone(), (**v).clone())),
            Tok::Word(w) if h.target.is_none() => h.target = Some(w.clone()),
            Tok::Word(w) if h.verb == "open" && h.target.as_deref().is_some_and(|t| OVERLAYS.contains(&t)) => {
                // open sheet actions -> target "sheet actions"
                h.target = Some(format!("{} {w}", h.target.take().unwrap()));
            }
            Tok::Bind(b) if h.target.is_none() => h.target = Some(format!("{{{b}}}")),
            Tok::Str(s) | Tok::Word(s) | Tok::Bind(s) => {
                if h.verb == "set" {
                    h.attrs.push(("value".into(), Tok::Str(s.clone())));
                } else {
                    err(diags, line, "syntax", format!("unexpected {s} in action"));
                }
            }
            Tok::Arrow => err(diags, line, "syntax", "only one -> per handler"),
        }
    }
    Some(h)
}

/// Parse a screen or pattern file. `is_kind` says whether a word names a component (contracts); primitives are always kinds.
pub fn parse(src: &str, is_kind: &dyn Fn(&str) -> bool) -> Screen {
    let mut s = Screen { source: src.to_string(), status: "draft".into(), by: "agent".into(), ..Default::default() };
    let mut diags = Vec::new();
    let kind_ok = |w: &str| is_primitive(w) || is_kind(w);
    // stack of (level, node index)
    let mut stack: Vec<(usize, usize)> = Vec::new();
    let mut seen_header = false;
    let mut in_meta = true;

    for (ln, raw) in src.lines().enumerate() {
        if raw.trim().is_empty() || raw.trim_start().starts_with("--") {
            continue;
        }
        if raw.contains('\t') {
            err(&mut diags, ln, "indent", "use two spaces, not tabs");
            continue;
        }
        let indent = raw.len() - raw.trim_start().len();
        let lexed = match lex(raw) {
            Ok(l) => l,
            Err(e) => {
                err(&mut diags, ln, "syntax", e);
                continue;
            }
        };
        let toks = lexed.toks;
        if toks.is_empty() {
            continue;
        }
        if !seen_header {
            seen_header = true;
            s.header_line = ln;
            match (toks[0].word(), toks.get(1).and_then(|t| t.word())) {
                (Some(k @ ("screen" | "pattern")), Some(id)) if indent == 0 => {
                    s.kind = k.into();
                    s.id = id.into();
                    s.head = toks[2..].to_vec();
                }
                _ => err(&mut diags, ln, "header", "first line must be `screen <id>` or `pattern <id>`"),
            }
            continue;
        }
        if indent % 2 != 0 {
            err(&mut diags, ln, "indent", "indent in steps of two spaces");
            continue;
        }
        let level = indent / 2;
        let first = toks[0].word().unwrap_or("");
        if in_meta && level >= 1 && META.contains(&first) {
            s.meta_lines.push((first.to_string(), ln));
            let rest = &toks[1..];
            match first {
                "states" => s.states = rest.iter().filter_map(|t| t.word().map(String::from)).collect(),
                "data" => {
                    s.data = rest.first().map(|t| match t {
                        Tok::Word(w) | Tok::Str(w) => w.clone(),
                        o => o.to_string(),
                    })
                }
                "goal" => {
                    s.goal = rest.first().map(|t| match t {
                        Tok::Word(w) | Tok::Str(w) => w.clone(),
                        o => o.to_string(),
                    })
                }
                "status" => {
                    for t in rest {
                        match t {
                            Tok::Word(w) => s.status = w.clone(),
                            Tok::Kv(k, v) if k == "by" => s.by = v.word().unwrap_or_default().to_string(),
                            Tok::Kv(k, v) if k == "note" => s.note = v.word().map(String::from),
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
            continue;
        }
        in_meta = false;
        while stack.last().is_some_and(|&(l, _)| l >= level) {
            stack.pop();
        }
        let parent = stack.last().map(|&(_, i)| i);
        let parent_level = stack.last().map(|&(l, _)| l);
        if level > 0 && parent_level != Some(level - 1) && first != "on" {
            err(&mut diags, ln, "indent", "indented deeper than its parent allows");
            continue;
        }
        // extend end_line of ancestors
        for &(_, a) in &stack {
            s.nodes[a].end_line = ln;
        }

        if first == "on" {
            if level > 0 && parent_level != Some(level - 1) {
                err(&mut diags, ln, "indent", "handler must sit directly under its node");
                continue;
            }
            if let Some(h) = parse_handler(&toks, ln, lexed.comment, &mut diags) {
                match parent {
                    Some(p) => s.nodes[p].handlers.push(h),
                    None => s.handlers.push(h),
                }
            }
            continue;
        }

        // prefix: #id and @conds
        let mut id: Option<String> = None;
        let mut conds = Vec::new();
        let mut k = 0;
        while k < toks.len() {
            match toks[k].word() {
                Some(w) if w.starts_with('#') && id.is_none() => id = Some(w[1..].to_string()),
                Some(w) if w.starts_with('@') && w.len() > 1 => conds.push(w[1..].to_string()),
                _ => break,
            }
            k += 1;
        }
        let head = toks.get(k).and_then(|t| t.word()).filter(|w| kind_ok(w));
        if head.is_none() {
            // override: @cond #ref args
            match (&id, conds.is_empty()) {
                (Some(r), false) => {
                    s.overrides.push(Override { conds, target: format!("#{r}"), args: toks[k..].to_vec(), line: ln, comment: lexed.comment });
                }
                _ => {
                    let what = toks.get(k).map(|t| t.to_string()).unwrap_or_default();
                    err(
                        &mut diags,
                        ln,
                        "kind",
                        if what.is_empty() {
                            "node needs a kind".to_string()
                        } else {
                            format!("unknown kind `{what}`: use a primitive or a component from design/components")
                        },
                    );
                }
            }
            continue;
        }
        let kind = head.unwrap().to_string();
        let args = toks[k + 1..].to_vec();
        let explicit = id.is_some();
        let mut local =
            id.clone().unwrap_or_else(|| if kind == "use" { args.first().and_then(|t| t.word()).unwrap_or("use").to_string() } else { kind.clone() });
        let siblings: Vec<usize> = match parent {
            Some(p) => s.nodes[p].children.clone(),
            None => s.roots.clone(),
        };
        if !explicit {
            let base = local.clone();
            let mut n = 1;
            while siblings.iter().any(|&c| s.nodes[c].id == local) {
                n += 1;
                local = format!("{base}-{n}");
            }
        } else if s.nodes.iter().any(|n| n.explicit && n.id == local) {
            err(&mut diags, ln, "id", format!("#{local} is already used in this file"));
        }
        let path = match parent {
            Some(p) => format!("{}/{}", s.nodes[p].path, local),
            None => local.clone(),
        };
        let idx = s.nodes.len();
        s.nodes.push(Node {
            id: local,
            explicit,
            path,
            kind,
            args,
            conds,
            parent,
            children: vec![],
            handlers: vec![],
            line: ln,
            end_line: ln,
            depth: level,
            comment: lexed.comment,
            from_pattern: None,
        });
        match parent {
            Some(p) => s.nodes[p].children.push(idx),
            None => s.roots.push(idx),
        }
        stack.push((level, idx));
    }
    if !seen_header {
        err(&mut diags, 0, "header", "empty file");
    }
    s.diags = diags;
    s
}

/// Copy pattern nodes under each `use` node. Children of the `use` node with `slot=name` fill the pattern's
/// `slot name` nodes; other children fill the first slot.
pub fn expand(screen: &Screen, patterns: &dyn Fn(&str) -> Option<Screen>) -> Screen {
    let mut out = screen.clone();
    let uses: Vec<usize> = out.walk().into_iter().filter(|&i| out.nodes[i].kind == "use").collect();
    for u in uses {
        let Some(name) = out.nodes[u].words().next().map(String::from) else { continue };
        let Some(p) = patterns(&name) else { continue };
        let fill: Vec<usize> = std::mem::take(&mut out.nodes[u].children);
        // copy pattern nodes
        fn copy(out: &mut Screen, p: &Screen, pi: usize, parent: usize, name: &str, fill: &[usize], used: &mut Vec<usize>) {
            let src = &p.nodes[pi];
            if src.kind == "slot" {
                let slot = src.words().next().or_else(|| src.attr_word("name")).unwrap_or("").to_string();
                let picked: Vec<usize> = fill
                    .iter()
                    .copied()
                    .filter(|&c| !used.contains(&c))
                    .filter(|&c| match out.nodes[c].attr_word("slot") {
                        Some(sn) => sn == slot,
                        None => used.is_empty() || slot.is_empty(),
                    })
                    .collect();
                for c in picked {
                    used.push(c);
                    out.nodes[c].parent = Some(parent);
                    out.nodes[parent].children.push(c);
                }
                return;
            }
            let idx = out.nodes.len();
            let path = format!("{}/{}", out.nodes[parent].path, src.id);
            let mut n = src.clone();
            n.path = path;
            n.parent = Some(parent);
            n.children = vec![];
            n.explicit = false;
            n.from_pattern = Some(name.to_string());
            n.line = out.nodes[parent].line;
            n.end_line = out.nodes[parent].line;
            out.nodes.push(n);
            out.nodes[parent].children.push(idx);
            for &c in &p.nodes[pi].children {
                copy(out, p, c, idx, name, fill, used);
            }
        }
        let mut used = Vec::new();
        for &r in &p.roots {
            copy(&mut out, &p, r, u, &name, &fill, &mut used);
        }
        for c in fill {
            if !used.contains(&c) {
                out.nodes[c].parent = Some(u);
                out.nodes[u].children.push(c);
            }
        }
        // repath moved children
        fn repath(out: &mut Screen, i: usize) {
            let kids = out.nodes[i].children.clone();
            for c in kids {
                let parent_path = out.nodes[i].path.clone();
                out.nodes[c].path = format!("{parent_path}/{}", out.nodes[c].id);
                repath(out, c);
            }
        }
        repath(&mut out, u);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    const SRC: &str = r#"screen inbox route=/app platform=web,ios
  states default empty loading
  data fixtures/inbox.json
  status in_review by=agent

#main stack gap=space.6 pad=space.8
  #header row justify=between
    text type.title "Inbox"
    button variant=secondary "Filter"
      on click -> open sheet filters with=motion.sheet
  list each=items
    item-row name={.name}
      on click -> go detail id={.id} with=motion.push
  @empty text "Nothing to review"
@md #main pad=space.12
on key esc -> back
"#;
    fn kinds(w: &str) -> bool {
        matches!(w, "button" | "item-row")
    }
    #[test]
    fn parses() {
        let s = parse(SRC, &kinds);
        assert!(s.diags.is_empty(), "{:?}", s.diags);
        assert_eq!(s.id, "inbox");
        assert_eq!(s.states, vec!["default", "empty", "loading"]);
        assert_eq!(s.platforms(), vec!["web", "ios"]);
        assert_eq!(s.nodes.len(), 7);
        let b = s.resolve("#header/button").unwrap();
        assert_eq!(s.nodes[b].text(), Some("Filter"));
        assert_eq!(s.nodes[b].handlers[0].target.as_deref(), Some("sheet filters"));
        let row = s.resolve("main/list/item-row").unwrap();
        assert_eq!(s.nodes[row].handlers[0].verb, "go");
        assert_eq!(s.overrides.len(), 1);
        assert_eq!(s.overrides[0].target, "#main");
        assert_eq!(s.handlers.len(), 1);
        let e = s.resolve("main/text").unwrap();
        assert_eq!(s.nodes[e].conds, vec!["empty"]);
        assert_eq!(s.nodes[s.resolve("#main").unwrap()].end_line, 13);
    }
    #[test]
    fn reports() {
        let s = parse("screen x\n\nfoo bar\n   text \"a\"\n", &kinds);
        assert_eq!(s.diags.len(), 2, "{:?}", s.diags);
    }
    #[test]
    fn expands_patterns() {
        let p = parse("pattern split\n\n#split row\n  frame w=fill\n    slot list\n  frame w=fill\n    slot detail\n", &kinds);
        let s = parse("screen x\n\nuse split\n  text slot=detail \"D\"\n  text slot=list \"L\"\n", &kinds);
        let e = expand(&s, &|n| if n == "split" { Some(p.clone()) } else { None });
        let l = e.resolve("split/split/frame/text-2").or_else(|| e.resolve("split/split/frame/text"));
        assert!(l.is_some(), "{:?}", e.nodes.iter().map(|n| n.path.clone()).collect::<Vec<_>>());
    }
}
