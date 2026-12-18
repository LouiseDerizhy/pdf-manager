//! "Save as book view": a copy of the PDF that other readers open as a two-page spread
//! with the cover on its own (`/PageLayout /TwoPageRight`), and with the bookmarks panel
//! shown when the document has bookmarks (`/PageMode /UseOutlines`).
//!
//! Only the document catalog changes. When the file has a usable cross-reference chain
//! the change is written as an incremental update: the original bytes are kept as they
//! are and the new catalog is appended after them, so content, signatures' byte ranges
//! and everything lopdf might not round-trip stay untouched. A file whose
//! cross-reference table had to be rebuilt is rewritten whole instead.

use lopdf::{Document, IncrementalDocument, Object, ObjectId};
use serde::Serialize;

use crate::error::{PdfError, Result, guard};
use crate::inspect::load_document;

const LAYOUT: &[u8] = b"TwoPageRight";
const MODE: &[u8] = b"UseOutlines";

/// What [`save_book_layout`] would change, shown before anything is written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookLayoutPlan {
    /// The current `/PageLayout`, if the catalog has one.
    pub page_layout: Option<String>,
    /// The current `/PageMode`, if the catalog has one.
    pub page_mode: Option<String>,
    /// The document has bookmarks, so `/PageMode /UseOutlines` will be written.
    pub has_outlines: bool,
    /// Nothing would change: the file already opens as a book.
    pub already: bool,
    /// The copy appends a small update to the original bytes (otherwise it is rewritten).
    pub incremental: bool,
    pub encrypted: bool,
    pub page_count: u32,
}

/// Describe the change without writing anything.
pub fn preview_book_layout(input: &[u8], password: Option<&str>) -> Result<BookLayoutPlan> {
    let doc = load_document(input, password)?;
    guard(|| plan(&doc))
}

/// A copy of `input` that opens as a book. Returns the new file's bytes; the input is
/// never modified. A password-protected file stays protected with the same password.
pub fn save_book_layout(input: &[u8], password: Option<&str>) -> Result<Vec<u8>> {
    let doc = load_document(input, password)?;
    guard(|| {
        let plan = plan(&doc)?;
        let root = root_id(&doc)?;
        if plan.incremental {
            incremental(input, doc, root, plan.has_outlines)
        } else {
            rewrite(doc, root, plan.has_outlines)
        }
    })
}

fn plan(doc: &Document) -> Result<BookLayoutPlan> {
    let catalog = doc.catalog().map_err(corrupt)?;
    let name = |key: &[u8]| {
        catalog
            .get(key)
            .ok()
            .and_then(|o| doc.dereference(o).ok())
            .and_then(|(_, o)| o.as_name().ok())
            .map(|n| String::from_utf8_lossy(n).into_owned())
    };
    let page_layout = name(b"PageLayout");
    let page_mode = name(b"PageMode");
    let has_outlines = has_outlines(doc);
    let layout_ok = page_layout.as_deref().map(str::as_bytes) == Some(LAYOUT);
    let mode_ok = !has_outlines || page_mode.as_deref().map(str::as_bytes) == Some(MODE);
    Ok(BookLayoutPlan {
        page_layout,
        page_mode,
        has_outlines,
        already: layout_ok && mode_ok,
        // `xref_start` is 0 when lopdf rebuilt the table by scanning the file: there is
        // no trustworthy chain to append to.
        incremental: doc.xref_start != 0,
        encrypted: doc.encryption_state.is_some(),
        page_count: doc.get_pages().len() as u32,
    })
}

fn has_outlines(doc: &Document) -> bool {
    doc.catalog()
        .ok()
        .and_then(|c| c.get(b"Outlines").ok())
        .and_then(|o| doc.dereference(o).ok())
        .and_then(|(_, o)| o.as_dict().ok())
        .is_some_and(|d| d.has(b"First"))
}

fn root_id(doc: &Document) -> Result<ObjectId> {
    doc.trailer
        .get(b"Root")
        .and_then(Object::as_reference)
        .map_err(corrupt)
}

fn set_names(catalog: &mut lopdf::Dictionary, with_mode: bool) {
    catalog.set("PageLayout", Object::Name(LAYOUT.to_vec()));
    if with_mode {
        catalog.set("PageMode", Object::Name(MODE.to_vec()));
    }
}

fn incremental(input: &[u8], doc: Document, root: ObjectId, with_mode: bool) -> Result<Vec<u8>> {
    let mut inc = IncrementalDocument::create_from(input.to_vec(), doc);
    inc.opt_clone_object_to_new_document(root)
        .map_err(corrupt)?;
    let catalog = inc
        .new_document
        .get_object_mut(root)
        .and_then(Object::as_dict_mut)
        .map_err(corrupt)?;
    set_names(catalog, with_mode);
    let mut out = Vec::with_capacity(input.len() + 1024);
    inc.save_to(&mut out).map_err(write)?;
    Ok(out)
}

fn rewrite(mut doc: Document, root: ObjectId, with_mode: bool) -> Result<Vec<u8>> {
    let encryption = doc.encryption_state.clone();
    let catalog = doc
        .get_object_mut(root)
        .and_then(Object::as_dict_mut)
        .map_err(corrupt)?;
    set_names(catalog, with_mode);
    if let Some(state) = &encryption {
        doc.encrypt(state).map_err(write)?;
    }
    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(write)?;
    Ok(out)
}

fn corrupt(e: impl std::fmt::Display) -> PdfError {
    PdfError::Corrupt {
        detail: e.to_string(),
    }
}

fn write(e: impl std::fmt::Display) -> PdfError {
    PdfError::Write {
        detail: e.to_string(),
    }
}
