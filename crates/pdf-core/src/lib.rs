//! `pdf-core`: all PDF logic for PDF Manager.
//!
//! Works on bytes (`&[u8]`), never on paths, so the same code runs on
//! desktop and on Android (where files arrive as content URIs).
//! This crate must not depend on Tauri.

pub mod book;
pub mod compress;
pub mod error;
pub mod extract;
pub mod inspect;
pub mod merge;
pub mod naming;
pub mod progress;
pub mod ranges;
pub mod size;
pub mod split;

pub use book::{BookLayoutPlan, preview_book_layout, save_book_layout};
pub use compress::{
    CompressAnalysis, CompressOptions, CompressReport, ImageOptions, Preset, Removed,
    SkippedImages, StripOptions, analyze, compress,
};
pub use error::{PdfError, PlanIssue, Result};
pub use inspect::{OutlineEntry, PageInfo, PdfInfo, inspect, load_document};
pub use merge::{
    MergeFileSpec, MergePlan, MergeRequest, MergeWarning, Orientation, PageSizeMode, Placement,
    PlannedFile, PlannedPage, Scaling, TargetSize, merge, preview_merge,
};
pub use progress::{CancelToken, FnSink, NoProgress, Progress, ProgressSink};
pub use ranges::{RangeError, RangeErrorKind, RangeItem, RangeList, parse_ranges};
pub use size::{SizeGroups, size_groups};
pub use split::{
    PlanWarning, PlannedOutput, SplitMode, SplitPlan, SplitRequest, per_page_groups, preview_split,
    split_groups,
};
