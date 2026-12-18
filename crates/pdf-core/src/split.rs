//! Splitting: execute page groups into separate documents.
//!
//! The plan layer (modes, names, preview) lives on top of [`split_groups`].

use crate::error::{PdfError, Result, guard};
use crate::extract::{ExtractOptions, extract_pages, save};
use crate::inspect::load_document;
use crate::progress::{Progress, ProgressSink};

/// Split `input` into one document per group of 1-based pages.
///
/// Each finished output is handed to `on_output(index, bytes)` right away so the
/// caller can write it and drop it: memory use stays at one output at a time.
/// Cancellation is checked before every page.
pub fn split_groups(
    input: &[u8],
    password: Option<&str>,
    groups: &[Vec<u32>],
    opts: ExtractOptions,
    sink: &dyn ProgressSink,
    on_output: &mut dyn FnMut(usize, Vec<u8>) -> Result<()>,
) -> Result<()> {
    if groups.is_empty() {
        return Err(PdfError::InvalidPlan {
            message: "Nothing to split: the plan has no outputs.".into(),
        });
    }
    let doc = load_document(input, password)?;
    let total: u64 = groups.iter().map(|g| g.len() as u64).sum();
    let mut done = 0u64;
    sink.report(Progress {
        done,
        total,
        stage: "split",
        output: None,
    });
    for (i, pages) in groups.iter().enumerate() {
        for _ in pages {
            sink.check()?;
        }
        let bytes = guard(|| save(extract_pages(&doc, pages, opts)?))?;
        sink.check()?;
        on_output(i, bytes)?;
        done += pages.len() as u64;
        sink.report(Progress {
            done,
            total,
            stage: "split",
            output: Some(i),
        });
    }
    Ok(())
}

/// One group per page: `[[1], [2], ..., [n]]`.
pub fn per_page_groups(page_count: u32) -> Vec<Vec<u32>> {
    (1..=page_count).map(|p| vec![p]).collect()
}

// ---------------------------------------------------------------------------
// Plan layer: modes → page groups → names. Pure: no file access, cheap to call
// on every keystroke.
// ---------------------------------------------------------------------------

use serde::{Deserialize, Serialize};

use crate::inspect::OutlineEntry;
use crate::naming::{self, NamingContext, NamingWarning, OutputInfo};
use crate::ranges::{RangeWarning, parse_ranges};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "mode",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SplitMode {
    /// One output per range item: `1-3, 5, 8-end` → 3 files.
    Ranges { ranges: String },
    /// All range items into a single file (also covers `odd` / `even`).
    Extract { ranges: String },
    /// Consecutive chunks of `n` pages.
    EveryN { n: u32 },
    /// `parts` chunks as equal as possible; the remainder goes to the first parts.
    EqualParts { parts: u32 },
    /// Cut after the listed pages: `3, 7` → [1-3], [4-7], [8-end].
    CutAfter { pages: String },
    /// One file per page.
    PerPage,
    /// One file per outline entry at `level` or above (1 = chapters).
    Bookmarks { level: usize },
    /// The names textarea defines the outputs: `Name | 4-9` per line.
    List,
    /// Groups computed elsewhere, e.g. by [`crate::size_groups`].
    Groups { groups: Vec<Vec<u32>> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitRequest {
    pub mode: SplitMode,
    /// Names textarea content.
    #[serde(default)]
    pub names: String,
    pub naming: NamingContext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedOutput {
    /// 1-based pages in output order.
    pub pages: Vec<u32>,
    pub start: u32,
    pub end: u32,
    pub page_count: u32,
    pub file_name: String,
    /// Names textarea line used for the name, if any.
    pub line: Option<usize>,
    pub sanitized: bool,
    pub deduplicated: bool,
    pub bookmark: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "source", rename_all = "camelCase")]
pub enum PlanWarning {
    Range(RangeWarning),
    Naming(NamingWarning),
    /// "Cut after" the last page does nothing and was ignored.
    #[serde(rename_all = "camelCase")]
    CutIgnored {
        page: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitPlan {
    pub outputs: Vec<PlannedOutput>,
    pub warnings: Vec<PlanWarning>,
    pub total_pages: u32,
}

impl SplitPlan {
    pub fn groups(&self) -> Vec<Vec<u32>> {
        self.outputs.iter().map(|o| o.pages.clone()).collect()
    }
    pub fn names(&self) -> Vec<String> {
        self.outputs.iter().map(|o| o.file_name.clone()).collect()
    }
}

fn invalid(message: impl Into<String>) -> PdfError {
    PdfError::InvalidPlan {
        message: message.into(),
    }
}

/// Build the plan for `req` on a document with `total` pages and `outline`.
pub fn preview_split(
    total: u32,
    outline: &[OutlineEntry],
    req: &SplitRequest,
) -> Result<SplitPlan> {
    if total == 0 {
        return Err(PdfError::NoPages);
    }
    let mut warnings = Vec::new();
    let mut bookmarks: Vec<Option<String>> = Vec::new();
    let mut naming_text = req.names.clone();

    let groups: Vec<Vec<u32>> = match &req.mode {
        SplitMode::Ranges { ranges } => {
            let list = parse_ranges(ranges, total)?;
            warnings.extend(list.warnings.iter().cloned().map(PlanWarning::Range));
            list.items.into_iter().map(|i| i.pages).collect()
        }
        SplitMode::Extract { ranges } => {
            let list = parse_ranges(ranges, total)?;
            warnings.extend(list.warnings.iter().cloned().map(PlanWarning::Range));
            vec![list.all_pages()]
        }
        SplitMode::EveryN { n } => {
            if *n == 0 {
                return Err(invalid(
                    "Enter how many pages each file should have (1 or more).",
                ));
            }
            chunks((1..=total).collect(), *n as usize)
        }
        SplitMode::EqualParts { parts } => {
            if *parts == 0 {
                return Err(invalid("Enter how many files to make (1 or more)."));
            }
            if *parts > total {
                return Err(invalid(format!(
                    "This PDF has {total} pages, so it can be split into at most {total} files."
                )));
            }
            equal_parts(total, *parts)
        }
        SplitMode::CutAfter { pages } => {
            let list = parse_ranges(pages, total)?;
            let mut cuts: Vec<u32> = Vec::new();
            for item in &list.items {
                if item.pages.len() != 1 {
                    return Err(invalid(format!(
                        "\"{}\" is a range. List single pages to cut after, for example 3, 7.",
                        item.text
                    )));
                }
                cuts.push(item.pages[0]);
            }
            cuts.sort_unstable();
            cuts.dedup();
            if cuts.last() == Some(&total) {
                cuts.pop();
                warnings.push(PlanWarning::CutIgnored { page: total });
            }
            let mut groups = Vec::new();
            let mut start = 1;
            for c in cuts.into_iter().chain([total]) {
                groups.push((start..=c).collect());
                start = c + 1;
            }
            groups
        }
        SplitMode::PerPage => (1..=total).map(|p| vec![p]).collect(),
        SplitMode::Groups { groups } => {
            if groups.is_empty() || groups.iter().any(|g| g.is_empty()) {
                return Err(invalid("Every file needs at least one page."));
            }
            if let Some(p) = groups.iter().flatten().find(|p| **p == 0 || **p > total) {
                return Err(invalid(format!(
                    "Page {p} does not exist: this PDF has {total} pages."
                )));
            }
            groups.clone()
        }
        SplitMode::Bookmarks { level } => {
            let (g, titles) = bookmark_groups(total, outline, (*level).max(1))?;
            bookmarks = titles;
            g
        }
        SplitMode::List => {
            let lines = naming::parse_lines(&req.names);
            if lines.is_empty() {
                return Err(invalid(
                    "Write one line per file, for example: Chapter 1 | 1-12",
                ));
            }
            let mut groups = Vec::new();
            for l in &lines {
                let Some(r) = &l.range else {
                    return Err(invalid(format!(
                        "Line {} has no pages. Add them after a | , for example: {} | 1-5",
                        l.line,
                        if l.name.is_empty() { "Name" } else { &l.name }
                    )));
                };
                let list = parse_ranges(r, total).map_err(|range| PdfError::LineRange {
                    line: l.line,
                    range,
                })?;
                warnings.extend(list.warnings.iter().cloned().map(PlanWarning::Range));
                groups.push(list.all_pages());
            }
            // Names come from the same lines; keep the names textarea as is.
            naming_text = lines
                .iter()
                .map(|l| l.name.as_str())
                .collect::<Vec<_>>()
                .join("\n");
            groups
        }
    };

    let infos: Vec<OutputInfo> = groups
        .iter()
        .enumerate()
        .map(|(i, g)| OutputInfo {
            start: g.first().copied().unwrap_or(0),
            end: g.last().copied().unwrap_or(0),
            pages: g.len() as u32,
            bookmark: bookmarks.get(i).cloned().flatten(),
        })
        .collect();

    let mut ctx = req.naming.clone();
    if matches!(req.mode, SplitMode::Bookmarks { .. })
        && ctx.default_pattern == naming::DEFAULT_PATTERN
    {
        // SPEC 1.1: in bookmark mode the default name is the bookmark title.
        ctx.default_pattern = "{bookmark}".into();
    }
    let named = naming::resolve_names(&naming_text, &infos, &ctx);
    warnings.extend(named.warnings.into_iter().map(PlanWarning::Naming));

    let outputs = groups
        .into_iter()
        .zip(infos)
        .zip(named.names)
        .map(|((pages, info), name)| PlannedOutput {
            page_count: pages.len() as u32,
            pages,
            start: info.start,
            end: info.end,
            file_name: name.file_name,
            line: name.line,
            sanitized: name.sanitized,
            deduplicated: name.deduplicated,
            bookmark: info.bookmark,
        })
        .collect();

    Ok(SplitPlan {
        outputs,
        warnings,
        total_pages: total,
    })
}

fn chunks(pages: Vec<u32>, n: usize) -> Vec<Vec<u32>> {
    pages.chunks(n).map(|c| c.to_vec()).collect()
}

/// `parts` contiguous groups; sizes differ by at most one, larger ones first.
fn equal_parts(total: u32, parts: u32) -> Vec<Vec<u32>> {
    let base = total / parts;
    let extra = total % parts;
    let mut start = 1;
    (0..parts)
        .map(|i| {
            let len = base + u32::from(i < extra);
            let g: Vec<u32> = (start..start + len).collect();
            start += len;
            g
        })
        .collect()
}

type Titles = Vec<Option<String>>;

fn bookmark_groups(
    total: u32,
    outline: &[OutlineEntry],
    level: usize,
) -> Result<(Vec<Vec<u32>>, Titles)> {
    let mut starts: Vec<(u32, String)> = Vec::new();
    for e in outline
        .iter()
        .filter(|e| e.level <= level && e.page >= 1 && e.page <= total)
    {
        // Several bookmarks on one page start one output; the first title wins.
        if !starts.iter().any(|(p, _)| *p == e.page) {
            starts.push((e.page, e.title.clone()));
        }
    }
    starts.sort_by_key(|(p, _)| *p);
    if starts.is_empty() {
        return Err(invalid(if outline.is_empty() {
            "This PDF has no bookmarks. Choose another way to split.".to_string()
        } else {
            format!("This PDF has no bookmarks at level {level} or above.")
        }));
    }
    let mut groups = Vec::new();
    let mut titles = Vec::new();
    // Pages before the first bookmark (cover, front matter) become their own file.
    if starts[0].0 > 1 {
        groups.push((1..starts[0].0).collect());
        titles.push(None);
    }
    for (i, (page, title)) in starts.iter().enumerate() {
        let end = starts.get(i + 1).map_or(total, |(next, _)| next - 1);
        groups.push((*page..=end).collect());
        titles.push(Some(title.clone()));
    }
    Ok((groups, titles))
}

#[cfg(test)]
mod plan_tests {
    use super::*;

    fn req(mode: SplitMode) -> SplitRequest {
        SplitRequest {
            mode,
            names: String::new(),
            naming: NamingContext {
                original: "doc".into(),
                date: "2026-12-19".into(),
                default_pattern: naming::DEFAULT_PATTERN.into(),
            },
        }
    }

    fn groups(total: u32, mode: SplitMode) -> Vec<Vec<u32>> {
        preview_split(total, &[], &req(mode)).unwrap().groups()
    }

    fn r(a: u32, b: u32) -> Vec<u32> {
        (a..=b).collect()
    }

    #[test]
    fn spec_examples() {
        assert_eq!(
            groups(
                10,
                SplitMode::Ranges {
                    ranges: "1-3, 5, 8-end".into()
                }
            ),
            vec![r(1, 3), vec![5], r(8, 10)]
        );
        assert_eq!(
            groups(
                10,
                SplitMode::Extract {
                    ranges: "1-3, 5, 8-end".into()
                }
            ),
            vec![vec![1, 2, 3, 5, 8, 9, 10]]
        );
        assert_eq!(
            groups(10, SplitMode::EveryN { n: 4 }),
            vec![r(1, 4), r(5, 8), r(9, 10)]
        );
        assert_eq!(
            groups(10, SplitMode::EqualParts { parts: 3 }),
            vec![r(1, 4), r(5, 7), r(8, 10)]
        );
        assert_eq!(
            groups(
                10,
                SplitMode::CutAfter {
                    pages: "3, 7".into()
                }
            ),
            vec![r(1, 3), r(4, 7), r(8, 10)]
        );
        assert_eq!(
            groups(3, SplitMode::PerPage),
            vec![vec![1], vec![2], vec![3]]
        );
        assert_eq!(
            groups(
                5,
                SplitMode::Extract {
                    ranges: "odd".into()
                }
            ),
            vec![vec![1, 3, 5]]
        );
    }

    #[test]
    fn edge_cases_one_page_and_large_n() {
        assert_eq!(groups(1, SplitMode::EveryN { n: 4 }), vec![vec![1]]);
        assert_eq!(groups(1, SplitMode::EqualParts { parts: 1 }), vec![vec![1]]);
        assert_eq!(groups(1, SplitMode::PerPage), vec![vec![1]]);
        assert_eq!(groups(7, SplitMode::EqualParts { parts: 7 }).len(), 7);
        let e = preview_split(3, &[], &req(SplitMode::EqualParts { parts: 4 })).unwrap_err();
        assert!(e.to_string().contains("at most 3 files"), "{e}");
        assert!(preview_split(3, &[], &req(SplitMode::EveryN { n: 0 })).is_err());
        assert_eq!(
            preview_split(0, &[], &req(SplitMode::PerPage)).unwrap_err(),
            PdfError::NoPages
        );
    }

    #[test]
    fn equal_parts_cover_every_page_once() {
        for total in 1..60 {
            for parts in 1..=total {
                let g = equal_parts(total, parts);
                assert_eq!(g.len(), parts as usize);
                assert_eq!(g.concat(), r(1, total));
                let sizes: Vec<usize> = g.iter().map(Vec::len).collect();
                assert!(sizes.windows(2).all(|w| w[0] >= w[1] && w[0] - w[1] <= 1));
            }
        }
    }

    #[test]
    fn cut_after_validation() {
        assert_eq!(
            groups(
                10,
                SplitMode::CutAfter {
                    pages: "7, 3, 3".into()
                }
            ),
            vec![r(1, 3), r(4, 7), r(8, 10)]
        );
        let plan = preview_split(
            10,
            &[],
            &req(SplitMode::CutAfter {
                pages: "5, 10".into(),
            }),
        )
        .unwrap();
        assert_eq!(plan.groups(), vec![r(1, 5), r(6, 10)]);
        assert!(
            plan.warnings
                .contains(&PlanWarning::CutIgnored { page: 10 })
        );
        let e = preview_split(
            10,
            &[],
            &req(SplitMode::CutAfter {
                pages: "2-4".into(),
            }),
        )
        .unwrap_err();
        assert!(matches!(e, PdfError::InvalidPlan { .. }));
        let e =
            preview_split(10, &[], &req(SplitMode::CutAfter { pages: "11".into() })).unwrap_err();
        assert!(matches!(e, PdfError::Range(_)));
    }

    #[test]
    fn range_errors_pass_through_with_position() {
        let e = preview_split(
            50,
            &[],
            &req(SplitMode::Ranges {
                ranges: "1-3, 52".into(),
            }),
        )
        .unwrap_err();
        let PdfError::Range(r) = e else { panic!() };
        assert_eq!((r.start, r.end), (5, 7));
    }

    #[test]
    fn names_default_and_from_textarea() {
        let mut rq = req(SplitMode::EveryN { n: 5 });
        rq.names = "Intro\n\nBody".into();
        let plan = preview_split(12, &[], &rq).unwrap();
        let names: Vec<&str> = plan.outputs.iter().map(|o| o.file_name.as_str()).collect();
        assert_eq!(names, vec!["Intro.pdf", "Body.pdf", "doc_part03.pdf"]);
        assert_eq!(plan.outputs[2].start, 11);
        assert_eq!(plan.outputs[2].page_count, 2);
        assert!(
            plan.warnings
                .contains(&PlanWarning::Naming(NamingWarning::DefaultNamesUsed {
                    count: 1
                }))
        );
    }

    #[test]
    fn list_mode() {
        let mut rq = req(SplitMode::List);
        rq.names = "Cover | 1\nChapter 1\t2-5\n\nRest | 6-end".into();
        let plan = preview_split(9, &[], &rq).unwrap();
        assert_eq!(plan.groups(), vec![vec![1], r(2, 5), r(6, 9)]);
        let names: Vec<&str> = plan.outputs.iter().map(|o| o.file_name.as_str()).collect();
        assert_eq!(names, vec!["Cover.pdf", "Chapter 1.pdf", "Rest.pdf"]);

        rq.names = "A | 1\nB | 99".into();
        let e = preview_split(9, &[], &rq).unwrap_err();
        assert!(matches!(e, PdfError::LineRange { line: 2, .. }), "{e:?}");
        assert_eq!(
            e.to_string(),
            "Line 2: Page 99 is past the end: this PDF has 9 pages."
        );

        rq.names = "A | 1\nB".into();
        assert!(
            preview_split(9, &[], &rq)
                .unwrap_err()
                .to_string()
                .contains("Line 2 has no pages")
        );
        rq.names = "  ".into();
        assert!(preview_split(9, &[], &rq).is_err());
    }

    #[test]
    fn bookmark_mode() {
        let outline = vec![
            OutlineEntry {
                level: 1,
                title: "Chapter 1".into(),
                page: 3,
            },
            OutlineEntry {
                level: 2,
                title: "1.1".into(),
                page: 4,
            },
            OutlineEntry {
                level: 1,
                title: "Chapter 2".into(),
                page: 6,
            },
            OutlineEntry {
                level: 1,
                title: "Same page".into(),
                page: 6,
            },
            OutlineEntry {
                level: 1,
                title: "Broken".into(),
                page: 99,
            },
        ];
        let plan = preview_split(10, &outline, &req(SplitMode::Bookmarks { level: 1 })).unwrap();
        assert_eq!(plan.groups(), vec![r(1, 2), r(3, 5), r(6, 10)]);
        let names: Vec<&str> = plan.outputs.iter().map(|o| o.file_name.as_str()).collect();
        // Front matter has no bookmark → numbered fallback; chapters are named after their bookmark.
        assert_eq!(
            names,
            vec!["doc_part01.pdf", "Chapter 1.pdf", "Chapter 2.pdf"]
        );

        let plan = preview_split(10, &outline, &req(SplitMode::Bookmarks { level: 2 })).unwrap();
        assert_eq!(plan.groups(), vec![r(1, 2), vec![3], r(4, 5), r(6, 10)]);

        let e = preview_split(10, &[], &req(SplitMode::Bookmarks { level: 1 })).unwrap_err();
        assert!(e.to_string().contains("no bookmarks"));
    }

    #[test]
    fn request_deserializes_from_ui_json() {
        let json = r#"{"mode":{"mode":"everyN","n":4},"names":"","naming":{"original":"a","date":"2026-01-01","defaultPattern":"{original}_part{n:02}"}}"#;
        let rq: SplitRequest = serde_json_like(json);
        assert_eq!(rq.mode, SplitMode::EveryN { n: 4 });
    }

    fn serde_json_like(s: &str) -> SplitRequest {
        // pdf-core has no serde_json dependency outside tests; it is a dev-dependency.
        serde_json::from_str(s).unwrap()
    }
}
