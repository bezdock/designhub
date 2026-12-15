//! Drift: does the code still match the approved screen?
//!
//! Static check over source files: node ids (`data-dh` on web, `testID` on native), which component renders each
//! node, literal copy, navigation targets, and the screen rev recorded in the generated header.

use crate::design::Design;
use crate::gen::{default_path, pascal, rev};
use crate::lex::Tok;
use crate::screen::{is_primitive, PLATFORMS};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq)]
pub struct Finding {
    pub screen: String,
    pub file: String,
    pub rule: &'static str,
    pub msg: String,
    pub warn: bool,
}

/// `attr="screen#path"` values in a file, with the JSX tag that carries each.
/// Node ids in code of any framework: `data-dh="s#p"` / `testID="s#p"` (React, Vue, Svelte, Angular, HTML, React Native),
/// `.accessibilityIdentifier("s#p")` (SwiftUI) and `Modifier.testTag("s#p")` (Jetpack Compose).
fn ids_in(code: &str, attr: &str, screen: &str) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for pat in [format!("{attr}=\"{screen}#"), format!("accessibilityIdentifier(\"{screen}#"), format!("testTag(\"{screen}#")] {
        ids_for(code, &pat, &mut out);
    }
    out
}

fn ids_for(code: &str, pat: &str, out: &mut BTreeMap<String, String>) {
    let mut from = 0;
    while let Some(p) = code[from..].find(pat) {
        let at = from + p;
        let start = at + pat.len();
        let end = code[start..].find('"').map(|e| start + e).unwrap_or(code.len());
        let path = code[start..end].to_string();
        let tag = if pat.contains('=') {
            code[..at].rfind('<').map(|lt| code[lt + 1..at].split(|c: char| c.is_whitespace() || c == '>').next().unwrap_or("").to_string()).unwrap_or_default()
        } else {
            String::new()
        };
        out.entry(path).or_insert(tag);
        from = end;
    }
}

fn expected_tag(d: &Design, kind: &str) -> Option<String> {
    if is_primitive(kind) {
        return None;
    }
    let from_impl = d
        .contracts
        .get(kind)
        .and_then(|c| c.get("impl"))
        .and_then(|v| v.as_str())
        .and_then(|p| p.rsplit('/').next())
        .map(|f| f.split('.').next().unwrap_or(f).to_string());
    Some(from_impl.unwrap_or_else(|| pascal(kind)))
}

/// Check screens against code. `files` maps repo paths to contents; `paths` optionally maps screen id to the code
/// file (defaults to the screen's `impl=` or the gen default path).
pub fn check(d: &Design, files: &BTreeMap<String, String>, only: &[String], native: bool) -> Vec<Finding> {
    let mut out = Vec::new();
    let attr = if native { "testID" } else { "data-dh" };
    for (id, raw) in &d.screens {
        if raw.kind != "screen" || (!only.is_empty() && !only.contains(id)) {
            continue;
        }
        if native && !raw.is_native() {
            continue;
        }
        let path = default_path(raw, if native { "expo" } else { "react" });
        let mut f = |rule: &'static str, msg: String, warn: bool| out.push(Finding { screen: id.clone(), file: path.clone(), rule, msg, warn });
        let Some(code) = files.get(&path) else {
            if raw.status == "approved" {
                f("missing", format!("no code at {path} (approved screen)"), false);
            }
            continue;
        };
        let Some(s) = d.expanded(id) else { continue };
        let found = ids_in(code, attr, id);
        let plat = if native { "ios" } else { "web" };
        let mut expected: BTreeSet<String> = BTreeSet::new();
        for i in s.walk() {
            let n = &s.nodes[i];
            let other_platform = n.conds.iter().any(|c| PLATFORMS.contains(&c.as_str()) && c != plat && !(native && c == "android"));
            let ancestors_other = {
                let mut p = n.parent;
                let mut bad = false;
                while let Some(x) = p {
                    if s.nodes[x].conds.iter().any(|c| PLATFORMS.contains(&c.as_str()) && c != plat && !(native && c == "android")) {
                        bad = true;
                    }
                    p = s.nodes[x].parent;
                }
                bad
            };
            if other_platform || ancestors_other || n.kind == "slot" {
                continue;
            }
            if native && n.conds.iter().any(|c| crate::screen::breakpoint(c).is_some()) {
                continue;
            }
            expected.insert(n.path.clone());
            match found.get(&n.path) {
                None => f("node", format!("#{} ({}) is in the screen but not in the code", n.path, n.kind), false),
                Some(tag) => {
                    if let Some(want) = expected_tag(d, &n.kind) {
                        if !native && !tag.is_empty() && tag != &want {
                            f("component", format!("#{} should render {want}, code uses <{tag}>", n.path), false);
                        }
                    }
                }
            }
            for t in &n.args {
                if let Tok::Str(text) = t {
                    let as_jsx = text.replace('\'', "&apos;");
                    if !code.contains(text.as_str()) && !code.contains(&as_jsx) && !code.contains(&serde_json::to_string(text).unwrap_or_default()) {
                        f("copy", format!("#{} copy \"{text}\" not found", n.path), false);
                    }
                }
            }
        }
        for (p, _) in &found {
            let base = p.trim_end_matches("/back");
            if !expected.contains(base) {
                f("extra", format!("#{p} is in the code but not in the screen"), true);
            }
        }
        for (_, h) in s.all_handlers() {
            if matches!(h.verb.as_str(), "go" | "open") {
                let t = h.target.as_deref().unwrap_or("");
                let t = t.rsplit(' ').next().unwrap_or(t);
                if !t.is_empty() && !code.contains(&format!("'{t}'")) && !code.contains(&format!("\"{t}\"")) {
                    f("nav", format!("{} {} -> {} {t} not wired", h.event_label(), h.verb, h.verb), false);
                }
            }
        }
        let want = rev(&raw.source);
        if let Some(line) = code.lines().take(3).find(|l| l.contains(" rev ")) {
            let have = line.split(" rev ").nth(1).and_then(|x| x.split_whitespace().next()).unwrap_or("");
            if have != want {
                f("rev", format!("built from rev {have}, screen is now {want}"), true);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_ids() {
        let code = r#"<ListRow data-dh="ledger#page/list" /> <div className="x" data-dh="ledger#page">"#;
        let m = ids_in(code, "data-dh", "ledger");
        assert_eq!(m.get("page/list").map(String::as_str), Some("ListRow"));
        assert_eq!(m.get("page").map(String::as_str), Some("div"));
    }
    #[test]
    fn finds_native_ids() {
        let swift = r#"Text(balance).accessibilityIdentifier("ledger#page/balance")"#;
        let kt = r#"Column(Modifier.testTag("ledger#page/list")) {}"#;
        assert!(ids_in(swift, "testID", "ledger").contains_key("page/balance"));
        assert!(ids_in(kt, "testID", "ledger").contains_key("page/list"));
    }
}
