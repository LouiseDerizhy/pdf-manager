//! Build a new document from selected pages of a source document.
//!
//! Only objects reachable from the chosen pages are copied, so the cost of an
//! output is proportional to its own size, not to the size of the source.
//! References to pages that are not part of the output (link destinations,
//! widget `/P` entries, ...) become `null` instead of pulling those pages in.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use lopdf::{Dictionary, Document, Object, ObjectId, StringFormat, dictionary};

use crate::error::{PdfError, Result};
use crate::inspect::{OutlineEntry, inherited, outline};

/// Inheritable page attributes (PDF 32000-1, table 30) that must be copied onto a
/// page when it is moved under a new `/Pages` root.
const INHERITABLE: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];

#[derive(Debug, Clone, Copy, Default)]
pub struct ExtractOptions {
    /// Copy the document info dictionary (title, author, ...).
    pub keep_metadata: bool,
    /// Rebuild the bookmarks that point into the output's pages (SPEC 1.4, P1).
    /// Bookmarks whose target page is not in the output are dropped; their children
    /// move up to the nearest kept ancestor.
    pub keep_bookmarks: bool,
}

/// Create a document containing `pages` (1-based, in this order; repeats allowed).
pub fn extract_pages(src: &Document, pages: &[u32], opts: ExtractOptions) -> Result<Document> {
    let page_map = src.get_pages();
    let all_page_ids: HashSet<ObjectId> = page_map.values().copied().collect();
    let mut selected_ids = Vec::with_capacity(pages.len());
    for &p in pages {
        let id = *page_map.get(&p).ok_or_else(|| PdfError::InvalidPlan {
            message: format!("Page {p} does not exist in this PDF."),
        })?;
        selected_ids.push(id);
    }
    if selected_ids.is_empty() {
        return Err(PdfError::InvalidPlan {
            message: "An output needs at least one page.".into(),
        });
    }
    let selected_set: HashSet<ObjectId> = selected_ids.iter().copied().collect();
    let pages_nodes: HashSet<ObjectId> = src
        .objects
        .iter()
        .filter(|(_, o)| is_type(o, b"Pages"))
        .map(|(id, _)| *id)
        .collect();

    let mut out = Document::with_version(src.version.as_str());
    out.max_id = src.max_id;

    // Breadth-first copy of everything reachable from the selected pages.
    let mut copied: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut queue: VecDeque<ObjectId> = VecDeque::new();
    let blocked = |id: &ObjectId| {
        (all_page_ids.contains(id) && !selected_set.contains(id)) || pages_nodes.contains(id)
    };

    // Pages first, with inherited attributes made explicit and /Parent dropped.
    let mut page_dicts: HashMap<ObjectId, Dictionary> = HashMap::new();
    for &id in &selected_set {
        let mut dict = src.get_dictionary(id).map_err(PdfError::corrupt)?.clone();
        dict.remove(b"Parent");
        for key in INHERITABLE {
            if !dict.has(key)
                && let Some(v) = inherited(src, id, key)
            {
                dict.set(key, v.clone());
            }
        }
        collect_refs_dict(&dict, &mut queue);
        page_dicts.insert(id, dict);
    }

    let mut extra_roots: Vec<ObjectId> = Vec::new();
    let acroform = src
        .catalog()
        .ok()
        .and_then(|c| c.get(b"AcroForm").ok())
        .cloned();
    if let Some(af) = &acroform {
        collect_refs(af, &mut queue);
    }
    let info = if opts.keep_metadata {
        src.trailer.get(b"Info").ok().cloned()
    } else {
        None
    };
    if let Some(Object::Reference(id)) = &info {
        extra_roots.push(*id);
        queue.push_back(*id);
    }

    while let Some(id) = queue.pop_front() {
        if copied.contains_key(&id) || page_dicts.contains_key(&id) || blocked(&id) {
            continue;
        }
        let Ok(obj) = src.get_object(id) else {
            continue;
        };
        collect_refs(obj, &mut queue);
        copied.insert(id, obj.clone());
    }

    // New page tree. A page listed twice gets its own dictionary the second time.
    let pages_id = out.new_object_id();
    let mut kids = Vec::with_capacity(selected_ids.len());
    let mut kid_ids = Vec::with_capacity(selected_ids.len());
    let mut used: HashSet<ObjectId> = HashSet::new();
    for id in &selected_ids {
        let mut dict = page_dicts[id].clone();
        dict.set("Parent", pages_id);
        let new_id = if used.insert(*id) {
            copied.insert(*id, Object::Dictionary(dict));
            *id
        } else {
            // Annotations belong to one page only; the copy shares content but not annots.
            dict.remove(b"Annots");
            let nid = out.new_object_id();
            copied.insert(nid, Object::Dictionary(dict));
            nid
        };
        kids.push(Object::Reference(new_id));
        kid_ids.push(new_id);
    }

    // Drop dangling references (to pages or objects that were not copied).
    let present: HashSet<ObjectId> = copied.keys().copied().chain([pages_id]).collect();
    for obj in copied.values_mut() {
        null_dangling(obj, &present);
    }

    out.objects = copied;
    out.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => selected_ids.len() as i64,
        }),
    );
    let mut catalog = dictionary! { "Type" => "Catalog", "Pages" => pages_id };
    if let Some(mut af) = acroform {
        null_dangling(&mut af, &present);
        catalog.set("AcroForm", af);
    }
    if opts.keep_bookmarks
        && let Some(outlines_id) = build_outline(&mut out, &outline(src), pages, &kid_ids)
    {
        catalog.set("Outlines", outlines_id);
    }
    let catalog_id = out.add_object(catalog);
    out.trailer.set("Root", catalog_id);
    if let Some(info) = info {
        match info {
            Object::Reference(id) if present.contains(&id) => out.trailer.set("Info", id),
            Object::Dictionary(d) => out.trailer.set("Info", d),
            _ => {}
        }
    }
    Ok(out)
}

struct Node<'a> {
    entry: &'a OutlineEntry,
    page: ObjectId,
    parent: Option<usize>,
    children: Vec<usize>,
}

/// Write an outline tree for the output. `pages[i]` (source page number) is the
/// output page whose object id is `page_ids[i]`. Returns the `/Outlines` id, or
/// `None` when no bookmark targets an output page.
pub(crate) fn build_outline(
    out: &mut Document,
    entries: &[OutlineEntry],
    pages: &[u32],
    page_ids: &[ObjectId],
) -> Option<ObjectId> {
    // First occurrence of each source page in the output.
    let mut target: HashMap<u32, ObjectId> = HashMap::new();
    for (p, id) in pages.iter().zip(page_ids) {
        target.entry(*p).or_insert(*id);
    }
    let mut nodes: Vec<Node> = Vec::new();
    let mut roots: Vec<usize> = Vec::new();
    // Kept ancestors of the current entry, as (level, node index).
    let mut stack: Vec<(usize, usize)> = Vec::new();
    for entry in entries {
        while stack.last().is_some_and(|(l, _)| *l >= entry.level) {
            stack.pop();
        }
        let Some(&page) = target.get(&entry.page) else {
            continue;
        };
        let idx = nodes.len();
        let parent = stack.last().map(|(_, i)| *i);
        match parent {
            Some(p) => nodes[p].children.push(idx),
            None => roots.push(idx),
        }
        nodes.push(Node {
            entry,
            page,
            parent,
            children: Vec::new(),
        });
        stack.push((entry.level, idx));
    }
    if nodes.is_empty() {
        return None;
    }

    let root_id = out.new_object_id();
    let ids: Vec<ObjectId> = nodes.iter().map(|_| out.new_object_id()).collect();
    let link = |dict: &mut Dictionary, list: &[usize]| {
        if let (Some(first), Some(last)) = (list.first(), list.last()) {
            dict.set("First", ids[*first]);
            dict.set("Last", ids[*last]);
        }
    };
    for (i, node) in nodes.iter().enumerate() {
        let siblings = match node.parent {
            Some(p) => &nodes[p].children,
            None => &roots,
        };
        let pos = siblings.iter().position(|s| *s == i).unwrap_or(0);
        let mut dict = dictionary! {
            "Title" => text_string(&node.entry.title),
            "Parent" => node.parent.map_or(root_id, |p| ids[p]),
            "Dest" => vec![node.page.into(), "Fit".into()],
        };
        if pos > 0 {
            dict.set("Prev", ids[siblings[pos - 1]]);
        }
        if let Some(next) = siblings.get(pos + 1) {
            dict.set("Next", ids[*next]);
        }
        if !node.children.is_empty() {
            link(&mut dict, &node.children);
            // Open, showing all descendants.
            dict.set("Count", descendants(&nodes, i) as i64);
        }
        out.objects.insert(ids[i], Object::Dictionary(dict));
    }
    let mut root = dictionary! { "Type" => "Outlines", "Count" => nodes.len() as i64 };
    link(&mut root, &roots);
    out.objects.insert(root_id, Object::Dictionary(root));
    Some(root_id)
}

fn descendants(nodes: &[Node], i: usize) -> usize {
    nodes[i]
        .children
        .iter()
        .map(|c| 1 + descendants(nodes, *c))
        .sum()
}

/// A PDF text string: PDFDocEncoding-compatible ASCII as is, anything else as UTF-16BE.
fn text_string(s: &str) -> Object {
    if s.bytes().all(|b| (0x20..0x7f).contains(&b)) {
        Object::String(s.as_bytes().to_vec(), StringFormat::Literal)
    } else {
        let mut bytes = vec![0xfe, 0xff];
        for u in s.encode_utf16() {
            bytes.extend_from_slice(&u.to_be_bytes());
        }
        Object::String(bytes, StringFormat::Hexadecimal)
    }
}

/// Serialize a document to bytes.
pub fn save(mut doc: Document) -> Result<Vec<u8>> {
    let mut buf = Vec::new();
    doc.save_to(&mut buf).map_err(|e| PdfError::Write {
        detail: e.to_string(),
    })?;
    Ok(buf)
}

fn is_type(obj: &Object, ty: &[u8]) -> bool {
    obj.as_dict()
        .ok()
        .and_then(|d| d.get(b"Type").ok())
        .and_then(|t| t.as_name().ok())
        .is_some_and(|n| n == ty)
}

fn collect_refs(obj: &Object, queue: &mut VecDeque<ObjectId>) {
    match obj {
        Object::Reference(id) => queue.push_back(*id),
        Object::Array(a) => a.iter().for_each(|o| collect_refs(o, queue)),
        Object::Dictionary(d) => collect_refs_dict(d, queue),
        Object::Stream(s) => collect_refs_dict(&s.dict, queue),
        _ => {}
    }
}

fn collect_refs_dict(dict: &Dictionary, queue: &mut VecDeque<ObjectId>) {
    for (key, v) in dict.iter() {
        // Never follow a /Parent: it leads into the source's page or field tree.
        if key.as_slice() == b"Parent" {
            continue;
        }
        collect_refs(v, queue);
    }
}

fn null_dangling(obj: &mut Object, present: &HashSet<ObjectId>) {
    match obj {
        Object::Reference(id) if !present.contains(id) => *obj = Object::Null,
        Object::Array(a) => a.iter_mut().for_each(|o| null_dangling(o, present)),
        Object::Dictionary(d) => d.iter_mut().for_each(|(_, v)| null_dangling(v, present)),
        Object::Stream(s) => s
            .dict
            .iter_mut()
            .for_each(|(_, v)| null_dangling(v, present)),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_strings_use_utf16_for_non_ascii() {
        assert_eq!(
            text_string("Bab 1"),
            Object::String(b"Bab 1".to_vec(), StringFormat::Literal)
        );
        let Object::String(bytes, _) = text_string("Été") else {
            panic!("not a string");
        };
        assert_eq!(bytes, [0xfe, 0xff, 0x00, 0xc9, 0x00, 0x74, 0x00, 0xe9]);
    }
}
