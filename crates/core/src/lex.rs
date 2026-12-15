//! Line lexer for the screen format.

#[derive(Debug, Clone, PartialEq)]
pub enum Tok {
    /// bare word: kinds, ids (#x), conditions (@x), token names, enum values
    Word(String),
    /// "quoted text"
    Str(String),
    /// {.path}
    Bind(String),
    /// key=value
    Kv(String, Box<Tok>),
    /// ->
    Arrow,
}

impl Tok {
    pub fn word(&self) -> Option<&str> {
        if let Tok::Word(w) = self {
            Some(w)
        } else {
            None
        }
    }
}

pub fn quote(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            _ => o.push(c),
        }
    }
    o.push('"');
    o
}

impl std::fmt::Display for Tok {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Tok::Word(w) => f.write_str(w),
            Tok::Str(s) => f.write_str(&quote(s)),
            Tok::Bind(b) => write!(f, "{{{b}}}"),
            Tok::Kv(k, v) => write!(f, "{k}={v}"),
            Tok::Arrow => f.write_str("->"),
        }
    }
}

pub fn join(toks: &[Tok]) -> String {
    toks.iter().map(|t| t.to_string()).collect::<Vec<_>>().join(" ")
}

/// Result of lexing one line: tokens plus any trailing comment.
#[derive(Debug, Clone, Default)]
pub struct Lexed {
    pub toks: Vec<Tok>,
    pub comment: Option<String>,
}

fn read_str(chars: &[char], i: &mut usize) -> Result<String, String> {
    // chars[*i] == '"'
    *i += 1;
    let mut s = String::new();
    while *i < chars.len() {
        let c = chars[*i];
        match c {
            '\\' => {
                *i += 1;
                match chars.get(*i) {
                    Some('n') => s.push('\n'),
                    Some(&c2) => s.push(c2),
                    None => return Err("unfinished escape".into()),
                }
            }
            '"' => {
                *i += 1;
                return Ok(s);
            }
            _ => s.push(c),
        }
        *i += 1;
    }
    Err("unclosed string".into())
}

fn read_bind(chars: &[char], i: &mut usize) -> Result<String, String> {
    *i += 1;
    let start = *i;
    while *i < chars.len() && chars[*i] != '}' {
        *i += 1;
    }
    if *i >= chars.len() {
        return Err("unclosed {binding}".into());
    }
    let b: String = chars[start..*i].iter().collect();
    *i += 1;
    let b = b.trim().to_string();
    if !b.starts_with('.') {
        return Err(format!("binding {{{b}}} must start with a dot, like {{.name}}"));
    }
    Ok(b)
}

pub fn lex(line: &str) -> Result<Lexed, String> {
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    let mut out = Lexed::default();
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '-' && chars.get(i + 1) == Some(&'-') && chars.get(i + 2).is_none_or(|c| c.is_whitespace()) {
            let rest: String = chars[i + 2..].iter().collect();
            out.comment = Some(rest.trim().to_string());
            break;
        }
        if c == '"' {
            out.toks.push(Tok::Str(read_str(&chars, &mut i)?));
            continue;
        }
        if c == '{' {
            out.toks.push(Tok::Bind(read_bind(&chars, &mut i)?));
            continue;
        }
        let start = i;
        while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '"' && chars[i] != '{' {
            i += 1;
        }
        let w: String = chars[start..i].iter().collect();
        if w == "->" {
            out.toks.push(Tok::Arrow);
            continue;
        }
        if let Some(k) = w.strip_suffix('=') {
            let v = match chars.get(i) {
                Some('"') => Tok::Str(read_str(&chars, &mut i)?),
                Some('{') => Tok::Bind(read_bind(&chars, &mut i)?),
                _ => return Err(format!("{k}= needs a value")),
            };
            out.toks.push(Tok::Kv(k.to_string(), Box::new(v)));
            continue;
        }
        if i < chars.len() && (chars[i] == '"' || chars[i] == '{') {
            return Err(format!("missing space before {} after {w}", chars[i]));
        }
        if let Some((k, v)) = w.split_once('=') {
            if k.is_empty() || v.is_empty() {
                return Err(format!("bad attribute {w}"));
            }
            out.toks.push(Tok::Kv(k.to_string(), Box::new(Tok::Word(v.to_string()))));
        } else {
            out.toks.push(Tok::Word(w));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lexes() {
        let l = lex(r#"#header row justify=between title="A \"b\"" name={.name} -> go x -- note"#).unwrap();
        assert_eq!(l.toks.len(), 8);
        assert_eq!(l.toks[0], Tok::Word("#header".into()));
        assert_eq!(l.toks[3], Tok::Kv("title".into(), Box::new(Tok::Str("A \"b\"".into()))));
        assert_eq!(l.toks[4], Tok::Kv("name".into(), Box::new(Tok::Bind(".name".into()))));
        assert_eq!(l.toks[5], Tok::Arrow);
        assert_eq!(l.comment.as_deref(), Some("note"));
        assert_eq!(join(&l.toks[..4]), r#"#header row justify=between title="A \"b\"""#);
    }
    #[test]
    fn errors() {
        assert!(lex(r#"text "open"#).is_err());
        assert!(lex("a={x}").is_err());
    }
}
