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
