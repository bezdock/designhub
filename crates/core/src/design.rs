//! design/ folder loading from an in-memory file map (works natively and in WebAssembly).

use crate::screen::{self, Screen};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub const D: &str = "design/";

#[derive(Debug, Clone)]
pub struct Token {
    pub name: String,
    pub ty: Option<String>,
    pub value: Value,
    pub status: String,
    pub file: String,
    pub theme: Option<String>,
    pub description: Option<String>,
    pub ext: Option<Value>,
}

impl Token {
    pub fn css_var(&self) -> String {
        css_var(&self.name)
    }
}

pub fn css_var(name: &str) -> String {
    format!("--{}", name.replace('.', "-"))
}

#[derive(Debug, Clone, Default)]
pub struct Comment {
    pub id: String,
    pub path: String,
    pub on: String,
    pub status: String,
    pub by: String,
    pub at: String,
    pub fix: Option<String>,
    pub body: String,
}

#[derive(Debug, Clone, Default)]
pub struct Question {
    pub id: String,
    pub path: String,
    pub topic: String,
    pub status: String,
    pub recommended: Option<usize>,
    pub answer: Option<String>,
    pub ask: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Design {
    pub files: BTreeMap<String, String>,
    /// base tokens merged with the first theme; theme-only values in `theme_tokens`
    pub tokens: BTreeMap<String, Token>,
    pub theme_tokens: BTreeMap<String, BTreeMap<String, Token>>,
    pub themes: Vec<String>,
    pub contracts: BTreeMap<String, Value>,
    pub icons: BTreeSet<String>,
    pub screens: BTreeMap<String, Screen>,
    pub patterns: BTreeMap<String, Screen>,
    pub fixtures: BTreeMap<String, Value>,
    pub flows: BTreeMap<String, Value>,
    pub comments: Vec<Comment>,
    pub questions: Vec<Question>,
    pub manifest: Option<Value>,
    pub ia: Option<Value>,
    pub problems: Vec<(String, String)>,
}

/// Minimal front matter: `key: value` lines between `---` fences. Returns (fields, body).
pub fn front_matter(src: &str) -> (BTreeMap<String, String>, String) {
    let mut fields = BTreeMap::new();
    let s = src.trim_start_matches('\u{feff}');
    let Some(rest) = s.strip_prefix("---\n").or_else(|| s.strip_prefix("---\r\n")) else {
        return (fields, s.to_string());
    };
    let end = rest.find("\n---").unwrap_or(rest.len());
    for line in rest[..end].lines() {
        let line = line.split(" # ").next().unwrap_or(line);
        if let Some((k, v)) = line.split_once(':') {
            let v = v.trim().trim_matches('"');
            fields.insert(k.trim().to_string(), v.to_string());
        }
    }
    let body = rest.get(end + 4..).unwrap_or("").trim_start_matches(['-', '\r', '\n']).to_string();
    (fields, body)
}

fn file_name(p: &str) -> &str {
    p.rsplit('/').next().unwrap_or(p)
}

fn in_dir<'a>(files: &'a BTreeMap<String, String>, dir: &str, ext: &str) -> Vec<(&'a String, &'a String)> {
    let prefix = format!("{D}{dir}/");
    files.iter().filter(|(p, _)| p.starts_with(&prefix) && !p[prefix.len()..].contains('/') && p.ends_with(ext)).collect()
}

fn flatten(json: &Value, file: &str, theme: Option<&str>, file_status: &str, out: &mut Vec<Token>) {
    fn walk(node: &Value, path: &mut Vec<String>, inherited: Option<&str>, file: &str, theme: Option<&str>, fs: &str, out: &mut Vec<Token>) {
        let Some(obj) = node.as_object() else { return };
        let ty = obj.get("$type").and_then(|t| t.as_str()).or(inherited);
        if let Some(v) = obj.get("$value") {
            let ext = obj.get("$extensions").and_then(|e| e.get("designhub")).cloned();
            let status = ext.as_ref().and_then(|e| e.get("status")).and_then(|s| s.as_str()).unwrap_or(fs).to_string();
            out.push(Token {
                name: path.join("."),
                ty: ty.map(String::from),
                value: v.clone(),
                status,
                file: file.to_string(),
                theme: theme.map(String::from),
                description: obj.get("$description").and_then(|d| d.as_str()).map(String::from),
                ext,
            });
            return;
        }
        for (k, v) in obj {
            if k.starts_with('$') {
                continue;
            }
            path.push(k.clone());
            walk(v, path, ty, file, theme, fs, out);
            path.pop();
        }
    }
    walk(json, &mut vec![], None, file, theme, file_status, out);
}

pub fn is_alias(v: &Value) -> Option<&str> {
    v.as_str().and_then(|s| s.strip_prefix('{')).and_then(|s| s.strip_suffix('}'))
}

impl Design {
    /// An icon's SVG: the project's own, else the inherited brand's.
    pub fn icon_file(&self, name: &str) -> Option<&String> {
        self.files.get(&format!("design/icons/{name}.svg")).or_else(|| self.files.get(&format!("design/brand/icons/{name}.svg")))
    }

    pub fn from_files(files: BTreeMap<String, String>) -> Design {
        let mut d = Design { files, ..Default::default() };
        let mut problems = Vec::new();
        let parse_json = |p: &str, s: &str, problems: &mut Vec<(String, String)>| -> Option<Value> {
            match serde_json::from_str::<Value>(s) {
                Ok(v) => Some(v),
                Err(e) => {
                    problems.push((p.to_string(), format!("invalid JSON: {e}")));
                    None
                }
            }
        };
        if let Some(m) = d.files.get("design/manifest.json") {
            d.manifest = parse_json("design/manifest.json", m, &mut problems);
        }
        if let Some(m) = d.files.get("design/ia.json") {
            d.ia = parse_json("design/ia.json", m, &mut problems);
        }
        // design/brand/ holds the inherited brand (designhub brand pull); local files override it by name
        let mut base = Vec::new();
        for (p, s) in in_dir(&d.files, "brand/tokens", ".tokens.json").into_iter().chain(in_dir(&d.files, "tokens", ".tokens.json")) {
            if let Some(j) = parse_json(p, s, &mut problems) {
                let fs = j.pointer("/$extensions/designhub/status").and_then(|v| v.as_str()).unwrap_or("draft").to_string();
                flatten(&j, p, None, &fs, &mut base);
            }
        }
        let mut themes = Vec::new();
        for (p, s) in in_dir(&d.files, "brand/tokens/themes", ".tokens.json").into_iter().chain(in_dir(&d.files, "tokens/themes", ".tokens.json")) {
            let t = file_name(p).trim_end_matches(".tokens.json").to_string();
            if let Some(j) = parse_json(p, s, &mut problems) {
                let fs = j.pointer("/$extensions/designhub/status").and_then(|v| v.as_str()).unwrap_or("draft").to_string();
                let mut out = Vec::new();
                flatten(&j, p, Some(&t), &fs, &mut out);
                d.theme_tokens.entry(t.clone()).or_default().extend(out.into_iter().map(|t| (t.name.clone(), t)));
            }
            if !themes.contains(&t) {
                themes.push(t);
            }
        }
        themes.sort_by(|a, b| {
            if a == "light" {
                std::cmp::Ordering::Less
            } else if b == "light" {
                std::cmp::Ordering::Greater
            } else {
                a.cmp(b)
            }
        });
        d.themes = themes;
        for t in base {
            d.tokens.insert(t.name.clone(), t);
        }
        if let Some(first) = d.themes.first().and_then(|t| d.theme_tokens.get(t)) {
            for (k, t) in first {
                d.tokens.insert(k.clone(), t.clone());
            }
        }
        // types inherited through aliases
        let names: Vec<String> = d.tokens.keys().cloned().collect();
        for n in names {
            if d.tokens[&n].ty.is_none() {
                if let Some(ty) = d.token_type(&n) {
                    d.tokens.get_mut(&n).unwrap().ty = Some(ty);
                }
            }
        }
        for (p, s) in in_dir(&d.files, "brand/components", ".contract.json").into_iter().chain(in_dir(&d.files, "components", ".contract.json")) {
            if let Some(j) = parse_json(p, s, &mut problems) {
                d.contracts.insert(file_name(p).trim_end_matches(".contract.json").to_string(), j);
            }
        }
        for (p, _) in in_dir(&d.files, "brand/icons", ".svg").into_iter().chain(in_dir(&d.files, "icons", ".svg")) {
            d.icons.insert(file_name(p).trim_end_matches(".svg").to_string());
        }
        for (p, s) in in_dir(&d.files, "flows", ".flow.json") {
            if let Some(j) = parse_json(p, s, &mut problems) {
                d.flows.insert(file_name(p).trim_end_matches(".flow.json").to_string(), j);
            }
        }
        let fixtures: Vec<(String, String)> =
            d.files.iter().filter(|(p, _)| p.starts_with("design/fixtures/") && p.ends_with(".json")).map(|(p, s)| (p.clone(), s.clone())).collect();
        for (p, s) in fixtures {
            if let Some(j) = parse_json(&p, &s, &mut problems) {
                d.fixtures.insert(p.trim_start_matches(D).to_string(), j);
            }
        }
        let contracts: BTreeSet<String> = d.contracts.keys().cloned().collect();
        let is_kind = |w: &str| contracts.contains(w);
        for (p, s) in in_dir(&d.files, "patterns", ".screen") {
            let sc = screen::parse(s, &is_kind);
            d.patterns.insert(file_name(p).trim_end_matches(".screen").to_string(), sc);
        }
        for (p, s) in in_dir(&d.files, "screens", ".screen") {
            let sc = screen::parse(s, &is_kind);
            d.screens.insert(file_name(p).trim_end_matches(".screen").to_string(), sc);
        }
        for (p, s) in in_dir(&d.files, "comments", ".md") {
            let (f, body) = front_matter(s);
            d.comments.push(Comment {
                id: file_name(p).trim_end_matches(".md").to_string(),
                path: p.clone(),
                on: f.get("on").cloned().unwrap_or_default(),
                status: f.get("status").cloned().unwrap_or_else(|| "open".into()),
                by: f.get("by").cloned().unwrap_or_default(),
                at: f.get("at").cloned().unwrap_or_default(),
                fix: f.get("fix").filter(|v| !v.is_empty() && *v != "null").cloned(),
                body: body.trim().to_string(),
            });
        }
        for (p, s) in in_dir(&d.files, "questions", ".md") {
            let (f, body) = front_matter(s);
            let mut ask = String::new();
            let mut options = Vec::new();
            for line in body.lines() {
                let l = line.trim();
                if let Some(o) = l.strip_prefix("- ") {
                    options.push(o.trim().to_string());
                } else if !l.is_empty() && options.is_empty() {
                    if !ask.is_empty() {
                        ask.push(' ');
                    }
                    ask.push_str(l);
                }
            }
            d.questions.push(Question {
                id: file_name(p).trim_end_matches(".md").to_string(),
                path: p.clone(),
                topic: f.get("topic").cloned().unwrap_or_default(),
                status: f.get("status").cloned().unwrap_or_else(|| "open".into()),
                recommended: f.get("recommended").and_then(|r| r.parse().ok()),
                answer: f.get("answer").filter(|v| !v.is_empty() && *v != "null").cloned(),
                ask,
                options,
            });
        }
        d.problems = problems;
        d
    }

    /// Token type, following aliases.
    pub fn token_type(&self, name: &str) -> Option<String> {
        let mut cur = name.to_string();
        for _ in 0..16 {
            let t = self.tokens.get(&cur)?;
            if let Some(ty) = &t.ty {
                return Some(ty.clone());
            }
            cur = is_alias(&t.value)?.to_string();
        }
        None
    }

    /// The token at the end of an alias chain, for a theme.
    pub fn follow(&self, name: &str, theme: Option<&str>) -> Option<&Token> {
        let mut cur = name;
        for _ in 0..16 {
            let t = theme.and_then(|th| self.theme_tokens.get(th)).and_then(|m| m.get(cur)).or_else(|| self.tokens.get(cur))?;
            match is_alias(&t.value) {
                Some(a) => cur = a,
                None => return Some(t),
            }
        }
        None
    }

    /// Resolve aliases to the final value for a theme.
    pub fn resolve(&self, name: &str, theme: Option<&str>) -> Option<Value> {
        self.follow(name, theme).map(|t| t.value.clone())
    }

    pub fn is_component(&self, w: &str) -> bool {
        self.contracts.contains_key(w)
    }

    pub fn contract_enum(&self, comp: &str, prop: &str) -> Vec<String> {
        self.contracts
            .get(comp)
            .and_then(|c| c.pointer(&format!("/props/{prop}")))
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .unwrap_or_default()
    }

    pub fn contract_props(&self, comp: &str) -> Vec<(String, Vec<String>)> {
        self.contracts
            .get(comp)
            .and_then(|c| c.get("props"))
            .and_then(|p| p.as_object())
            .map(|o| {
                o.iter()
                    .map(|(k, v)| (k.clone(), v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn contract_list(&self, comp: &str, key: &str) -> Vec<String> {
        self.contracts
            .get(comp)
            .and_then(|c| c.get(key))
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim_end_matches('?').to_string())).collect())
            .unwrap_or_default()
    }

    pub fn contract_status(&self, comp: &str) -> Option<String> {
        self.contracts.get(comp)?.pointer("/$extensions/designhub/status")?.as_str().map(String::from)
    }

    pub fn screen_or_pattern(&self, id: &str) -> Option<&Screen> {
        self.screens.get(id).or_else(|| self.patterns.get(id))
    }

    /// The screen with patterns expanded.
    pub fn expanded(&self, id: &str) -> Option<Screen> {
        let s = self.screen_or_pattern(id)?;
        Some(screen::expand(s, &|n| self.patterns.get(n).cloned()))
    }

    /// Fixture data for a screen and state.
    pub fn data(&self, s: &Screen, state: &str) -> Value {
        let Some(path) = &s.data else { return Value::Null };
        let Some(v) = self.fixtures.get(path) else { return Value::Null };
        if let Some(per) = v.get(state).or_else(|| v.get("default")).filter(|_| v.get("default").is_some()) {
            return per.clone();
        }
        v.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_tokens_override_the_inherited_brand() {
        let tok = |v: &str| {
            format!(
                r#"{{"$extensions":{{"designhub":{{"status":"approved","by":"ana"}}}},"space":{{"$type":"dimension","4":{{"$value":{{"value":{v},"unit":"px"}}}}}}}}"#
            )
        };
        let mut files = BTreeMap::new();
        files.insert("design/brand/tokens/space.tokens.json".to_string(), tok("16"));
        files.insert("design/brand/icons/logo.svg".to_string(), "<svg/>".to_string());
        files.insert("design/tokens/space.tokens.json".to_string(), tok("20"));
        let d = Design::from_files(files);
        assert_eq!(d.tokens["space.4"].file, "design/tokens/space.tokens.json");
        assert!(d.icons.contains("logo"));
        assert!(d.icon_file("logo").is_some());
    }
}
