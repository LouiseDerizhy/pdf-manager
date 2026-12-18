//! Output file naming from a textarea (SPEC 1.3).
//!
//! One line per output: `Name` or `Name | 4-9` (a TAB works like `|`, so a two-column
//! paste from a spreadsheet just works). Empty lines are ignored. Names may contain
//! placeholders: `{original} {n} {n:03} {start} {end} {pages} {date} {bookmark}`.
//! Every final name is sanitized for Windows/macOS/Linux/Android and made unique.

use serde::{Deserialize, Serialize};

/// Default pattern for outputs without a line of their own.
pub const DEFAULT_PATTERN: &str = "{original}_part{n:02}";

/// Maximum length of a final file name, extension included (in chars).
pub const MAX_NAME_LEN: usize = 200;

const EXT: &str = ".pdf";

/// One non-empty line of the textarea.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameLine {
    /// 1-based line number in the textarea (empty lines count).
    pub line: usize,
    /// Name part, trimmed. May be empty when the line is only `| 4-9`.
    pub name: String,
    /// Range part after `|` or TAB, trimmed, if present.
    pub range: Option<String>,
}

/// What an output covers; used to fill placeholders.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputInfo {
    pub start: u32,
    pub end: u32,
    pub pages: u32,
    #[serde(default)]
    pub bookmark: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamingContext {
    /// Source file name without extension.
    pub original: String,
    /// Today as `YYYY-MM-DD`; supplied by the caller so this crate stays deterministic.
    pub date: String,
    /// Pattern for outputs without a line. Usually [`DEFAULT_PATTERN`].
    pub default_pattern: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedName {
    /// Final file name, with `.pdf`.
    pub file_name: String,
    /// Textarea line the name came from; `None` when the default pattern was used.
    pub line: Option<usize>,
    /// Characters were replaced, a reserved name was escaped or the name was shortened.
    pub sanitized: bool,
    /// A ` (2)`-style suffix was added because the name was already taken in this batch.
    pub deduplicated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum NamingWarning {
    /// Fewer lines than outputs: the rest use the default pattern.
    DefaultNamesUsed { count: usize },
    /// More lines than outputs: these line numbers are not used.
    UnusedLines { lines: Vec<usize> },
    /// Names that collided in this batch got ` (2)`, ` (3)`, ...
    DuplicatesRenamed { count: usize },
    /// Placeholder not recognised; kept as typed.
    UnknownPlaceholder { placeholder: String },
    /// A line produced an empty name after sanitizing; the default pattern was used.
    EmptyName { line: usize },
    /// Names were changed to be valid file names.
    Sanitized { count: usize },
}

impl NamingWarning {
    pub fn message(&self) -> String {
        match self {
            Self::DefaultNamesUsed { count } => format!(
                "{count} output{} use{} the default name.",
                plural(*count),
                if *count == 1 { "s" } else { "" }
            ),
            Self::UnusedLines { lines } => format!(
                "{} line{} not used: there are more names than output files.",
                lines.len(),
                if lines.len() == 1 { " is" } else { "s are" }
            ),
            Self::DuplicatesRenamed { count } => format!(
                "{count} duplicate name{} got a number added.",
                plural(*count)
            ),
            Self::UnknownPlaceholder { placeholder } => {
                format!("{{{placeholder}}} is not a known placeholder and was kept as text.")
            }
            Self::EmptyName { line } => {
                format!("Line {line} has no usable name, so the default name is used.")
            }
            Self::Sanitized { count } => format!(
                "{count} name{} changed to be a valid file name.",
                if *count == 1 { " was" } else { "s were" }
            ),
        }
    }
}

fn plural(n: usize) -> &'static str {
    if n == 1 { "" } else { "s" }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NamingResult {
    pub names: Vec<ResolvedName>,
    pub warnings: Vec<NamingWarning>,
}

/// Split the textarea into non-empty lines, separating `name | range` / `name<TAB>range`.
pub fn parse_lines(text: &str) -> Vec<NameLine> {
    text.lines()
        .enumerate()
        .filter_map(|(i, raw)| {
            let raw = raw.trim();
            if raw.is_empty() {
                return None;
            }
            let (name, range) = match raw.find(['|', '\t']) {
                Some(pos) => {
                    let r = raw[pos + 1..].trim();
                    (
                        raw[..pos].trim(),
                        if r.is_empty() {
                            None
                        } else {
                            Some(r.to_string())
                        },
                    )
                }
                None => (raw, None),
            };
            Some(NameLine {
                line: i + 1,
                name: name.to_string(),
                range,
            })
        })
        .collect()
}

/// Resolve one final file name per output.
pub fn resolve_names(text: &str, outputs: &[OutputInfo], ctx: &NamingContext) -> NamingResult {
    let lines = parse_lines(text);
    let mut warnings = Vec::new();
    let mut unknown: Vec<String> = Vec::new();
    let mut names = Vec::with_capacity(outputs.len());
    let mut defaults = 0;
    let mut sanitized_count = 0;

    for (idx, out) in outputs.iter().enumerate() {
        let n = idx as u32 + 1;
        let line = lines.get(idx).filter(|l| !l.name.is_empty());
        let (raw, from_line) = match line {
            Some(l) => (render(&l.name, n, out, ctx, &mut unknown), Some(l.line)),
            None => {
                defaults += 1;
                (
                    render(&ctx.default_pattern, n, out, ctx, &mut unknown),
                    None,
                )
            }
        };
        let (mut stem, mut changed) = sanitize_stem(&raw);
        let mut line_used = from_line;
        if stem.is_empty() {
            if let Some(l) = from_line {
                warnings.push(NamingWarning::EmptyName { line: l });
                defaults += 1;
            }
            let fallback = render(&ctx.default_pattern, n, out, ctx, &mut unknown);
            (stem, changed) = sanitize_stem(&fallback);
            if stem.is_empty() {
                let (orig, _) = sanitize_stem(&ctx.original);
                stem = if orig.is_empty() {
                    format!("part{n:02}")
                } else {
                    format!("{orig}_part{n:02}")
                };
            }
            line_used = None;
        }
        if changed {
            sanitized_count += 1;
        }
        names.push(ResolvedName {
            file_name: stem,
            line: line_used,
            sanitized: changed,
            deduplicated: false,
        });
    }

    if defaults > 0 {
        warnings.insert(0, NamingWarning::DefaultNamesUsed { count: defaults });
    }
    if lines.len() > outputs.len() {
        warnings.push(NamingWarning::UnusedLines {
            lines: lines[outputs.len()..].iter().map(|l| l.line).collect(),
        });
    }

    let dupes = dedupe(&mut names);
    if dupes > 0 {
        warnings.push(NamingWarning::DuplicatesRenamed { count: dupes });
    }
    if sanitized_count > 0 {
        warnings.push(NamingWarning::Sanitized {
            count: sanitized_count,
        });
    }
    for p in unknown {
        warnings.push(NamingWarning::UnknownPlaceholder { placeholder: p });
    }

    for name in &mut names {
        name.file_name.push_str(EXT);
    }
    NamingResult { names, warnings }
}

/// Generate textarea content from a pattern ("Fill from pattern" button).
pub fn fill_from_pattern(pattern: &str, outputs: &[OutputInfo], ctx: &NamingContext) -> String {
    let mut unknown = Vec::new();
    outputs
        .iter()
        .enumerate()
        .map(|(i, o)| render(pattern, i as u32 + 1, o, ctx, &mut unknown))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Expand placeholders. Unknown ones are kept literally and recorded in `unknown`.
pub fn render(
    template: &str,
    n: u32,
    out: &OutputInfo,
    ctx: &NamingContext,
    unknown: &mut Vec<String>,
) -> String {
    let mut s = String::with_capacity(template.len() + 16);
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        s.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let Some(close) = after.find('}') else {
            s.push_str(&rest[open..]);
            return s;
        };
        let inner = &after[..close];
        match expand(inner, n, out, ctx) {
            Some(v) => s.push_str(&v),
            None => {
                if !unknown.iter().any(|u| u == inner) {
                    unknown.push(inner.to_string());
                }
                s.push('{');
                s.push_str(inner);
                s.push('}');
            }
        }
        rest = &after[close + 1..];
    }
    s.push_str(rest);
    s
}

fn expand(inner: &str, n: u32, out: &OutputInfo, ctx: &NamingContext) -> Option<String> {
    let (key, fmt) = match inner.split_once(':') {
        Some((k, f)) => (k.trim(), Some(f.trim())),
        None => (inner.trim(), None),
    };
    let num = match key {
        "n" => Some(n),
        "start" => Some(out.start),
        "end" => Some(out.end),
        "pages" => Some(out.pages),
        _ => None,
    };
    if let Some(v) = num {
        let width = match fmt {
            None => 0,
            // `{n:03}` and `{n:3}` both mean "pad with zeros to 3 digits".
            Some(f) if !f.is_empty() && f.len() <= 2 && f.bytes().all(|b| b.is_ascii_digit()) => {
                f.parse::<usize>().ok()?
            }
            Some(_) => return None,
        };
        return Some(format!("{v:0width$}"));
    }
    if fmt.is_some() {
        return None;
    }
    match key {
        "original" => Some(ctx.original.clone()),
        "date" => Some(ctx.date.clone()),
        "bookmark" => Some(out.bookmark.clone().unwrap_or_default()),
        _ => None,
    }
}

const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Sanitize a full file name (adds `.pdf`). Exposed for single-output cases.
pub fn sanitize_file_name(name: &str) -> String {
    let (stem, _) = sanitize_stem(name);
    let stem = if stem.is_empty() {
        "untitled".into()
    } else {
        stem
    };
    format!("{stem}{EXT}")
}

/// Returns the sanitized stem (no extension) and whether anything changed
/// apart from trimming whitespace and a typed `.pdf`.
fn sanitize_stem(raw: &str) -> (String, bool) {
    let trimmed = raw.trim();
    let without_ext = strip_pdf_ext(trimmed).trim_end();
    let mut changed = false;

    let mut s: String = without_ext
        .chars()
        .map(|c| {
            if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() {
                changed = true;
                '_'
            } else {
                c
            }
        })
        .collect();

    let before = s.len();
    trim_trailing_dots_spaces(&mut s);
    // Leading spaces are hidden in most file managers; trim them too.
    let t = s.trim_start().to_string();
    if t.len() != before {
        changed = true;
    }
    s = t;

    // Windows reserves CON, NUL, COM1, ... with any extension ("CON.backup" too).
    let base = s.split('.').next().unwrap_or("").trim_end();
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(base)) {
        s.insert(base.len(), '_');
        changed = true;
    }

    let max_stem = MAX_NAME_LEN - EXT.len();
    if s.chars().count() > max_stem {
        s = s.chars().take(max_stem).collect();
        trim_trailing_dots_spaces(&mut s);
        changed = true;
    }
    (s, changed)
}

fn strip_pdf_ext(s: &str) -> &str {
    let n = s.len();
    if n >= EXT.len()
        && s.is_char_boundary(n - EXT.len())
        && s[n - EXT.len()..].eq_ignore_ascii_case(EXT)
    {
        &s[..n - EXT.len()]
    } else {
        s
    }
}

fn trim_trailing_dots_spaces(s: &mut String) {
    while s.ends_with(['.', ' ']) {
        s.pop();
    }
}

/// Make stems unique (case-insensitively, as on Windows/macOS). Returns how many were renamed.
fn dedupe(names: &mut [ResolvedName]) -> usize {
    use std::collections::HashSet;
    let mut taken: HashSet<String> = HashSet::new();
    // Names as typed have priority: reserve all of them first so " (2)" never steals one.
    let originals: Vec<String> = names.iter().map(|n| n.file_name.to_lowercase()).collect();
    let mut renamed = 0;
    for (i, name) in names.iter_mut().enumerate() {
        let key = &originals[i];
        if taken.insert(key.clone()) {
            continue;
        }
        let max_stem = MAX_NAME_LEN - EXT.len();
        let mut k = 2;
        loop {
            let suffix = format!(" ({k})");
            let room = max_stem.saturating_sub(suffix.chars().count());
            let mut base: String = name.file_name.chars().take(room).collect();
            trim_trailing_dots_spaces(&mut base);
            let candidate = format!("{base}{suffix}");
            let ckey = candidate.to_lowercase();
            if !taken.contains(&ckey) && !originals.contains(&ckey) {
                taken.insert(ckey);
                name.file_name = candidate;
                name.deduplicated = true;
                renamed += 1;
                break;
            }
            k += 1;
        }
    }
    renamed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> NamingContext {
        NamingContext {
            original: "report".into(),
            date: "2026-12-19".into(),
            default_pattern: DEFAULT_PATTERN.into(),
        }
    }

    fn outs(n: usize) -> Vec<OutputInfo> {
        (0..n as u32)
            .map(|i| OutputInfo {
                start: i * 2 + 1,
                end: i * 2 + 2,
                pages: 2,
                bookmark: None,
            })
            .collect()
    }

    fn files(r: &NamingResult) -> Vec<&str> {
        r.names.iter().map(|n| n.file_name.as_str()).collect()
    }

    #[test]
    fn parses_lines_pipes_and_tabs() {
        let l = parse_lines("Intro | 1-3\n\n  Body\t4-9  \nAppendix|\n| 10-end\n");
        assert_eq!(
            l,
            vec![
                NameLine {
                    line: 1,
                    name: "Intro".into(),
                    range: Some("1-3".into())
                },
                NameLine {
                    line: 3,
                    name: "Body".into(),
                    range: Some("4-9".into())
                },
                NameLine {
                    line: 4,
                    name: "Appendix".into(),
                    range: None
                },
                NameLine {
                    line: 5,
                    name: "".into(),
                    range: Some("10-end".into())
                },
            ]
        );
        // Windows line endings
        assert_eq!(parse_lines("a\r\nb\r\n").len(), 2);
    }

    #[test]
    fn names_in_order_with_pdf_added_once() {
        let r = resolve_names("Intro\nChapter one.pdf\nEnd.PDF", &outs(3), &ctx());
        assert_eq!(files(&r), vec!["Intro.pdf", "Chapter one.pdf", "End.pdf"]);
        assert!(r.warnings.is_empty());
        assert_eq!(r.names[1].line, Some(2));
    }

    #[test]
    fn fewer_lines_use_default_pattern() {
        let r = resolve_names("Only one", &outs(4), &ctx());
        assert_eq!(
            files(&r),
            vec![
                "Only one.pdf",
                "report_part02.pdf",
                "report_part03.pdf",
                "report_part04.pdf"
            ]
        );
        assert_eq!(
            r.warnings,
            vec![NamingWarning::DefaultNamesUsed { count: 3 }]
        );
        assert_eq!(r.warnings[0].message(), "3 outputs use the default name.");
        assert_eq!(r.names[1].line, None);
    }

    #[test]
    fn more_lines_are_reported() {
        let r = resolve_names("a\nb\n\nc\nd", &outs(2), &ctx());
        assert_eq!(files(&r), vec!["a.pdf", "b.pdf"]);
        assert_eq!(
            r.warnings,
            vec![NamingWarning::UnusedLines { lines: vec![4, 5] }]
        );
        assert_eq!(
            r.warnings[0].message(),
            "2 lines are not used: there are more names than output files."
        );
    }

    #[test]
    fn placeholders() {
        let o = [OutputInfo {
            start: 8,
            end: 12,
            pages: 5,
            bookmark: Some("Chapter 2".into()),
        }];
        let r = resolve_names(
            "{original}-{n}-{n:03}-{start}-{end}-{pages}-{date}-{bookmark}",
            &o,
            &ctx(),
        );
        assert_eq!(
            files(&r),
            vec!["report-1-001-8-12-5-2026-12-19-Chapter 2.pdf"]
        );
        assert!(r.warnings.is_empty());
        assert_eq!(render("{start:4}", 1, &o[0], &ctx(), &mut vec![]), "0008");
    }

    #[test]
    fn unknown_placeholder_kept_and_warned() {
        let mut unknown = vec![];
        assert_eq!(
            render(
                "{nope} {n:x} {date:03} {open",
                1,
                &outs(1)[0],
                &ctx(),
                &mut unknown
            ),
            "{nope} {n:x} {date:03} {open"
        );
        assert_eq!(unknown, vec!["nope", "n:x", "date:03"]);
        let r = resolve_names("x{foo}", &outs(1), &ctx());
        assert!(r.warnings.contains(&NamingWarning::UnknownPlaceholder {
            placeholder: "foo".into()
        }));
    }

    #[test]
    fn sanitizes_illegal_characters() {
        let r = resolve_names("a\\b/c:d*e?f\"g<h>i\u{7}j. . ", &outs(1), &ctx());
        assert_eq!(files(&r), vec!["a_b_c_d_e_f_g_h_i_j.pdf"]);
        assert!(r.names[0].sanitized);
        assert!(r.warnings.contains(&NamingWarning::Sanitized { count: 1 }));
    }

    #[test]
    fn pipe_is_a_separator_not_part_of_name() {
        let l = parse_lines("a|b|c");
        assert_eq!(l[0].name, "a");
        assert_eq!(l[0].range.as_deref(), Some("b|c"));
    }

    #[test]
    fn reserved_windows_names() {
        for (input, expected) in [
            ("CON", "CON_.pdf"),
            ("nul", "nul_.pdf"),
            ("Com1.pdf", "Com1_.pdf"),
            ("LPT9.backup", "LPT9_.backup.pdf"),
            ("CONSOLE", "CONSOLE.pdf"),
            ("COM10", "COM10.pdf"),
        ] {
            assert_eq!(sanitize_file_name(input), expected, "{input}");
        }
    }

    #[test]
    fn length_is_capped_at_200() {
        let long = "x".repeat(500);
        let r = resolve_names(&long, &outs(1), &ctx());
        assert_eq!(r.names[0].file_name.chars().count(), MAX_NAME_LEN);
        assert!(r.names[0].file_name.ends_with(".pdf"));
        // multi-byte chars count as chars, not bytes
        let r = resolve_names(&"é".repeat(300), &outs(1), &ctx());
        assert_eq!(r.names[0].file_name.chars().count(), MAX_NAME_LEN);
    }

    #[test]
    fn empty_after_sanitize_falls_back_to_default() {
        let r = resolve_names("...\nok", &outs(2), &ctx());
        assert_eq!(files(&r), vec!["report_part01.pdf", "ok.pdf"]);
        assert!(r.warnings.contains(&NamingWarning::EmptyName { line: 1 }));
    }

    #[test]
    fn duplicates_get_numbered() {
        let r = resolve_names("Doc\ndoc\nDoc\nDoc (2)", &outs(4), &ctx());
        // "Doc (2)" was typed explicitly, so the generated suffixes skip it.
        assert_eq!(
            files(&r),
            vec!["Doc.pdf", "doc (3).pdf", "Doc (4).pdf", "Doc (2).pdf"]
        );
        assert!(
            r.warnings
                .contains(&NamingWarning::DuplicatesRenamed { count: 2 })
        );
        assert!(r.names[1].deduplicated && !r.names[0].deduplicated);
    }

    #[test]
    fn duplicate_suffix_respects_length_cap() {
        let long = "y".repeat(300);
        let r = resolve_names(&format!("{long}\n{long}"), &outs(2), &ctx());
        assert_eq!(r.names[1].file_name.chars().count(), MAX_NAME_LEN);
        assert!(r.names[1].file_name.ends_with(" (2).pdf"));
    }

    #[test]
    fn range_only_lines_use_default_name() {
        let r = resolve_names("| 1-2\nNamed | 3-4", &outs(2), &ctx());
        assert_eq!(files(&r), vec!["report_part01.pdf", "Named.pdf"]);
        assert_eq!(
            r.warnings,
            vec![NamingWarning::DefaultNamesUsed { count: 1 }]
        );
    }

    #[test]
    fn fill_from_pattern_generates_lines() {
        assert_eq!(
            fill_from_pattern("Part {n} ({start}-{end})", &outs(2), &ctx()),
            "Part 1 (1-2)\nPart 2 (3-4)"
        );
    }
}
