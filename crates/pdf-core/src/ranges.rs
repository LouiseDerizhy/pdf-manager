//! Page range syntax (SPEC 1.2).
//!
//! ```text
//! 1-3, 5, 8-end        items separated by commas or new lines; spaces ignored
//! n                    one page
//! a-b                  inclusive range; b < a gives the pages in reverse order (with a warning)
//! a-  /  a-end         to the last page
//! -b                   from page 1 to b
//! end, end-2           last page, two pages before the last
//! odd, even            every odd / even page
//! ```
//!
//! `end-N` always means "N pages before the last". Error and warning positions
//! are UTF-16 code-unit offsets into the input, so a web UI can highlight them directly.

use serde::Serialize;

/// One comma/newline separated item, resolved to concrete pages.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeItem {
    /// 1-based page numbers, in output order.
    pub pages: Vec<u32>,
    /// The item as typed, without surrounding whitespace.
    pub text: String,
    /// UTF-16 offsets `[start, end)` of `text` in the input.
    pub start: usize,
    pub end: usize,
    pub reversed: bool,
}

impl RangeItem {
    pub fn first(&self) -> u32 {
        self.pages.first().copied().unwrap_or(0)
    }
    pub fn last(&self) -> u32 {
        self.pages.last().copied().unwrap_or(0)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RangeWarning {
    /// `b-a` with b > a: pages come out in reverse order.
    Reversed {
        text: String,
        start: usize,
        end: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeList {
    pub items: Vec<RangeItem>,
    pub warnings: Vec<RangeWarning>,
}

impl RangeList {
    /// All pages of all items, concatenated in order.
    pub fn all_pages(&self) -> Vec<u32> {
        self.items
            .iter()
            .flat_map(|i| i.pages.iter().copied())
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RangeErrorKind {
    /// Nothing but separators and whitespace.
    Empty,
    PageZero,
    OutOfBounds {
        page: u64,
        total: u32,
    },
    /// `end-N` with N >= total.
    EndOffsetTooLarge {
        offset: u64,
        total: u32,
    },
    /// A token that is not a number, `end`, `odd`, `even` or `-`.
    UnknownToken,
    /// A lone `-`, or a dash with nothing usable around it.
    MissingBound,
    /// A valid item that selects no page, e.g. `even` in a one-page PDF.
    NoMatchingPages,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{}", self.message())]
pub struct RangeError {
    pub error: RangeErrorKind,
    /// The offending text.
    pub token: String,
    /// UTF-16 offsets `[start, end)` of `token` in the input.
    pub start: usize,
    pub end: usize,
}

impl RangeError {
    pub fn message(&self) -> String {
        match &self.error {
            RangeErrorKind::Empty => "Enter at least one page or range, for example 1-3, 5.".into(),
            RangeErrorKind::PageZero => "Page 0 does not exist. Pages start at 1.".into(),
            RangeErrorKind::OutOfBounds { page, total } => {
                format!("Page {page} is past the end: this PDF has {total} pages.")
            }
            RangeErrorKind::EndOffsetTooLarge { offset, total } => {
                format!("\"end-{offset}\" is before page 1: this PDF has {total} pages.")
            }
            RangeErrorKind::UnknownToken => format!(
                "\"{}\" is not a page or range. Use numbers like 1-3, 5, 8-end, odd or even.",
                self.token
            ),
            RangeErrorKind::NoMatchingPages => {
                format!("\"{}\" selects no pages in this PDF.", self.token)
            }
            RangeErrorKind::MissingBound => format!(
                "\"{}\" is incomplete. A range needs a page on at least one side of the dash.",
                self.token
            ),
        }
    }
}

/// Parse `input` against a document of `total` pages.
pub fn parse_ranges(input: &str, total: u32) -> Result<RangeList, RangeError> {
    let chars = Utf16Chars::new(input);
    let mut items = Vec::new();
    let mut warnings = Vec::new();

    for (a, b) in chars.split_items() {
        let (a, b) = chars.trim(a, b);
        if a == b {
            continue;
        }
        let item = parse_item(&chars, a, b, total)?;
        if item.reversed {
            warnings.push(RangeWarning::Reversed {
                text: item.text.clone(),
                start: item.start,
                end: item.end,
            });
        }
        items.push(item);
    }

    if items.is_empty() {
        return Err(RangeError {
            error: RangeErrorKind::Empty,
            token: input.to_string(),
            start: 0,
            end: chars.utf16_len(),
        });
    }
    Ok(RangeList { items, warnings })
}

// ---------------------------------------------------------------------------

/// The input as chars with their UTF-16 offsets. Indices below are char indices.
struct Utf16Chars<'a> {
    src: &'a str,
    chars: Vec<char>,
    /// `offsets[i]` = UTF-16 offset of char i; one extra entry for the end.
    offsets: Vec<usize>,
    /// Byte offset of each char, plus the end.
    bytes: Vec<usize>,
}

impl<'a> Utf16Chars<'a> {
    fn new(src: &'a str) -> Self {
        let mut chars = Vec::new();
        let mut offsets = Vec::new();
        let mut bytes = Vec::new();
        let mut u = 0;
        for (b, c) in src.char_indices() {
            chars.push(c);
            offsets.push(u);
            bytes.push(b);
            u += c.len_utf16();
        }
        offsets.push(u);
        bytes.push(src.len());
        Self {
            src,
            chars,
            offsets,
            bytes,
        }
    }

    fn utf16_len(&self) -> usize {
        *self.offsets.last().unwrap_or(&0)
    }

    fn text(&self, a: usize, b: usize) -> &'a str {
        &self.src[self.bytes[a]..self.bytes[b]]
    }

    fn split_items(&self) -> Vec<(usize, usize)> {
        let mut out = Vec::new();
        let mut start = 0;
        for (i, c) in self.chars.iter().enumerate() {
            if matches!(c, ',' | '\n' | '\r') {
                out.push((start, i));
                start = i + 1;
            }
        }
        out.push((start, self.chars.len()));
        out
    }

    fn trim(&self, mut a: usize, mut b: usize) -> (usize, usize) {
        while a < b && self.chars[a].is_whitespace() {
            a += 1;
        }
        while b > a && self.chars[b - 1].is_whitespace() {
            b -= 1;
        }
        (a, b)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Tok {
    Num(u64),
    End,
    Odd,
    Even,
    Dash,
}

#[derive(Debug, Clone, Copy)]
struct Spanned {
    tok: Tok,
    a: usize,
    b: usize,
}

fn err(chars: &Utf16Chars, kind: RangeErrorKind, a: usize, b: usize) -> RangeError {
    RangeError {
        error: kind,
        token: chars.text(a, b).to_string(),
        start: chars.offsets[a],
        end: chars.offsets[b],
    }
}

fn lex(chars: &Utf16Chars, a: usize, b: usize) -> Result<Vec<Spanned>, RangeError> {
    let mut toks = Vec::new();
    let mut i = a;
    while i < b {
        let c = chars.chars[i];
        if c.is_whitespace() {
            i += 1;
        } else if c.is_ascii_digit() {
            let s = i;
            while i < b && chars.chars[i].is_ascii_digit() {
                i += 1;
            }
            // Saturate absurdly long numbers: they are out of bounds anyway.
            let n = chars.text(s, i).parse::<u64>().unwrap_or(u64::MAX);
            toks.push(Spanned {
                tok: Tok::Num(n),
                a: s,
                b: i,
            });
        } else if c == '-' || c == '\u{2013}' || c == '\u{2014}' {
            // Accept en/em dashes too: they appear when ranges are pasted from documents.
            toks.push(Spanned {
                tok: Tok::Dash,
                a: i,
                b: i + 1,
            });
            i += 1;
        } else if c.is_alphabetic() {
            let s = i;
            while i < b && chars.chars[i].is_alphabetic() {
                i += 1;
            }
            let word = chars.text(s, i).to_ascii_lowercase();
            let tok = match word.as_str() {
                "end" => Tok::End,
                "odd" => Tok::Odd,
                "even" => Tok::Even,
                _ => return Err(err(chars, RangeErrorKind::UnknownToken, s, i)),
            };
            toks.push(Spanned { tok, a: s, b: i });
        } else {
            return Err(err(chars, RangeErrorKind::UnknownToken, i, i + 1));
        }
    }
    Ok(toks)
}

#[derive(Debug, Clone, Copy)]
enum Bound {
    Page(u64),
    EndMinus(u64),
}

/// Parse a bound at `toks[i..]`, returning it, its char span and the next index.
fn parse_bound(toks: &[Spanned], i: usize) -> Option<(Bound, usize, usize, usize)> {
    match toks.get(i)?.tok {
        Tok::Num(n) => Some((Bound::Page(n), toks[i].a, toks[i].b, i + 1)),
        Tok::End => {
            // Greedy: `end-N` is an offset from the last page.
            if let (Some(d), Some(n)) = (toks.get(i + 1), toks.get(i + 2))
                && d.tok == Tok::Dash
                && let Tok::Num(k) = n.tok
            {
                return Some((Bound::EndMinus(k), toks[i].a, n.b, i + 3));
            }
            Some((Bound::EndMinus(0), toks[i].a, toks[i].b, i + 1))
        }
        _ => None,
    }
}

fn resolve(
    chars: &Utf16Chars,
    bound: Bound,
    a: usize,
    b: usize,
    total: u32,
) -> Result<u32, RangeError> {
    match bound {
        Bound::Page(0) => Err(err(chars, RangeErrorKind::PageZero, a, b)),
        Bound::Page(n) if n > total as u64 => Err(err(
            chars,
            RangeErrorKind::OutOfBounds { page: n, total },
            a,
            b,
        )),
        Bound::Page(n) => Ok(n as u32),
        Bound::EndMinus(k) if k >= total as u64 => Err(err(
            chars,
            if total == 0 {
                RangeErrorKind::OutOfBounds { page: 1, total }
            } else {
                RangeErrorKind::EndOffsetTooLarge { offset: k, total }
            },
            a,
            b,
        )),
        Bound::EndMinus(k) => Ok(total - k as u32),
    }
}

fn parse_item(chars: &Utf16Chars, a: usize, b: usize, total: u32) -> Result<RangeItem, RangeError> {
    let toks = lex(chars, a, b)?;
    let make = |pages: Vec<u32>, reversed: bool| RangeItem {
        pages,
        text: chars.text(a, b).to_string(),
        start: chars.offsets[a],
        end: chars.offsets[b],
        reversed,
    };
    let extra = |i: usize| {
        let t = &toks[i];
        let kind = if t.tok == Tok::Dash {
            RangeErrorKind::MissingBound
        } else {
            RangeErrorKind::UnknownToken
        };
        // Point at everything from the unexpected token to the end of the item.
        err(chars, kind, t.a, toks.last().map_or(t.b, |l| l.b))
    };

    // odd / even stand alone.
    if let Some(first) = toks.first()
        && matches!(first.tok, Tok::Odd | Tok::Even)
    {
        if toks.len() > 1 {
            return Err(extra(1));
        }
        let rem = if first.tok == Tok::Odd { 1 } else { 0 };
        let pages: Vec<u32> = (1..=total).filter(|p| p % 2 == rem).collect();
        if pages.is_empty() {
            return Err(err(chars, RangeErrorKind::NoMatchingPages, a, b));
        }
        return Ok(make(pages, false));
    }

    let mut i = 0;
    let lhs = parse_bound(&toks, i);
    if let Some((_, _, _, next)) = lhs {
        i = next;
    }

    let has_dash = toks.get(i).is_some_and(|t| t.tok == Tok::Dash);
    if !has_dash {
        let Some((bound, ba, bb, _)) = lhs else {
            return Err(extra(0));
        };
        if i < toks.len() {
            return Err(extra(i));
        }
        let p = resolve(chars, bound, ba, bb, total)?;
        return Ok(make(vec![p], false));
    }

    let dash = toks[i];
    i += 1;
    let rhs = parse_bound(&toks, i);
    if let Some((_, _, _, next)) = rhs {
        i = next;
    }
    if i < toks.len() {
        return Err(extra(i));
    }

    let from = match lhs {
        Some((bound, ba, bb, _)) => Some(resolve(chars, bound, ba, bb, total)?),
        None => None,
    };
    let to = match rhs {
        Some((bound, ba, bb, _)) => Some(resolve(chars, bound, ba, bb, total)?),
        None => None,
    };
    let (from, to) = match (from, to) {
        (None, None) => {
            return Err(err(chars, RangeErrorKind::MissingBound, dash.a, dash.b));
        }
        (Some(f), None) => (f, total),
        (None, Some(t)) => (1, t),
        (Some(f), Some(t)) => (f, t),
    };

    if from <= to {
        Ok(make((from..=to).collect(), false))
    } else {
        Ok(make((to..=from).rev().collect(), true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pages(input: &str, total: u32) -> Vec<Vec<u32>> {
        parse_ranges(input, total)
            .unwrap()
            .items
            .into_iter()
            .map(|i| i.pages)
            .collect()
    }

    fn kind(input: &str, total: u32) -> RangeErrorKind {
        parse_ranges(input, total).unwrap_err().error
    }

    #[test]
    fn spec_example() {
        assert_eq!(
            pages("1-3, 5, 8-end", 10),
            vec![vec![1, 2, 3], vec![5], vec![8, 9, 10]]
        );
    }

    #[test]
    fn open_ranges_and_end() {
        assert_eq!(pages("8-", 10), vec![vec![8, 9, 10]]);
        assert_eq!(pages("-3", 10), vec![vec![1, 2, 3]]);
        assert_eq!(pages("end", 10), vec![vec![10]]);
        assert_eq!(pages("end-2", 10), vec![vec![8]]);
        assert_eq!(pages("end-2-end", 10), vec![vec![8, 9, 10]]);
        assert_eq!(pages("5-end-1", 10), vec![vec![5, 6, 7, 8, 9]]);
        assert_eq!(pages("END", 3), vec![vec![3]]);
        assert_eq!(pages("end-", 3), vec![vec![3]]);
    }

    #[test]
    fn odd_even() {
        assert_eq!(pages("odd", 5), vec![vec![1, 3, 5]]);
        assert_eq!(pages("even", 5), vec![vec![2, 4]]);
        assert_eq!(pages("Even", 2), vec![vec![2]]);
        assert_eq!(kind("even", 1), RangeErrorKind::NoMatchingPages);
    }

    #[test]
    fn separators_and_spaces() {
        assert_eq!(
            pages(" 1 - 2 ,\n4\r\n,, 6 ", 6),
            vec![vec![1, 2], vec![4], vec![6]]
        );
        assert_eq!(pages("1\u{2013}3", 5), vec![vec![1, 2, 3]]);
    }

    #[test]
    fn reversed_range_warns() {
        let r = parse_ranges("5-3", 10).unwrap();
        assert_eq!(r.items[0].pages, vec![5, 4, 3]);
        assert!(r.items[0].reversed);
        assert_eq!(
            r.warnings,
            vec![RangeWarning::Reversed {
                text: "5-3".into(),
                start: 0,
                end: 3
            }]
        );
    }

    #[test]
    fn errors_are_specific() {
        assert_eq!(kind("", 5), RangeErrorKind::Empty);
        assert_eq!(kind(" , \n ", 5), RangeErrorKind::Empty);
        assert_eq!(kind("0", 5), RangeErrorKind::PageZero);
        assert_eq!(kind("0-2", 5), RangeErrorKind::PageZero);
        assert_eq!(
            kind("1-52", 50),
            RangeErrorKind::OutOfBounds {
                page: 52,
                total: 50
            }
        );
        assert_eq!(
            kind("end-60", 50),
            RangeErrorKind::EndOffsetTooLarge {
                offset: 60,
                total: 50
            }
        );
        assert_eq!(kind("abc", 5), RangeErrorKind::UnknownToken);
        assert_eq!(kind("1.5", 5), RangeErrorKind::UnknownToken);
        assert_eq!(kind("1 3", 5), RangeErrorKind::UnknownToken);
        assert_eq!(kind("-", 5), RangeErrorKind::MissingBound);
        assert_eq!(kind("1-2-3", 5), RangeErrorKind::MissingBound);
        assert_eq!(kind("odd 3", 5), RangeErrorKind::UnknownToken);
        assert!(matches!(
            kind("99999999999999999999999", 5),
            RangeErrorKind::OutOfBounds { .. }
        ));
    }

    #[test]
    fn error_positions_point_at_the_token() {
        let e = parse_ranges("1-3, 5, x7", 10).unwrap_err();
        assert_eq!((e.start, e.end, e.token.as_str()), (8, 9, "x"));

        let e = parse_ranges("1, 52", 50).unwrap_err();
        assert_eq!((e.start, e.end, e.token.as_str()), (3, 5, "52"));
        assert_eq!(
            e.to_string(),
            "Page 52 is past the end: this PDF has 50 pages."
        );

        // UTF-16 offsets: the emoji counts as two code units.
        let e = parse_ranges("😀, 1", 5).unwrap_err();
        assert_eq!((e.start, e.end), (0, 2));
        let e = parse_ranges("1,😀,99", 5).unwrap_err();
        assert_eq!((e.start, e.end), (2, 4));
        let e = parse_ranges("1, 2 ,99", 5).unwrap_err();
        assert_eq!((e.start, e.end), (6, 8));
    }

    #[test]
    fn item_offsets() {
        let r = parse_ranges("  1-3 ,\n 7", 10).unwrap();
        assert_eq!((r.items[0].start, r.items[0].end), (2, 5));
        assert_eq!(r.items[0].text, "1-3");
        assert_eq!((r.items[1].start, r.items[1].end), (9, 10));
    }
}
