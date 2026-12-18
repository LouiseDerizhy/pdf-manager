//! Split by maximum file size (SPEC 1.1, P1).
//!
//! The size of an output is estimated from the objects its pages reach (content
//! streams, images, fonts, ...). Objects shared by several pages in the same output
//! are counted once, the way they are written. The estimate is not exact (the
//! writer's layout differs from the source), so callers check the real size after
//! writing.

use std::collections::{HashSet, VecDeque};

use lopdf::{Dictionary, Document, Object, ObjectId};
use serde::Serialize;

use crate::error::{PdfError, Result, guard};
use crate::inspect::load_document;
use crate::progress::{Progress, ProgressSink};

/// Catalog, page tree, trailer and xref of an output, roughly.
const FILE_OVERHEAD: u64 = 1024;
/// `n 0 obj ... endobj` plus its xref entry.
const OBJECT_OVERHEAD: u64 = 40;
/// Smallest limit accepted: below this every page is its own file anyway.
pub const MIN_MAX_BYTES: u64 = 10 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SizeGroups {
    /// Consecutive page groups, 1-based.
    pub groups: Vec<Vec<u32>>,
    /// Estimated size of each group in bytes.
    pub estimates: Vec<u64>,
    /// Pages that alone are estimated above the limit (each is in a group of its own).
    pub oversized: Vec<u32>,
}

/// Group consecutive pages so each group is estimated at or under `max_bytes`.
pub fn size_groups(
    input: &[u8],
    password: Option<&str>,
    max_bytes: u64,
    sink: &dyn ProgressSink,
) -> Result<SizeGroups> {
    if max_bytes < MIN_MAX_BYTES {
        return Err(PdfError::InvalidPlan {
            message: "Enter a maximum size of at least 10 KB.".into(),
        });
    }
    let doc = load_document(input, password)?;
    guard(|| plan(&doc, max_bytes, sink))
}

fn plan(doc: &Document, max_bytes: u64, sink: &dyn ProgressSink) -> Result<SizeGroups> {
    let pages = doc.get_pages();
    let total = pages.len() as u64;
    if total == 0 {
        return Err(PdfError::NoPages);
    }
    let page_ids: HashSet<ObjectId> = pages.values().copied().collect();
    let pages_nodes: HashSet<ObjectId> = doc
        .objects
        .iter()
        .filter(|(_, o)| {
            o.as_dict()
                .ok()
                .and_then(|d| d.get(b"Type").ok())
                .and_then(|t| t.as_name().ok())
                .is_some_and(|n| n == b"Pages")
        })
        .map(|(id, _)| *id)
        .collect();

    let mut out = SizeGroups {
        groups: Vec::new(),
        estimates: Vec::new(),
        oversized: Vec::new(),
    };
    let mut group: Vec<u32> = Vec::new();
    let mut seen: HashSet<ObjectId> = HashSet::new();
    let mut estimate = FILE_OVERHEAD;

    for (done, (&number, &id)) in pages.iter().enumerate() {
        sink.check()?;
        let reach = reachable(doc, id, &page_ids, &pages_nodes);
        let mut added = cost_of(doc, reach.iter().filter(|o| !seen.contains(o)));
        if !group.is_empty() && estimate + added > max_bytes {
            out.groups.push(std::mem::take(&mut group));
            out.estimates.push(estimate);
            seen.clear();
            estimate = FILE_OVERHEAD;
            added = cost_of(doc, reach.iter());
        }
        if group.is_empty() && FILE_OVERHEAD + added > max_bytes {
            out.oversized.push(number);
        }
        estimate += added;
        seen.extend(reach);
        group.push(number);
        sink.report(Progress {
            done: done as u64 + 1,
            total,
            stage: "estimate",
            output: None,
        });
    }
    out.groups.push(group);
    out.estimates.push(estimate);
    Ok(out)
}

/// Objects reachable from a page without entering other pages or the page tree.
fn reachable(
    doc: &Document,
    page: ObjectId,
    page_ids: &HashSet<ObjectId>,
    pages_nodes: &HashSet<ObjectId>,
) -> Vec<ObjectId> {
    let mut seen: HashSet<ObjectId> = HashSet::new();
    let mut queue = VecDeque::from([page]);
    let mut order = Vec::new();
    // Inherited resources live on /Pages nodes: follow them explicitly.
    if let Some(Object::Reference(r)) = crate::inspect::inherited(doc, page, b"Resources") {
        queue.push_back(*r);
    }
    while let Some(id) = queue.pop_front() {
        if (id != page && page_ids.contains(&id)) || pages_nodes.contains(&id) || !seen.insert(id) {
            continue;
        }
        let Ok(obj) = doc.get_object(id) else {
            continue;
        };
        refs(obj, &mut queue);
        order.push(id);
    }
    order
}

fn refs(obj: &Object, queue: &mut VecDeque<ObjectId>) {
    match obj {
        Object::Reference(id) => queue.push_back(*id),
        Object::Array(a) => a.iter().for_each(|o| refs(o, queue)),
        Object::Dictionary(d) => refs_dict(d, queue),
        Object::Stream(s) => refs_dict(&s.dict, queue),
        _ => {}
    }
}

fn refs_dict(d: &Dictionary, queue: &mut VecDeque<ObjectId>) {
    for (k, v) in d.iter() {
        if k.as_slice() != b"Parent" {
            refs(v, queue);
        }
    }
}

fn cost_of<'a>(doc: &Document, ids: impl Iterator<Item = &'a ObjectId>) -> u64 {
    ids.filter_map(|id| doc.get_object(*id).ok())
        .map(|o| OBJECT_OVERHEAD + object_size(o))
        .sum()
}

/// Approximate serialized size of an object.
fn object_size(obj: &Object) -> u64 {
    match obj {
        Object::Stream(s) => dict_size(&s.dict) + s.content.len() as u64 + 20,
        Object::Dictionary(d) => dict_size(d),
        Object::Array(a) => 2 + a.iter().map(|o| object_size(o) + 1).sum::<u64>(),
        Object::String(s, _) => s.len() as u64 + 2,
        Object::Name(n) => n.len() as u64 + 1,
        _ => 8,
    }
}

fn dict_size(d: &Dictionary) -> u64 {
    4 + d
        .iter()
        .map(|(k, v)| k.len() as u64 + 2 + object_size(v))
        .sum::<u64>()
}
