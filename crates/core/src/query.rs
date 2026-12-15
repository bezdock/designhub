//! Compact reads for agents: search, context packs, outlines.

use crate::design::{css_var, Design};
use crate::lex::Tok;
use crate::screen::Screen;

fn lev(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut cur = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            cur.push((prev[j] + usize::from(ca != *cb)).min(prev[j + 1] + 1).min(cur[j] + 1));
        }
        prev = cur;
    }
    prev[b.len()]
}

pub fn closest_token(d: &Design, name: &str) -> Option<String> {
    let best = d.tokens.keys().map(|k| (lev(k, name), k)).min_by_key(|x| x.0)?;
    if best.0 <= 3.max(name.len() / 4) {
        Some(best.1.clone())
    } else {
        None
    }
}

/// Compact CSS-like value for a resolved token.
pub fn fmt_value(ty: Option<&str>, v: &serde_json::Value) -> String {
    use serde_json::Value as V;
    let num = |x: &V| {
        x.as_f64()
            .map(|n| {
                let s = format!("{:.4}", n);
                s.trim_end_matches('0').trim_end_matches('.').to_string()
            })
            .unwrap_or_default()
    };
    if let Some(a) = crate::design::is_alias(v) {
        return format!("{{{a}}}");
    }
    match ty {
        Some("color") => {
            if let (Some(cs), Some(c)) = (v.get("colorSpace").and_then(|x| x.as_str()), v.get("components").and_then(|x| x.as_array())) {
                if cs == "oklch" && c.len() == 3 {
                    let l = c[0].as_f64().unwrap_or(0.0) * 100.0;
                    return format!("oklch({}% {} {})", num(&V::from(l)), num(&c[1]), num(&c[2]));
                }
                if let Some(h) = v.get("hex").and_then(|x| x.as_str()) {
                    return h.to_string();
                }
                return format!("{cs}({})", c.iter().map(num).collect::<Vec<_>>().join(" "));
            }
            v.to_string()
        }
        Some("dimension") | Some("duration") => format!("{}{}", num(&v["value"]), v["unit"].as_str().unwrap_or("")),
        Some("cubicBezier") => format!("cubic-bezier({})", v.as_array().map(|a| a.iter().map(num).collect::<Vec<_>>().join(", ")).unwrap_or_default()),
        Some("typography") => {
            let part = |k: &str| match &v[k] {
                V::Object(o) if o.contains_key("value") => format!("{}{}", num(&v[k]["value"]), v[k]["unit"].as_str().unwrap_or("")),
                V::String(s) => s.clone(),
                V::Array(a) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "),
                x => num(x),
            };
            format!("{} {}/{} {}", part("fontWeight"), part("fontSize"), part("lineHeight"), part("fontFamily"))
        }
        Some("transition") => format!("{} {}", fmt_value(Some("duration"), &v["duration"]), fmt_value(Some("cubicBezier"), &v["timingFunction"])),
        Some("fontFamily") => match v {
            V::Array(a) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "),
            x => x.as_str().unwrap_or("").to_string(),
        },
        _ => match v {
            V::String(s) => s.clone(),
            x => x.to_string(),
        },
    }
}

/// `name: value` lines for tokens matching a glob (`*` wildcard).
pub fn tokens(d: &Design, glob: &str, theme: Option<&str>, resolved: bool) -> Vec<String> {
    let re = glob.split('*').collect::<Vec<_>>();
    let matches = |n: &str| {
        if re.len() == 1 {
            return n == glob || n.starts_with(&format!("{glob}."));
        }
        let mut pos = 0;
        for (i, part) in re.iter().enumerate() {
            if part.is_empty() {
                continue;
            }
            match n[pos..].find(part) {
                Some(p) if i > 0 || p == 0 => pos += p + part.len(),
                _ => return false,
            }
        }
        re.last().is_some_and(|l| l.is_empty()) || pos == n.len()
    };
    let mut out = Vec::new();
    for (n, t) in &d.tokens {
        if !matches(n) {
            continue;
        }
        let tt = theme.and_then(|th| d.theme_tokens.get(th)).and_then(|m| m.get(n)).unwrap_or(t);
        let ty = d.token_type(n);
        let v = if resolved { d.resolve(n, theme).unwrap_or(tt.value.clone()) } else { tt.value.clone() };
        let status = if tt.status != "approved" { format!(" [{}]", tt.status) } else { String::new() };
        out.push(format!("{n}: {}{status}", fmt_value(ty.as_deref(), &v)));
    }
    out
}

/// Top matches across tokens, components, patterns and screens.
pub fn search(d: &Design, q: &str, limit: usize) -> Vec<String> {
    let words: Vec<String> = q.to_lowercase().split_whitespace().map(String::from).collect();
    let score = |hay: &str| -> usize {
        let h = hay.to_lowercase();
        words.iter().map(|w| if h.contains(w.as_str()) { 2 + usize::from(h.split(|c: char| !c.is_alphanumeric()).any(|x| x == w)) } else { 0 }).sum()
    };
    let mut hits: Vec<(usize, String)> = Vec::new();
    for (n, t) in &d.tokens {
        let s = score(&format!("{n} {}", t.description.clone().unwrap_or_default()));
        if s > 0 {
            hits.push((s, format!("token {n}: {}", fmt_value(d.token_type(n).as_deref(), &t.value))));
        }
    }
    for (n, c) in &d.contracts {
        let desc = c.get("description").and_then(|x| x.as_str()).unwrap_or("");
        let s = score(&format!("{n} {desc}")) * 2;
        if s > 0 {
            hits.push((s, format!("component {n}: {desc}")));
        }
    }
    for (n, p) in &d.patterns {
        let s = score(&format!("{n} {}", p.title())) * 2;
        if s > 0 {
            hits.push((s, format!("pattern {n}: {} nodes", p.nodes.len())));
        }
    }
    for (n, sc) in &d.screens {
        let copy: Vec<String> = sc.nodes.iter().flat_map(|x| x.strs().map(String::from).chain(x.explicit.then(|| x.id.clone())).collect::<Vec<_>>()).collect();
        let s = score(&format!("{n} {} {}", sc.title(), copy.join(" "))) * 2;
        if s > 0 {
            hits.push((s, format!("screen {n} [{}]: {}", sc.status, sc.route().unwrap_or_default())));
        }
    }
    for c in &d.comments {
        let s = score(&format!("{} {}", c.on, c.body));
        if s > 0 && c.status != "resolved" {
            hits.push((s, format!("comment {} [{}] {}: {}", c.id, c.status, c.on, c.body.lines().next().unwrap_or(""))));
        }
    }
    for i in &d.icons {
        if score(i) > 0 {
            hits.push((score(i), format!("icon {i}")));
        }
    }
    hits.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    hits.into_iter().take(limit).map(|h| h.1).collect()
}

/// Outline: one line per node, ids and kinds only, indented.
pub fn outline(s: &Screen) -> Vec<String> {
    let mut out = vec![format!(
        "{} {} [{}] states: {}{}",
        s.kind,
        s.id,
        s.status,
        s.all_states().join(" "),
        s.route().map(|r| format!(" route={r}")).unwrap_or_default()
    )];
    for i in s.walk() {
        let n = &s.nodes[i];
        let conds = n.conds.iter().map(|c| format!("@{c} ")).collect::<String>();
        let id = if n.explicit { format!("#{} ", n.id) } else { String::new() };
        let hs = if n.handlers.is_empty() {
            String::new()
        } else {
            format!(" on:{}", n.handlers.iter().map(|h| h.event_label().replace(' ', "-")).collect::<Vec<_>>().join(","))
        };
        out.push(format!("{}{conds}{id}{}{hs}", "  ".repeat(n.depth + 1), n.kind));
    }
    for o in &s.overrides {
        out.push(format!("  {} {}", o.conds.iter().map(|c| format!("@{c}")).collect::<Vec<_>>().join(" "), o.target));
    }
    for h in &s.handlers {
        out.push(format!("  on {} -> {}", h.event_label(), h.action_label()));
    }
    out
}

/// One node's source lines (its subtree).
pub fn node_source(s: &Screen, i: usize) -> String {
    let n = &s.nodes[i];
    s.source.lines().skip(n.line).take(n.end_line - n.line + 1).collect::<Vec<_>>().join("\n")
}

/// Source with only the given state's nodes and overrides.
pub fn state_view(s: &Screen, state: &str) -> Vec<String> {
    let mut out = Vec::new();
    for i in s.walk() {
        let n = &s.nodes[i];
        let ok = n.conds.iter().all(|c| crate::screen::breakpoint(c).is_some() || crate::screen::PLATFORMS.contains(&c.as_str()) || c == state);
        let anc_ok = {
            let mut p = n.parent;
            let mut ok = true;
            while let Some(pi) = p {
                if !s.nodes[pi].conds.iter().all(|c| crate::screen::breakpoint(c).is_some() || crate::screen::PLATFORMS.contains(&c.as_str()) || c == state) {
                    ok = false;
                }
                p = s.nodes[pi].parent;
            }
            ok
        };
        if ok && anc_ok {
            out.push(format!("{}{} {}", "  ".repeat(n.depth), n.kind, crate::lex::join(&n.args)));
        }
    }
    for o in s.overrides.iter().filter(|o| o.conds.iter().any(|c| c == state)) {
        out.push(format!("@{state} {} {}", o.target, crate::lex::join(&o.args)));
    }
    out
}

/// Context pack for the given code files: the manifest line, then only the tokens, components and screens they use.
pub fn ctx(d: &Design, code: &[(String, String)]) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(m) = &d.manifest {
        out.push(format!("manifest {}", serde_json::to_string(m).unwrap_or_default()));
    }
    let open = d.comments.iter().filter(|c| c.status == "open").count();
    if open > 0 {
        out.push(format!("{open} open comments (designhub comments)"));
    }
    let qs = d.questions.iter().filter(|q| q.status == "open").count();
    if qs > 0 {
        out.push(format!("{qs} open questions (designhub questions)"));
    }
    let mut toks: Vec<String> = Vec::new();
    let mut comps: Vec<String> = Vec::new();
    let mut screens: Vec<String> = Vec::new();
    for (path, src) in code {
        for (n, _) in &d.tokens {
            let v = css_var(n);
            if src.contains(&format!("{v})")) || src.contains(&format!("{v} ")) || src.contains(&format!("{v};")) || src.contains(&format!("({v}")) {
                toks.push(n.clone());
            }
        }
        for (n, c) in &d.contracts {
            let imp = c.get("impl").and_then(|x| x.as_str()).unwrap_or("");
            let stem = imp.rsplit('/').next().unwrap_or("").split('.').next().unwrap_or("");
            if (!stem.is_empty() && src.contains(&format!("<{stem}"))) || path.ends_with(imp) && !imp.is_empty() {
                comps.push(n.clone());
            }
        }
        for (n, s) in &d.screens {
            if s.impl_path().is_some_and(|p| path.ends_with(&p)) || src.contains(&format!("data-dh=\"{n}")) {
                screens.push(n.clone());
            }
        }
    }
    toks.sort();
    toks.dedup();
    comps.sort();
    comps.dedup();
    screens.sort();
    screens.dedup();
    for c in &comps {
        let cc = &d.contracts[c];
        let props = d.contract_props(c).iter().map(|(k, v)| format!("{k}={}", v.join("|"))).collect::<Vec<_>>().join(" ");
        let status = d.contract_status(c).unwrap_or_default();
        out.push(format!("component {c} [{status}] {props} impl={}", cc.get("impl").and_then(|x| x.as_str()).unwrap_or("")));
    }
    for s in &screens {
        let sc = &d.screens[s];
        out.push(format!("screen {s} [{}] states={} impl={}", sc.status, sc.all_states().join(","), sc.impl_path().unwrap_or_default()));
        for c in d.comments.iter().filter(|c| c.status == "open" && c.on.starts_with(s.as_str())) {
            out.push(format!("  comment {} {}: {}", c.id, c.on, c.body.lines().next().unwrap_or("")));
        }
    }
    for t in toks {
        let tok = &d.tokens[&t];
        out.push(format!("{} {t}: {}", css_var(&t), fmt_value(d.token_type(&t).as_deref(), &tok.value)));
    }
    out
}

/// A token-like word on a node line.
pub fn node_tokens(args: &[Tok]) -> Vec<String> {
    let mut out = Vec::new();
    for t in args {
        match t {
            Tok::Word(w) if w.contains('.') && !w.starts_with('.') => out.push(w.clone()),
            Tok::Kv(_, v) => {
                if let Some(w) = v.word() {
                    if w.contains('.') {
                        out.push(w.to_string());
                    }
                }
            }
            _ => {}
        }
    }
    out
}
