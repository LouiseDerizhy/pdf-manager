//! Loading and inspecting PDFs: page count, page boxes and rotation, outline, encryption.

use lopdf::{Dictionary, Document, LoadOptions, Object, ObjectId};
use serde::{Deserialize, Serialize};

use crate::error::{PdfError, Result, guard};

/// A rectangle `[x0, y0, x1, y1]` in PDF points, normalized so x0 <= x1 and y0 <= y1.
pub type Rect = [f64; 4];

/// US Letter, used when a page has no usable MediaBox (the PDF spec gives no default;
/// viewers commonly fall back to Letter).
pub const FALLBACK_MEDIA_BOX: Rect = [0.0, 0.0, 612.0, 792.0];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInfo {
    /// 1-based page number.
    pub number: u32,
    pub media_box: Rect,
    /// Visible area: CropBox clipped to MediaBox (MediaBox if absent or invalid).
    pub crop_box: Rect,
    /// Normalized `/Rotate`: 0, 90, 180 or 270 (clockwise).
    pub rotate: u16,
    /// Size as displayed (crop box, after rotation), in points.
    pub width: f64,
    pub height: f64,
}

impl PageInfo {
    pub fn is_landscape(&self) -> bool {
        self.width > self.height
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineEntry {
    /// 1 = top level.
    pub level: usize,
    pub title: String,
    /// 1-based target page.
    pub page: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub page_count: u32,
    pub pages: Vec<PageInfo>,
    pub outline: Vec<OutlineEntry>,
    /// The file is encrypted (it was opened with an empty or the given password).
    pub encrypted: bool,
    pub version: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub byte_len: u64,
    pub has_forms: bool,
    pub has_annotations: bool,
}

/// Load a document from bytes, mapping every failure to a readable [`PdfError`].
///
/// An encrypted PDF that opens with the empty user password loads transparently.
/// Otherwise `password` is required; a wrong one gives [`PdfError::WrongPassword`].
pub fn load_document(bytes: &[u8], password: Option<&str>) -> Result<Document> {
    guard(|| {
        if bytes.is_empty() {
            return Err(PdfError::EmptyFile);
        }
        if !has_pdf_header(bytes) {
            return Err(PdfError::NotAPdf);
        }
        let options = match password {
            Some(p) if !p.is_empty() => LoadOptions::with_password(p),
            _ => LoadOptions::default(),
        };
        let doc = Document::load_mem_with_options(bytes, options).map_err(PdfError::from_load)?;
        if doc.is_encrypted() {
            // lopdf keeps the document encrypted when no password authenticates.
            return Err(match password {
                Some(p) if !p.is_empty() => PdfError::WrongPassword,
                _ => PdfError::PasswordRequired,
            });
        }
        if doc.get_pages().is_empty() {
            return Err(PdfError::NoPages);
        }
        Ok(doc)
    })
}

/// `%PDF-` must appear near the start (some files have junk before it; Acrobat allows 1024 bytes).
fn has_pdf_header(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(1024)];
    head.windows(5).any(|w| w == b"%PDF-")
}

/// Inspect a PDF given as bytes.
pub fn inspect(bytes: &[u8], password: Option<&str>) -> Result<PdfInfo> {
    let doc = load_document(bytes, password)?;
    guard(|| Ok(inspect_document(&doc, bytes.len() as u64)))
}

/// Inspect an already loaded document.
pub fn inspect_document(doc: &Document, byte_len: u64) -> PdfInfo {
    let pages: Vec<PageInfo> = doc
        .get_pages()
        .into_iter()
        .map(|(n, id)| page_info(doc, n, id))
        .collect();
    let info = doc
        .trailer
        .get(b"Info")
        .ok()
        .and_then(|o| doc.dereference(o).ok())
        .and_then(|(_, o)| o.as_dict().ok());
    let text = |key: &[u8]| {
        info.and_then(|d| d.get(key).ok())
            .and_then(|o| doc.dereference(o).ok())
            .and_then(|(_, o)| lopdf::decode_text_string(o).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let has_annotations = doc
        .get_pages()
        .values()
        .any(|&id| has_key(doc, id, b"Annots"));
    let has_forms = doc
        .catalog()
        .ok()
        .and_then(|c| c.get(b"AcroForm").ok())
        .is_some();

    PdfInfo {
        page_count: pages.len() as u32,
        pages,
        outline: outline(doc),
        encrypted: doc.encryption_state.is_some(),
        version: doc.version.clone(),
        title: text(b"Title"),
        author: text(b"Author"),
        byte_len,
        has_forms,
        has_annotations,
    }
}

fn has_key(doc: &Document, id: ObjectId, key: &[u8]) -> bool {
    doc.get_dictionary(id)
        .ok()
        .and_then(|d| d.get(key).ok())
        .and_then(|o| doc.dereference(o).ok())
        .and_then(|(_, o)| o.as_array().ok())
        .is_some_and(|a| !a.is_empty())
}

/// Outline as a flat list. A missing or broken outline gives an empty list.
pub fn outline(doc: &Document) -> Vec<OutlineEntry> {
    match doc.get_toc() {
        Ok(toc) => toc
            .toc
            .into_iter()
            .map(|t| OutlineEntry {
                level: t.level,
                title: t.title,
                page: t.page as u32,
            })
            .collect(),
        Err(_) => Vec::new(),
    }
}

/// Page attributes, following `/Parent` for inheritable keys.
pub fn page_info(doc: &Document, number: u32, id: ObjectId) -> PageInfo {
    let media_box = inherited(doc, id, b"MediaBox")
        .and_then(|o| rect(doc, o))
        .filter(|r| r[2] - r[0] > 0.0 && r[3] - r[1] > 0.0)
        .unwrap_or(FALLBACK_MEDIA_BOX);
    let crop_box = inherited(doc, id, b"CropBox")
        .and_then(|o| rect(doc, o))
        .and_then(|r| intersect(r, media_box))
        .unwrap_or(media_box);
    let rotate = inherited(doc, id, b"Rotate")
        .and_then(|o| doc.dereference(o).ok())
        .and_then(|(_, o)| o.as_i64().ok())
        .map(normalize_rotation)
        .unwrap_or(0);
    let (w, h) = (crop_box[2] - crop_box[0], crop_box[3] - crop_box[1]);
    let (width, height) = if rotate % 180 == 90 { (h, w) } else { (w, h) };
    PageInfo {
        number,
        media_box,
        crop_box,
        rotate,
        width,
        height,
    }
}

/// `/Rotate` must be a multiple of 90; anything else is treated as 0 (as most viewers do).
pub fn normalize_rotation(r: i64) -> u16 {
    if r % 90 != 0 {
        return 0;
    }
    r.rem_euclid(360) as u16
}

/// Look up `key` on the page or, for inheritable attributes, its ancestors.
pub fn inherited<'a>(doc: &'a Document, page: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut dict: &Dictionary = doc.get_dictionary(page).ok()?;
    // Bounded walk: a malformed file may have a /Parent cycle.
    for _ in 0..64 {
        if let Ok(v) = dict.get(key) {
            return Some(v);
        }
        let parent = dict.get(b"Parent").ok()?.as_reference().ok()?;
        dict = doc.get_dictionary(parent).ok()?;
    }
    None
}

fn rect(doc: &Document, obj: &Object) -> Option<Rect> {
    let (_, obj) = doc.dereference(obj).ok()?;
    let arr = obj.as_array().ok()?;
    if arr.len() != 4 {
        return None;
    }
    let mut v = [0.0; 4];
    for (i, o) in arr.iter().enumerate() {
        let (_, o) = doc.dereference(o).ok()?;
        v[i] = o.as_float_f64().ok()?;
        if !v[i].is_finite() {
            return None;
        }
    }
    Some([
        v[0].min(v[2]),
        v[1].min(v[3]),
        v[0].max(v[2]),
        v[1].max(v[3]),
    ])
}

fn intersect(a: Rect, b: Rect) -> Option<Rect> {
    let r = [
        a[0].max(b[0]),
        a[1].max(b[1]),
        a[2].min(b[2]),
        a[3].min(b[3]),
    ];
    (r[2] - r[0] > 0.0 && r[3] - r[1] > 0.0).then_some(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotation_is_normalized() {
        assert_eq!(normalize_rotation(0), 0);
        assert_eq!(normalize_rotation(90), 90);
        assert_eq!(normalize_rotation(-90), 270);
        assert_eq!(normalize_rotation(450), 90);
        assert_eq!(normalize_rotation(45), 0);
    }

    #[test]
    fn header_detection() {
        assert!(has_pdf_header(b"%PDF-1.7\n"));
        assert!(has_pdf_header(b"\xEF\xBB\xBFjunk%PDF-1.4"));
        assert!(!has_pdf_header(b"PK\x03\x04 zip file"));
    }

    #[test]
    fn non_pdf_inputs_fail_cleanly() {
        assert_eq!(inspect(b"", None).unwrap_err(), PdfError::EmptyFile);
        assert_eq!(
            inspect(b"hello world", None).unwrap_err(),
            PdfError::NotAPdf
        );
        assert!(matches!(
            inspect(b"%PDF-1.4\n garbage", None).unwrap_err(),
            PdfError::Corrupt { .. } | PdfError::NoPages
        ));
    }
}
