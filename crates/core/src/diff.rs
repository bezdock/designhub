//! Node-level diff of a screen between two versions of design/ (review app, `designhub diff`).
use crate::design::Design;
use std::collections::BTreeMap;

/// Node-level diff of one screen between two designs.
pub fn tree_diff(old: &Design, new: &Design, id: &str) -> Vec<String> {
    let line_of = |d: &Design| -> BTreeMap<String, String> {
        let mut m = BTreeMap::new();
        if let Some(s) = d.screen_or_pattern(id) {
            for i in s.walk() {
                let n = &s.nodes[i];
                let mut l = format!("{}{} {}", n.conds.iter().map(|c| format!("@{c} ")).collect::<String>(), n.kind, crate::lex::join(&n.args));
                for h in &n.handlers {
                    l.push_str(&format!(" | on {} -> {}", h.event_label(), h.action_label()));
                }
                m.insert(n.path.clone(), l.trim_end().to_string());
            }
            m.insert("header".into(), format!("{} {}", s.id, crate::lex::join(&s.head)));
            m.insert("states".into(), s.states.join(" "));
            m.insert("status".into(), s.status.clone());
            m.insert("data".into(), s.data.clone().unwrap_or_default());
            m.insert("goal".into(), s.goal.clone().unwrap_or_default());
            for ov in &s.overrides {
                m.insert(format!("@{} {}", ov.conds.join(" @"), ov.target), crate::lex::join(&ov.args));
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
