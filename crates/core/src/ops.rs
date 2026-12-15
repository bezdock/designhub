//! Edit ops: small, validated changes to a screen file, applied to its lines so comments and layout survive.
//!
//! ```text
//! set #header/text "Review"            set #main -pad          set #cta variant=secondary
//! insert after #header: banner "Synced"   insert in #main: text "Hi"   insert in root: text "Hi"
//! move #a before #b      remove #a      use list-detail in #main
//! state approving        state approving remove
//! on #approve click -> go detail with=motion.push      off #approve click
//! head fidelity=final    status in_review
//! ```

use crate::design::Design;
use crate::lex::{join, lex, Tok};
use crate::screen::{parse, Screen};

#[derive(Debug, Clone, Default)]
pub struct OpResult {
    pub source: String,
    /// human-readable change lines: `+ 12 text "Hi"`, `- 4 ...`, `~ 7 ...`
    pub changes: Vec<String>,
}

fn parse_with(d: &Design, src: &str) -> Screen {
    parse(src, &|w| d.is_component(w))
}

fn indent_of(depth: usize) -> String {
    "  ".repeat(depth)
}

fn find(s: &Screen, r: &str) -> Result<usize, String> {
    s.resolve(r).ok_or_else(|| format!("{r} does not match a node (see `designhub screen <name> --outline`)"))
}

/// Split a node line into (prefix tokens: #id, @conds, kind) and args.
fn split_node_line(line: &str) -> Result<(String, Vec<Tok>, Vec<Tok>, Option<String>), String> {
    let indent = line.len() - line.trim_start().len();
    let l = lex(line)?;
    let mut k = 0;
    while k < l.toks.len() && l.toks[k].word().is_some_and(|w| w.starts_with('#') || w.starts_with('@')) {
        k += 1;
    }
    let kind_end = (k + 1).min(l.toks.len());
    Ok((" ".repeat(indent), l.toks[..kind_end].to_vec(), l.toks[kind_end..].to_vec(), l.comment))
}

fn rebuild(indent: &str, prefix: &[Tok], args: &[Tok], comment: &Option<String>) -> String {
    let mut s = format!("{indent}{}", join(prefix));
    if !args.is_empty() {
        s.push(' ');
        s.push_str(&join(args));
    }
    if let Some(c) = comment {
        s.push_str(" -- ");
        s.push_str(c);
    }
    s
}

/// Merge `set` arguments into existing ones.
pub fn merge_args(d: &Design, kind: &str, args: &mut Vec<Tok>, set: &[Tok]) {
    let props = d.contract_props(kind);
    let states = d.contract_list(kind, "states");
    for t in set {
        match t {
            Tok::Word(w) if w.starts_with('-') && w.len() > 1 => {
                let k = &w[1..];
                args.retain(|a| !matches!(a, Tok::Kv(x, _) if x == k) && a.word() != Some(k));
            }
            Tok::Kv(k, _) => {
                if let Some(pos) = args.iter().position(|a| matches!(a, Tok::Kv(x, _) if x == k)) {
                    args[pos] = t.clone();
                } else {
                    // a prop given as a bare word earlier: drop it
                    if let Some((_, vals)) = props.iter().find(|(p, _)| p == k) {
                        args.retain(|a| !a.word().is_some_and(|w| vals.iter().any(|v| v == w)));
                    }
                    args.push(t.clone());
                }
            }
            Tok::Str(_) => match args.iter().position(|a| matches!(a, Tok::Str(_))) {
                Some(p) => args[p] = t.clone(),
                None => args.push(t.clone()),
            },
            Tok::Bind(_) => match args.iter().position(|a| matches!(a, Tok::Bind(_))) {
                Some(p) => args[p] = t.clone(),
                None => args.push(t.clone()),
            },
            Tok::Word(w) if w.contains('.') => {
                let seg = w.split('.').next().unwrap_or("");
                match args.iter().position(|a| a.word().is_some_and(|x| x.contains('.') && x.split('.').next() == Some(seg))) {
                    Some(p) => args[p] = t.clone(),
                    None => args.push(t.clone()),
                }
            }
            Tok::Word(w) => {
                if args.iter().any(|a| a.word() == Some(w)) {
                    continue;
                }
                if let Some((p, vals)) = props.iter().find(|(_, vals)| vals.iter().any(|v| v == w)) {
                    args.retain(|a| !a.word().is_some_and(|x| vals.iter().any(|v| v == x)) && !matches!(a, Tok::Kv(k, _) if k == p));
                } else if states.iter().any(|s| s == w) {
                    args.retain(|a| !a.word().is_some_and(|x| states.iter().any(|s| s == x)));
                }
                args.push(t.clone());
            }
            Tok::Arrow => {}
        }
    }
}

fn reindent(block: &[String], from_depth: usize, to_depth: usize) -> Vec<String> {
    block
        .iter()
        .map(|l| {
            let cur = l.len() - l.trim_start().len();
            let rel = cur.saturating_sub(from_depth * 2);
            format!("{}{}", " ".repeat(to_depth * 2 + rel), l.trim_start())
        })
        .collect()
}

/// Where to put lines relative to a node: returns (insert index, depth).
fn place(s: &Screen, lines: &[String], pos: &str, r: &str) -> Result<(usize, usize), String> {
    if r == "root" {
        return match pos {
            "in" => Ok((lines.len(), 0)),
            _ => Err("use `in root` to add top-level nodes".into()),
        };
    }
    let i = find(s, r)?;
    let n = &s.nodes[i];
    Ok(match pos {
        "before" => (n.line, n.depth),
        "after" => (n.end_line + 1, n.depth),
        "in" => (n.end_line + 1, n.depth + 1),
        _ => return Err(format!("position {pos}: use before, after or in")),
    })
}

fn bump_status(lines: &mut Vec<String>, s: &Screen, changes: &mut Vec<String>) {
    if s.status == "approved" {
        if let Some((_, ln)) = s.meta_lines.iter().find(|(k, _)| k == "status") {
            lines[*ln] = "  status in_review by=agent".into();
            changes.push(format!("~ {} status in_review (edited after approval)", ln + 1));
        }
    }
}

pub fn apply_one(d: &Design, src: &str, op: &str) -> Result<OpResult, String> {
    let s = parse_with(d, src);
    if let Some(e) = s.errors().next() {
        return Err(format!("the file does not parse (line {}: {}); fix that first", e.line, e.msg));
    }
    let mut lines: Vec<String> = src.lines().map(String::from).collect();
    let mut changes = Vec::new();
    let op = op.trim();
    let (verb, rest) = op.split_once(' ').unwrap_or((op, ""));
    let rest = rest.trim();
    match verb {
        "set" => {
            let (r, args) = rest.split_once(' ').ok_or("set <node> <args>")?;
            let i = find(&s, r)?;
            let n = &s.nodes[i];
            let (ind, prefix, mut cur, comment) = split_node_line(&lines[n.line])?;
            let set = lex(args)?.toks;
            merge_args(d, &n.kind, &mut cur, &set);
            lines[n.line] = rebuild(&ind, &prefix, &cur, &comment);
            changes.push(format!("~ {} {}", n.line + 1, lines[n.line].trim()));
        }
        "insert" => {
            let (lhs, line) = rest.split_once(':').ok_or("insert <before|after|in> <node>: <line>")?;
            let (pos, r) = lhs.trim().split_once(' ').ok_or("insert <before|after|in> <node>: <line>")?;
            let (at, depth) = place(&s, &lines, pos, r.trim())?;
            let new: Vec<String> = line.split(" ;; ").enumerate().map(|(k, l)| format!("{}{}", indent_of(depth + usize::from(k > 0)), l.trim())).collect();
            for (k, l) in new.iter().enumerate() {
                lines.insert(at + k, l.clone());
                changes.push(format!("+ {} {}", at + k + 1, l.trim()));
            }
        }
        "use" => {
            let mut p = rest.split_whitespace();
            let (name, pos, r) = (p.next().ok_or("use <pattern> <before|after|in> <node>")?, p.next().unwrap_or("in"), p.next().unwrap_or("root"));
            if !d.patterns.contains_key(name) {
                return Err(format!("no pattern {name} (designhub q {name})"));
            }
            let (at, depth) = place(&s, &lines, pos, r)?;
            let l = format!("{}use {name}", indent_of(depth));
            lines.insert(at, l.clone());
            changes.push(format!("+ {} {}", at + 1, l.trim()));
        }
        "remove" => {
            let i = find(&s, rest)?;
            let n = &s.nodes[i];
            for k in (n.line..=n.end_line).rev() {
                changes.push(format!("- {} {}", k + 1, lines[k].trim()));
                lines.remove(k);
            }
            changes.reverse();
        }
        "move" => {
            let mut p = rest.split_whitespace();
            let (a, pos, b) = (
                p.next().ok_or("move <node> <before|after|in> <node>")?,
                p.next().ok_or("move <node> <before|after|in> <node>")?,
                p.next().ok_or("move <node> <before|after|in> <node>")?,
            );
            let i = find(&s, a)?;
            let n = s.nodes[i].clone();
            let block: Vec<String> = lines[n.line..=n.end_line].to_vec();
            // mark and remove, then re-parse to place
            let marker = format!("#__dh_moving__ frame");
            let mut tmp = lines.clone();
            tmp.drain(n.line..=n.end_line);
            let _ = marker;
            let tsrc = tmp.join("\n");
            let ts = parse_with(d, &tsrc);
            let target = if b == "root" {
                b.to_string()
            } else {
                // the target's ref may be a path that included the moved node's siblings; resolve on the new tree
                b.to_string()
            };
            let (at, depth) = place(&ts, &tmp, pos, &target)?;
            let moved = reindent(&block, n.depth, depth);
            for (k, l) in moved.iter().enumerate() {
                tmp.insert(at + k, l.clone());
            }
            changes.push(format!("~ moved {a} {pos} {b} ({} lines)", moved.len()));
            lines = tmp;
        }
        "state" => {
            let mut p = rest.split_whitespace();
            let name = p.next().ok_or("state <name> [remove]")?;
            let remove = p.next() == Some("remove");
            let mut states = s.all_states();
            if remove {
                states.retain(|x| x != name);
            } else if !states.iter().any(|x| x == name) {
                states.push(name.to_string());
            }
            let l = format!("  states {}", states.join(" "));
            match s.meta_lines.iter().find(|(k, _)| k == "states") {
                Some((_, ln)) => lines[*ln] = l.clone(),
                None => lines.insert(s.header_line + 1, l.clone()),
            }
            changes.push(format!("~ {l}", l = l.trim()));
        }
        "on" => {
            let (r, h) = rest.split_once(' ').ok_or("on <node|screen> <event> -> <action>")?;
            let l = format!("on {}", h.trim());
            if r == "screen" {
                lines.push(l.clone());
                changes.push(format!("+ {} {l}", lines.len()));
            } else {
                let i = find(&s, r)?;
                let n = &s.nodes[i];
                let at = n.line + 1 + n.handlers.len();
                let line = format!("{}{l}", indent_of(n.depth + 1));
                lines.insert(at, line);
                changes.push(format!("+ {} {l}", at + 1));
            }
        }
        "off" => {
            let (r, ev) = rest.split_once(' ').ok_or("off <node|screen> <event>")?;
            let ev = ev.trim();
            let hs = if r == "screen" { s.handlers.clone() } else { s.nodes[find(&s, r)?].handlers.clone() };
            let h = hs.iter().find(|h| h.event_label() == ev).ok_or(format!("no `on {ev}` on {r}"))?;
            changes.push(format!("- {} {}", h.line + 1, lines[h.line].trim()));
            lines.remove(h.line);
        }
        "head" => {
            let mut head: Vec<Tok> = s.head.clone();
            merge_args(d, "", &mut head, &lex(rest)?.toks);
            let l = format!("{} {} {}", s.kind, s.id, join(&head)).trim_end().to_string();
            lines[s.header_line] = l.clone();
            changes.push(format!("~ {} {l}", s.header_line + 1));
        }
        "status" => {
            let st = rest.split_whitespace().next().unwrap_or("");
            if !matches!(st, "draft" | "in_review") {
                return Err("agents may set draft or in_review; only a person approves (in the review app)".into());
            }
            let l = format!("  status {st} by=agent");
            match s.meta_lines.iter().find(|(k, _)| k == "status") {
                Some((_, ln)) => lines[*ln] = l.clone(),
                None => lines.insert(s.header_line + 1, l.clone()),
            }
            changes.push(format!("~ {}", l.trim()));
            let mut out = lines.join("\n");
            out.push('\n');
            return Ok(OpResult { source: out, changes });
        }
        _ => return Err(format!("unknown op `{verb}`: set, insert, move, remove, use, state, on, off, head, status")),
    }
    let s2 = parse_with(d, &lines.join("\n"));
    if let Some(e) = s2.errors().next() {
        return Err(format!("`{op}` would break the file: line {}: {}", e.line, e.msg));
    }
    bump_status(&mut lines, &s2, &mut changes);
    let mut out = lines.join("\n");
    out.push('\n');
    Ok(OpResult { source: out, changes })
}

pub fn apply(d: &Design, src: &str, ops: &[String]) -> Result<OpResult, String> {
    let mut cur = OpResult { source: src.to_string(), changes: vec![] };
    for op in ops {
        let r = apply_one(d, &cur.source, op).map_err(|e| format!("{op}: {e}"))?;
        cur.source = r.source;
        cur.changes.extend(r.changes);
    }
    Ok(cur)
}
