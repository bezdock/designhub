//! Interactions across screens: derived flow graph, checks, and a scripted player.

use crate::design::Design;
use crate::screen::{Diag, Handler, Screen};

#[derive(Debug, Clone, PartialEq)]
pub struct Edge {
    pub from: String,
    /// node ref the handler sits on, or "" for the screen
    pub node: String,
    pub event: String,
    pub verb: String,
    pub to: String,
    pub with: Option<String>,
}

impl Edge {
    pub fn line(&self) -> String {
        let on = if self.node.is_empty() { self.event.clone() } else { format!("{} {}", self.event, self.node) };
        let w = self.with.as_ref().map(|w| format!(" ({w})")).unwrap_or_default();
        format!("{} -{on}-> {}{w}", self.from, self.to)
    }
}

fn target_screen(h: &Handler) -> Option<String> {
    let t = h.target.as_deref()?;
    match h.verb.as_str() {
        "go" => Some(t.to_string()),
        "open" => Some(t.split_once(' ').map(|x| x.1).unwrap_or(t).to_string()),
        _ => None,
    }
}

/// Navigation edges derived from `go`, `open` and `back` handlers.
pub fn edges(d: &Design) -> Vec<Edge> {
    let mut out = Vec::new();
    for (id, s) in &d.screens {
        let ex = d.expanded(id).unwrap_or_else(|| s.clone());
        for (n, h) in ex.all_handlers() {
            let to = match h.verb.as_str() {
                "back" => "back".to_string(),
                "close" => "close".to_string(),
                _ => match target_screen(h) {
                    Some(t) => t,
                    None => continue,
                },
            };
            out.push(Edge {
                from: id.clone(),
                node: n.map(|i| ex.node_ref(i)).unwrap_or_default(),
                event: h.event_label(),
                verb: h.verb.clone(),
                to,
                with: h.with().map(String::from),
            });
        }
    }
    out
}

/// Screens reachable in a flow: all screens connected to `start` by edges.
pub fn flow_screens(d: &Design, start: &str) -> Vec<String> {
    let e = edges(d);
    let mut seen = vec![start.to_string()];
    let mut i = 0;
    while i < seen.len() {
        let cur = seen[i].clone();
        for x in e.iter().filter(|x| x.from == cur) {
            if d.screens.contains_key(&x.to) && !seen.contains(&x.to) {
                seen.push(x.to.clone());
            }
        }
        i += 1;
    }
    seen
}

/// Entry screens: flagged `entry`, or with no incoming edges.
pub fn entries(d: &Design) -> Vec<String> {
    let e = edges(d);
    let flagged: Vec<String> = d.screens.iter().filter(|(_, s)| s.has_flag("entry")).map(|(k, _)| k.clone()).collect();
    if !flagged.is_empty() {
        return flagged;
    }
    d.screens.keys().filter(|k| d.screens[*k].overlay().is_none() && !e.iter().any(|x| &x.to == *k && &x.from != *k)).cloned().collect()
}

fn diag(line: usize, rule: &'static str, msg: String, warn: bool) -> Diag {
    Diag { line: line + 1, rule, msg, warn }
}

const NON_INTERACTIVE: &[&str] = &["stack", "row", "grid", "frame", "text", "media", "shell", "scroll", "list", "icon", "spacer", "divider", "safe-area"];
const GESTURES: &[&str] = &["swipe-left", "swipe-right", "long-press", "scroll-end"];

/// Interaction checks across all screens.
pub fn check(d: &Design) -> Vec<(String, Diag)> {
    let mut out = Vec::new();
    let e = edges(d);
    for (id, s) in &d.screens {
        let path = format!("design/screens/{id}.screen");
        let ex = d.expanded(id).unwrap_or_else(|| s.clone());
        let hs = ex.all_handlers();
        let native = s.is_native();
        let incoming = e.iter().any(|x| &x.to == id && &x.from != id);
        let has_nav = ex.nodes.iter().any(|n| n.kind == "tab-bar" || (n.kind == "nav-bar" && n.has_word("back")));
        let outgoing = hs.iter().any(|(_, h)| matches!(h.verb.as_str(), "go" | "back" | "open" | "close"));
        if let Some(kind) = s.overlay() {
            let closes = hs.iter().any(|(_, h)| matches!(h.verb.as_str(), "close" | "back" | "go"));
            if !closes && kind != "toast" {
                out.push((
                    path.clone(),
                    diag(s.header_line, "dead-end", format!("{kind} has no way to close: add `on key esc -> close` and a close action"), false),
                ));
            }
            if !hs.iter().any(|(_, h)| h.event == "key" && h.event_arg.as_deref() == Some("esc"))
                && kind != "toast"
                && s.platforms().contains(&"web".to_string())
            {
                out.push((path.clone(), diag(s.header_line, "keyboard", format!("{kind}: add `on key esc -> close` so keyboard users can dismiss it"), false)));
            }
        } else if !outgoing && !has_nav && !s.has_flag("end") && !(native && incoming) {
            out.push((
                path.clone(),
                diag(s.header_line, "dead-end", "no way forward or back: add a go/back action, a tab-bar, or mark the header `end`".into(), false),
            ));
        }
        if !incoming && !s.has_flag("entry") && s.overlay().is_none() && s.variant_of().is_none() && d.screens.len() > 1 && !entries(d).contains(id) {
            out.push((path.clone(), diag(s.header_line, "unreachable", "no screen leads here".into(), true)));
        }
        for (n, h) in &hs {
            let node = n.map(|i| &ex.nodes[i]);
            // keyboard path for clicks on non-interactive primitives
            if h.event == "click" {
                if let Some(nd) = node {
                    if NON_INTERACTIVE.contains(&nd.kind.as_str()) && !nd.handlers.iter().any(|x| x.event == "key" || x.event == "focus") {
                        let parent_is_list = nd.parent.is_some_and(|p| ex.nodes[p].kind == "list");
                        if !parent_is_list {
                            out.push((
                                path.clone(),
                                diag(
                                    h.line,
                                    "keyboard",
                                    format!(
                                        "click on {} ({}) has no keyboard path: use a link, button or tab, or add `on key enter`",
                                        ex.node_ref(n.unwrap()),
                                        nd.kind
                                    ),
                                    false,
                                ),
                            ));
                        }
                    }
                }
            }
            if GESTURES.contains(&h.event.as_str()) {
                let alt = hs.iter().any(|(_, x)| !GESTURES.contains(&x.event.as_str()) && x.verb == h.verb && x.target == h.target);
                if !alt {
                    out.push((
                        path.clone(),
                        diag(h.line, "gesture-only", format!("{} -> {} has no visible or keyboard alternative", h.event_label(), h.action_label()), false),
                    ));
                }
            }
            if let Some(w) = h.with() {
                match d.token_type(w).as_deref() {
                    Some("transition") => {
                        let reduced = d.tokens.get(w).and_then(|t| t.ext.as_ref()).and_then(|e| e.get("reduced")).is_some();
                        if !reduced {
                            out.push((
                                path.clone(),
                                diag(h.line, "reduced-motion", format!("{w} has no reduced-motion variant ($extensions.designhub.reduced)"), false),
                            ));
                        }
                    }
                    Some("duration") => out.push((
                        path.clone(),
                        diag(h.line, "reduced-motion", format!("{w} is a bare duration: use a transition token with a reduced variant"), true),
                    )),
                    _ => {}
                }
            }
            if h.event == "done" {
                let has_err = match node {
                    Some(nd) => nd.handlers.iter().any(|x| x.event == "error"),
                    None => ex.handlers.iter().any(|x| x.event == "error"),
                };
                if !has_err && !s.all_states().iter().any(|x| x == "error") {
                    out.push((path.clone(), diag(h.line, "state-cover", "on done needs a matching on error, or an error state".into(), false)));
                }
            }
            if h.event == "enter" && h.verb == "go" {
                if let Some(t) = &h.target {
                    if let Some(other) = d.screens.get(t) {
                        if other.all_handlers().iter().any(|(_, x)| x.event == "enter" && x.verb == "go" && x.target.as_deref() == Some(id)) {
                            out.push((path.clone(), diag(h.line, "loop", format!("{id} and {t} send to each other on enter"), false)));
                        }
                    }
                }
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
struct PlayState {
    screen: String,
    state: String,
    history: Vec<(String, String)>,
    overlay: Option<String>,
    /// state of the open overlay
    ostate: String,
}

/// Run a scripted path: steps like `click #approve`, `swipe-left main/list/item-row`, `key esc`, `done #approve`, `back`.
pub fn play(d: &Design, start: &str, steps: &[String]) -> Result<Vec<String>, String> {
    if !d.screens.contains_key(start) {
        return Err(format!("no screen {start}"));
    }
    let mut st = PlayState { screen: start.into(), state: "default".into(), history: vec![], overlay: None, ostate: "default".into() };
    let mut out = vec![format!("start {start}(default)")];
    for step in steps {
        let step = step.trim();
        if step.is_empty() {
            continue;
        }
        let cur = st.overlay.clone().unwrap_or_else(|| st.screen.clone());
        let s: Screen = d.expanded(&cur).ok_or(format!("no screen {cur}"))?;
        let (event, rest) = step.split_once(' ').unwrap_or((step, ""));
        let (event, ev_arg, target) = if event == "key" {
            let (k, r) = rest.split_once(' ').unwrap_or((rest, ""));
            ("key", Some(k.to_string()), r.trim().to_string())
        } else {
            (event, None, rest.trim().to_string())
        };
        if event == "back" && target.is_empty() && ev_arg.is_none() {
            // system back
            let before = format!("{cur}({})", st.state);
            if st.overlay.take().is_some() {
                out.push(format!("{before} -system back-> {}({})", st.screen, st.state));
            } else if let Some((sc, stt)) = st.history.pop() {
                st.screen = sc;
                st.state = stt;
                out.push(format!("{before} -system back-> {}({})", st.screen, st.state));
            } else {
                out.push(format!("{before} -system back-> (exit)"));
            }
            continue;
        }
        let handler: Option<Handler> = if target.is_empty() {
            s.handlers.iter().find(|h| h.event == event && h.event_arg == ev_arg).cloned()
        } else {
            let i = s.resolve(&target).ok_or(format!("{step}: {target} does not match a node on {cur}"))?;
            s.nodes[i].handlers.iter().find(|h| h.event == event && h.event_arg == ev_arg).cloned()
        };
        let Some(h) = handler else {
            return Err(format!(
                "{step}: no `on {}` handler{} on {cur}",
                ev_arg.map(|a| format!("{event} {a}")).unwrap_or(event.to_string()),
                if target.is_empty() { String::new() } else { format!(" for {target}") }
            ));
        };
        let before = if st.overlay.is_some() { format!("{cur}({})", st.ostate) } else { format!("{cur}({})", st.state) };
        let w = h.with().map(|w| format!(" ({w})")).unwrap_or_default();
        let t = h.target.clone().unwrap_or_default();
        match h.verb.as_str() {
            "go" => {
                st.history.push((st.screen.clone(), st.state.clone()));
                st.overlay = None;
                st.screen = t.clone();
                st.state = "default".into();
            }
            "back" => {
                if st.overlay.take().is_none() {
                    if let Some((sc, stt)) = st.history.pop() {
                        st.screen = sc;
                        st.state = stt;
                    }
                }
            }
            "close" => {
                st.overlay = None;
            }
            "open" => {
                st.overlay = Some(t.split_once(' ').map(|x| x.1).unwrap_or(&t).to_string());
                st.ostate = "default".into();
            }
            "state" if st.overlay.is_some() => st.ostate = t.clone(),
            "state" => st.state = t.clone(),
            _ => {}
        }
        let after = match &st.overlay {
            Some(o) => format!("{}({}) + {o}({})", st.screen, st.state, st.ostate),
            None => format!("{}({})", st.screen, st.state),
        };
        let label = if target.is_empty() { h.event_label() } else { format!("{} {target}", h.event_label()) };
        if matches!(h.verb.as_str(), "haptic" | "focus" | "toggle" | "set") {
            out.push(format!("{before} -{label}-> {} {t}", h.verb));
        } else {
            out.push(format!("{before} -{label}-> {after}{w}"));
        }
    }
    Ok(out)
}
