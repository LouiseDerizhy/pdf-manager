//! Compress a PDF (SPEC 4).
//!
//! Lossless work always runs: unused objects are dropped, identical streams are stored
//! once, Flate streams are recompressed at the highest level, and the file is written
//! with object streams and a cross-reference stream. Lossy presets additionally
//! downsample images shown above a resolution threshold and re-encode them as JPEG.
//!
//! Rules: the original is never modified; an image is replaced only when the new
//! encoding is clearly smaller; if the whole result is not smaller than the input, no
//! output is produced ("already optimal"). Images that cannot be handled safely (CMYK,
//! JBIG2, JPEG 2000, fax, indexed colour, masks with /Matte, unusual decode arrays) are
//! left untouched and counted. A password-protected input is written back encrypted
//! with the same password.

use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ExtendedColorType, GrayImage, ImageFormat, RgbImage};
use lopdf::content::Content;
use lopdf::{Dictionary, Document, Object, ObjectId, SaveOptions, Stream};
use serde::{Deserialize, Serialize};

use crate::error::{PdfError, Result, guard};
use crate::inspect::{inherited, load_document};
use crate::progress::{Progress, ProgressSink};

/// Largest decoded image we will touch (pixels). Bigger ones are left alone.
pub const MAX_IMAGE_PIXELS: u64 = 120_000_000;
/// Bound for any stream we decode (content streams, Flate data).
const MAX_DECODED: usize = 512 * 1024 * 1024;
/// A re-encoded image must be at most this fraction of the old one to be used, unless
/// the change was requested (downsampling, grayscale).
const MIN_GAIN: f64 = 0.9;
const MAX_FORM_DEPTH: usize = 12;

// ---- options ------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Preset {
    Lossless,
    Balanced,
    Strong,
    Custom,
}

/// Lossy image settings.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageOptions {
    /// Resolution images are brought down to.
    pub target_dpi: f64,
    /// Only images shown above this resolution are downsampled (≥ `target_dpi`).
    pub threshold_dpi: f64,
    /// JPEG quality, 1–100.
    pub quality: u8,
    /// Convert colour images to grayscale.
    pub grayscale: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StripOptions {
    /// Document information and XMP metadata.
    pub metadata: bool,
    /// Embedded page thumbnails (/Thumb).
    pub thumbnails: bool,
    /// Embedded files and file attachment annotations.
    pub attachments: bool,
    /// JavaScript actions (document, page, field and link scripts).
    pub javascript: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressOptions {
    /// `None`: lossless only.
    pub images: Option<ImageOptions>,
    #[serde(default)]
    pub strip: StripOptions,
}

impl Preset {
    /// Image settings of a preset; `Custom` starts from Acrobat's usual "above 225 → 150".
    pub fn images(self) -> Option<ImageOptions> {
        match self {
            Preset::Lossless => None,
            Preset::Balanced => Some(ImageOptions {
                target_dpi: 150.0,
                threshold_dpi: 150.0,
                quality: 75,
                grayscale: false,
            }),
            Preset::Strong => Some(ImageOptions {
                target_dpi: 100.0,
                threshold_dpi: 100.0,
                quality: 60,
                grayscale: false,
            }),
            Preset::Custom => Some(ImageOptions {
                target_dpi: 150.0,
                threshold_dpi: 225.0,
                quality: 75,
                grayscale: false,
            }),
        }
    }
}

impl ImageOptions {
    pub fn validate(&self) -> Result<()> {
        let bad = |message: &str| {
            Err(PdfError::InvalidPlan {
                message: message.into(),
            })
        };
        if !(36.0..=1200.0).contains(&self.target_dpi) {
            return bad("Target resolution must be between 36 and 1200 DPI.");
        }
        if !(self.threshold_dpi >= self.target_dpi && self.threshold_dpi <= 2400.0) {
            return bad("Only downsample above must be at least the target resolution.");
        }
        if !(1..=100).contains(&self.quality) {
            return bad("JPEG quality must be between 1 and 100.");
        }
        Ok(())
    }
}

// ---- results ------------------------------------------------------------------------

/// Images left as they are, by reason.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedImages {
    pub cmyk: u32,
    pub jbig2: u32,
    pub jpx: u32,
    pub fax: u32,
    pub indexed: u32,
    pub masked: u32,
    pub too_large: u32,
    /// Other colour spaces, bit depths, decode arrays or damaged data.
    pub unsupported: u32,
}

impl SkippedImages {
    pub fn total(&self) -> u32 {
        self.cmyk
            + self.jbig2
            + self.jpx
            + self.fax
            + self.indexed
            + self.masked
            + self.too_large
            + self.unsupported
    }

    fn add(&mut self, r: Skip) {
        match r {
            Skip::Cmyk => self.cmyk += 1,
            Skip::Jbig2 => self.jbig2 += 1,
            Skip::Jpx => self.jpx += 1,
            Skip::Fax => self.fax += 1,
            Skip::Indexed => self.indexed += 1,
            Skip::Masked => self.masked += 1,
            Skip::TooLarge => self.too_large += 1,
            Skip::Unsupported => self.unsupported += 1,
        }
    }
}

/// What is in a file, before compressing (SPEC G2: show the plan first).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressAnalysis {
    pub byte_len: u64,
    pub page_count: u32,
    /// Image XObjects (soft masks not counted separately).
    pub image_count: u32,
    /// Stored size of all images and their masks.
    pub image_bytes: u64,
    /// Images the given settings would downsample.
    pub to_downsample: u32,
    /// Images that can be re-encoded (whether or not they are downsampled).
    pub eligible: u32,
    /// Resolution of each re-encodable image whose placement is known, so a UI can
    /// recount `to_downsample` for other settings without reading the file again.
    pub eligible_dpi: Vec<f64>,
    pub skipped: SkippedImages,
    /// Highest resolution an image is shown at, when known.
    pub max_dpi: Option<f64>,
    pub has_metadata: bool,
    pub has_thumbnails: bool,
    pub has_attachments: bool,
    pub has_javascript: bool,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    pub metadata: bool,
    pub thumbnails: u32,
    pub attachments: u32,
    pub javascript: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressReport {
    pub before: u64,
    /// Size of the result; equals `before` when the original was kept.
    pub after: u64,
    /// The result was not smaller: no output was produced.
    pub kept_original: bool,
    pub images_found: u32,
    pub images_downsampled: u32,
    /// Images re-encoded (downsampled ones included).
    pub images_recompressed: u32,
    pub skipped: SkippedImages,
    pub duplicates_merged: u32,
    pub unused_removed: u32,
    pub removed: Removed,
    /// The input was encrypted; the output keeps the same password.
    pub encrypted: bool,
}

// ---- public API ---------------------------------------------------------------------

/// Look at a PDF's images and extras without changing anything.
pub fn analyze(
    input: &[u8],
    password: Option<&str>,
    options: &CompressOptions,
) -> Result<CompressAnalysis> {
    if let Some(img) = &options.images {
        img.validate()?;
    }
    let doc = load_document(input, password)?;
    guard(|| {
        let images = survey_images(&doc);
        let mut a = CompressAnalysis {
            byte_len: input.len() as u64,
            page_count: doc.get_pages().len() as u32,
            image_count: images.len() as u32,
            image_bytes: 0,
            to_downsample: 0,
            eligible: 0,
            eligible_dpi: Vec::new(),
            skipped: SkippedImages::default(),
            max_dpi: None,
            has_metadata: has_metadata(&doc),
            has_thumbnails: count_thumbnails(&doc) > 0,
            has_attachments: has_attachments(&doc),
            has_javascript: !js_action_ids(&doc).is_empty() || has_js_names(&doc),
            encrypted: doc.encryption_state.is_some(),
        };
        for (id, img) in &images {
            a.image_bytes += stored_len(&doc, *id) + img.smask.map_or(0, |m| stored_len(&doc, m));
            if let Some(d) = img.dpi() {
                a.max_dpi = Some(a.max_dpi.map_or(d, |m: f64| m.max(d)));
            }
            match &img.kind {
                Err(r) => a.skipped.add(*r),
                Ok(_) => {
                    a.eligible += 1;
                    if let Some(d) = img.dpi() {
                        a.eligible_dpi.push(d);
                    }
                    if let Some(o) = &options.images
                        && img.resize_to(o).is_some()
                    {
                        a.to_downsample += 1;
                    }
                }
            }
        }
        Ok(a)
    })
}

/// Compress a PDF. Returns the new bytes, or `None` when the result would not be smaller
/// (the caller keeps the original), plus a report.
pub fn compress(
    input: &[u8],
    password: Option<&str>,
    options: &CompressOptions,
    sink: &dyn ProgressSink,
) -> Result<(Option<Vec<u8>>, CompressReport)> {
    if let Some(img) = &options.images {
        img.validate()?;
    }
    sink.check()?;
    let mut doc = load_document(input, password)?;
    guard(move || {
        let encryption = doc.encryption_state.take();
        let mut report = CompressReport {
            before: input.len() as u64,
            after: input.len() as u64,
            kept_original: false,
            images_found: 0,
            images_downsampled: 0,
            images_recompressed: 0,
            skipped: SkippedImages::default(),
            duplicates_merged: 0,
            unused_removed: 0,
            removed: Removed::default(),
            encrypted: encryption.is_some(),
        };

        report.removed = strip(&mut doc, &options.strip);

        // Images: survey once (placements → resolution), then re-encode one at a time.
        let images = survey_images(&doc);
        report.images_found = images.len() as u32;
        let total = images.len() as u64;
        for (i, (id, img)) in images.iter().enumerate() {
            sink.check()?;
            sink.report(Progress {
                done: i as u64,
                total,
                stage: "images",
                output: None,
            });
            let kind = match &img.kind {
                Err(r) => {
                    report.skipped.add(*r);
                    continue;
                }
                Ok(k) => *k,
            };
            let Some(opts) = &options.images else {
                continue;
            };
            match reencode(&doc, *id, img, kind, opts) {
                Ok(Some((stream, resized))) => {
                    doc.objects.insert(*id, Object::Stream(stream));
                    report.images_recompressed += 1;
                    if resized {
                        report.images_downsampled += 1;
                    }
                }
                Ok(None) => {}
                Err(r) => report.skipped.add(r),
            }
        }

        sink.check()?;
        sink.report(Progress {
            done: 0,
            total: 1,
            stage: "streams",
            output: None,
        });
        report.duplicates_merged = merge_duplicate_streams(&mut doc);
        recompress_streams(&mut doc, sink)?;
        report.unused_removed = doc.prune_objects().len() as u32;

        sink.check()?;
        sink.report(Progress {
            done: 0,
            total: 1,
            stage: "write",
            output: None,
        });
        if let Some(state) = &encryption {
            doc.encrypt(state).map_err(|e| PdfError::Write {
                detail: e.to_string(),
            })?;
        }
        let mut out = Vec::new();
        let opts = SaveOptions::builder()
            .use_object_streams(true)
            .use_xref_streams(true)
            .max_objects_per_stream(200)
            .compression_level(9)
            .build();
        doc.save_with_options(&mut out, opts)
            .map_err(|e| PdfError::Write {
                detail: e.to_string(),
            })?;

        if out.len() >= input.len() {
            report.kept_original = true;
            return Ok((None, report));
        }
        report.after = out.len() as u64;
        Ok((Some(out), report))
    })
}

// ---- image survey -------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Skip {
    Cmyk,
    Jbig2,
    Jpx,
    Fax,
    Indexed,
    Masked,
    TooLarge,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Encoding {
    Jpeg,
    /// Uncompressed samples after the stream's filters (Flate, LZW, ...).
    Raw,
}

#[derive(Debug, Clone, Copy)]
struct ImageKind {
    encoding: Encoding,
    width: u32,
    height: u32,
    /// 1 (gray) or 3 (RGB).
    comps: u8,
}

#[derive(Debug, Clone)]
struct SurveyedImage {
    kind: std::result::Result<ImageKind, Skip>,
    smask: Option<ObjectId>,
    /// Lowest resolution per image axis over all placements found (pixels per inch).
    dpi_x: Option<f64>,
    dpi_y: Option<f64>,
}

impl SurveyedImage {
    fn dpi(&self) -> Option<f64> {
        match (self.dpi_x, self.dpi_y) {
            (Some(x), Some(y)) => Some(x.max(y)),
            _ => None,
        }
    }

    /// New pixel size when the image is shown above the threshold.
    fn resize_to(&self, o: &ImageOptions) -> Option<(u32, u32)> {
        let k = self.kind.as_ref().ok()?;
        let (dx, dy) = (self.dpi_x?, self.dpi_y?);
        if dx.max(dy) <= o.threshold_dpi {
            return None;
        }
        let axis = |px: u32, dpi: f64| {
            if dpi > o.target_dpi {
                ((px as f64 * o.target_dpi / dpi).round() as u32).max(1)
            } else {
                px
            }
        };
        let (w, h) = (axis(k.width, dx), axis(k.height, dy));
        (w < k.width || h < k.height).then_some((w, h))
    }
}

fn survey_images(doc: &Document) -> Vec<(ObjectId, SurveyedImage)> {
    let mut images: HashMap<ObjectId, SurveyedImage> = HashMap::new();
    for (&id, obj) in &doc.objects {
        if let Object::Stream(s) = obj
            && name_is(s.dict.get(b"Subtype").ok(), b"Image")
        {
            let smask = s
                .dict
                .get(b"SMask")
                .ok()
                .and_then(|o| o.as_reference().ok());
            images.insert(
                id,
                SurveyedImage {
                    kind: classify(doc, s),
                    smask,
                    dpi_x: None,
                    dpi_y: None,
                },
            );
        }
    }
    // Soft masks are images too, but belong to their parent.
    let masks: HashSet<ObjectId> = images.values().filter_map(|i| i.smask).collect();
    images.retain(|id, _| !masks.contains(id));

    for (_, page_id) in doc.get_pages() {
        let Ok(content) = doc.get_page_content_with_limit(page_id, MAX_DECODED) else {
            continue;
        };
        let resources = inherited(doc, page_id, b"Resources")
            .and_then(|r| doc.dereference(r).ok())
            .and_then(|(_, o)| o.as_dict().ok());
        let mut visiting = Vec::new();
        walk(
            doc,
            &content,
            resources,
            IDENTITY,
            &mut images,
            &mut visiting,
        );
    }

    let mut out: Vec<_> = images.into_iter().collect();
    out.sort_by_key(|(id, _)| *id);
    out
}

type Matrix = [f64; 6];
const IDENTITY: Matrix = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `m × n` (PDF row-vector convention: apply `m`, then `n`).
fn mul(m: &Matrix, n: &Matrix) -> Matrix {
    [
        m[0] * n[0] + m[1] * n[2],
        m[0] * n[1] + m[1] * n[3],
        m[2] * n[0] + m[3] * n[2],
        m[2] * n[1] + m[3] * n[3],
        m[4] * n[0] + m[5] * n[2] + n[4],
        m[4] * n[1] + m[5] * n[3] + n[5],
    ]
}

fn number(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(i) => Some(*i as f64),
        Object::Real(r) => Some(*r),
        _ => None,
    }
}

fn matrix_of(ops: &[Object]) -> Option<Matrix> {
    if ops.len() != 6 {
        return None;
    }
    let mut m = [0.0; 6];
    for (slot, o) in m.iter_mut().zip(ops) {
        *slot = number(o)?;
    }
    Some(m)
}

/// Follow a content stream, recording the size every image is drawn at.
fn walk(
    doc: &Document,
    content: &[u8],
    resources: Option<&Dictionary>,
    base: Matrix,
    images: &mut HashMap<ObjectId, SurveyedImage>,
    visiting: &mut Vec<ObjectId>,
) {
    let Ok(ops) = Content::decode(content) else {
        return;
    };
    let xobjects = resources
        .and_then(|r| r.get(b"XObject").ok())
        .and_then(|o| doc.dereference(o).ok())
        .and_then(|(_, o)| o.as_dict().ok());
    let mut ctm = base;
    let mut stack: Vec<Matrix> = Vec::new();
    for op in &ops.operations {
        match op.operator.as_str() {
            "q" => stack.push(ctm),
            "Q" => ctm = stack.pop().unwrap_or(base),
            "cm" => {
                if let Some(m) = matrix_of(&op.operands) {
                    ctm = mul(&m, &ctm);
                }
            }
            "Do" => {
                let Some(id) = op
                    .operands
                    .first()
                    .and_then(|n| n.as_name().ok())
                    .and_then(|n| xobjects?.get(n).ok())
                    .and_then(|o| o.as_reference().ok())
                else {
                    continue;
                };
                if let Some(img) = images.get_mut(&id) {
                    if let Ok(k) = &img.kind {
                        record(img, k.width, k.height, &ctm);
                    } else if let Ok(Object::Stream(s)) = doc.get_object(id) {
                        // Skipped images still get a resolution for the summary.
                        let w = int(&s.dict, b"Width").unwrap_or(0) as u32;
                        let h = int(&s.dict, b"Height").unwrap_or(0) as u32;
                        record(img, w, h, &ctm);
                    }
                    continue;
                }
                let Ok(Object::Stream(form)) = doc.get_object(id) else {
                    continue;
                };
                if !name_is(form.dict.get(b"Subtype").ok(), b"Form")
                    || visiting.contains(&id)
                    || visiting.len() >= MAX_FORM_DEPTH
                {
                    continue;
                }
                let Ok(data) = form.decompressed_content_with_limit(MAX_DECODED) else {
                    continue;
                };
                let m = form
                    .dict
                    .get(b"Matrix")
                    .ok()
                    .and_then(|o| o.as_array().ok())
                    .and_then(|a| matrix_of(a))
                    .unwrap_or(IDENTITY);
                let own = form
                    .dict
                    .get(b"Resources")
                    .ok()
                    .and_then(|o| doc.dereference(o).ok())
                    .and_then(|(_, o)| o.as_dict().ok());
                visiting.push(id);
                walk(
                    doc,
                    &data,
                    own.or(resources),
                    mul(&m, &ctm),
                    images,
                    visiting,
                );
                visiting.pop();
            }
            _ => {}
        }
    }
}

fn record(img: &mut SurveyedImage, w: u32, h: u32, ctm: &Matrix) {
    // The image's unit square maps to these lengths (pt) on the page, whatever the rotation.
    let wpt = ctm[0].hypot(ctm[1]);
    let hpt = ctm[2].hypot(ctm[3]);
    if wpt < 0.5 || hpt < 0.5 || w == 0 || h == 0 {
        return;
    }
    let dx = w as f64 * 72.0 / wpt;
    let dy = h as f64 * 72.0 / hpt;
    img.dpi_x = Some(img.dpi_x.map_or(dx, |v| v.min(dx)));
    img.dpi_y = Some(img.dpi_y.map_or(dy, |v| v.min(dy)));
}

fn name_is(o: Option<&Object>, name: &[u8]) -> bool {
    o.and_then(|o| o.as_name().ok()).is_some_and(|n| n == name)
}

fn int(d: &Dictionary, key: &[u8]) -> Option<i64> {
    d.get(key).ok().and_then(|o| o.as_i64().ok())
}

fn stored_len(doc: &Document, id: ObjectId) -> u64 {
    match doc.get_object(id) {
        Ok(Object::Stream(s)) => s.content.len() as u64,
        _ => 0,
    }
}

/// Decide whether an image can be re-encoded safely.
fn classify(doc: &Document, s: &Stream) -> std::result::Result<ImageKind, Skip> {
    let d = &s.dict;
    if d.get(b"ImageMask").ok().and_then(|o| o.as_bool().ok()) == Some(true) {
        return Err(Skip::Masked);
    }
    let filters: Vec<Vec<u8>> = s
        .filters()
        .map(|f| f.into_iter().map(<[u8]>::to_vec).collect())
        .unwrap_or_default();
    for f in &filters {
        match f.as_slice() {
            b"JBIG2Decode" => return Err(Skip::Jbig2),
            b"JPXDecode" => return Err(Skip::Jpx),
            b"CCITTFaxDecode" | b"CCF" => return Err(Skip::Fax),
            _ => {}
        }
    }
    let encoding = match filters
        .iter()
        .position(|f| f == b"DCTDecode" || f == b"DCT")
    {
        Some(0) if filters.len() == 1 => Encoding::Jpeg,
        Some(_) => return Err(Skip::Unsupported),
        None => Encoding::Raw,
    };

    let comps = colour_components(doc, d.get(b"ColorSpace").ok())?;
    if int(d, b"BitsPerComponent") != Some(8) {
        return Err(Skip::Unsupported);
    }
    if let Ok(dec) = d.get(b"Decode").and_then(|o| o.as_array()) {
        let default = dec.len() == comps as usize * 2
            && dec
                .chunks(2)
                .all(|p| number(&p[0]) == Some(0.0) && number(&p[1]) == Some(1.0));
        if !default {
            return Err(Skip::Unsupported);
        }
    }
    if d.get(b"Mask").is_ok() {
        return Err(Skip::Masked);
    }
    if let Some(m) = d.get(b"SMask").ok().and_then(|o| o.as_reference().ok()) {
        // A /Matte mask is pre-multiplied with the image and must keep its size; others
        // are independent of the image's resolution.
        match doc.get_object(m) {
            Ok(Object::Stream(ms)) if ms.dict.get(b"Matte").is_err() => {}
            _ => return Err(Skip::Masked),
        }
    }
    let (Some(width), Some(height)) = (int(d, b"Width"), int(d, b"Height")) else {
        return Err(Skip::Unsupported);
    };
    if width <= 0 || height <= 0 || width > u32::MAX as i64 || height > u32::MAX as i64 {
        return Err(Skip::Unsupported);
    }
    if (width as u64) * (height as u64) > MAX_IMAGE_PIXELS {
        return Err(Skip::TooLarge);
    }
    Ok(ImageKind {
        encoding,
        width: width as u32,
        height: height as u32,
        comps,
    })
}

fn colour_components(doc: &Document, cs: Option<&Object>) -> std::result::Result<u8, Skip> {
    let Some(cs) = cs else {
        return Err(Skip::Unsupported);
    };
    let cs = doc.dereference(cs).map(|(_, o)| o).unwrap_or(cs);
    match cs {
        Object::Name(n) => match n.as_slice() {
            b"DeviceGray" | b"G" | b"CalGray" => Ok(1),
            b"DeviceRGB" | b"RGB" | b"CalRGB" => Ok(3),
            b"DeviceCMYK" | b"CMYK" => Err(Skip::Cmyk),
            b"Indexed" | b"I" => Err(Skip::Indexed),
            _ => Err(Skip::Unsupported),
        },
        Object::Array(a) => match a.first().and_then(|o| o.as_name().ok()) {
            Some(b"ICCBased") => {
                let n = a
                    .get(1)
                    .and_then(|o| doc.dereference(o).ok())
                    .and_then(|(_, o)| o.as_stream().ok())
                    .and_then(|s| int(&s.dict, b"N"));
                match n {
                    Some(1) => Ok(1),
                    Some(3) => Ok(3),
                    Some(4) => Err(Skip::Cmyk),
                    _ => Err(Skip::Unsupported),
                }
            }
            Some(b"CalGray") => Ok(1),
            Some(b"CalRGB") => Ok(3),
            Some(b"Indexed") | Some(b"I") => Err(Skip::Indexed),
            Some(b"DeviceN") | Some(b"Separation") => {
                // Spot colours print on their own plates; recolouring them is not safe.
                Err(Skip::Cmyk)
            }
            _ => Err(Skip::Unsupported),
        },
        _ => Err(Skip::Unsupported),
    }
}

// ---- image re-encoding --------------------------------------------------------------

/// Re-encode one image. `Ok(None)`: the new encoding is not worth it; keep the old one.
fn reencode(
    doc: &Document,
    id: ObjectId,
    img: &SurveyedImage,
    kind: ImageKind,
    o: &ImageOptions,
) -> std::result::Result<Option<(Stream, bool)>, Skip> {
    let Ok(Object::Stream(s)) = doc.get_object(id) else {
        return Err(Skip::Unsupported);
    };
    let pixels = decode_pixels(s, &kind).ok_or(Skip::Unsupported)?;
    let gray = kind.comps == 1 || o.grayscale;
    let mut pixels = if gray && kind.comps == 3 {
        DynamicImage::ImageLuma8(pixels.to_luma8())
    } else {
        pixels
    };
    let target = img.resize_to(o);
    if let Some((w, h)) = target {
        pixels = pixels.resize_exact(w, h, FilterType::CatmullRom);
    }
    let (w, h) = (pixels.width(), pixels.height());
    let mut jpeg = Vec::new();
    let mut enc = JpegEncoder::new_with_quality(&mut jpeg, o.quality);
    let encoded = if gray {
        enc.encode(pixels.to_luma8().as_raw(), w, h, ExtendedColorType::L8)
    } else {
        enc.encode(pixels.to_rgb8().as_raw(), w, h, ExtendedColorType::Rgb8)
    };
    encoded.map_err(|_| Skip::Unsupported)?;

    let old = s.content.len() as f64;
    let new = jpeg.len() as f64;
    let requested = target.is_some() || (o.grayscale && kind.comps == 3);
    let worth = if requested {
        new < old
    } else {
        new <= old * MIN_GAIN
    };
    if !worth {
        return Ok(None);
    }

    let mut dict = s.dict.clone();
    dict.set("Filter", Object::Name(b"DCTDecode".to_vec()));
    dict.remove(b"DecodeParms");
    dict.remove(b"Decode");
    dict.set("Width", Object::Integer(w as i64));
    dict.set("Height", Object::Integer(h as i64));
    dict.set("BitsPerComponent", Object::Integer(8));
    if gray && kind.comps == 3 {
        dict.set("ColorSpace", Object::Name(b"DeviceGray".to_vec()));
    }
    let mut stream = Stream::new(dict, jpeg);
    stream.allows_compression = false;
    Ok(Some((stream, target.is_some())))
}

fn decode_pixels(s: &Stream, k: &ImageKind) -> Option<DynamicImage> {
    let (w, h) = (k.width, k.height);
    match k.encoding {
        Encoding::Jpeg => {
            let img = image::load(Cursor::new(&s.content), ImageFormat::Jpeg).ok()?;
            if img.width() != w || img.height() != h {
                return None;
            }
            // CMYK JPEGs were excluded by colour space; a mismatch here is a damaged file.
            let jpeg_comps = img.color().channel_count();
            if jpeg_comps != 1 && jpeg_comps != 3 {
                return None;
            }
            Some(if k.comps == 1 {
                DynamicImage::ImageLuma8(img.to_luma8())
            } else {
                DynamicImage::ImageRgb8(img.to_rgb8())
            })
        }
        Encoding::Raw => {
            let need = w as usize * h as usize * k.comps as usize;
            let mut data = s.decompressed_content_with_limit(need.max(1) + 1024).ok()?;
            if data.len() < need {
                return None;
            }
            data.truncate(need);
            if k.comps == 1 {
                GrayImage::from_raw(w, h, data).map(DynamicImage::ImageLuma8)
            } else {
                RgbImage::from_raw(w, h, data).map(DynamicImage::ImageRgb8)
            }
        }
    }
}

// ---- lossless -----------------------------------------------------------------------

/// Store identical streams once. Returns how many copies were dropped.
fn merge_duplicate_streams(doc: &mut Document) -> u32 {
    let mut seen: HashMap<u64, Vec<ObjectId>> = HashMap::new();
    let mut replace: HashMap<ObjectId, ObjectId> = HashMap::new();
    let ids: Vec<ObjectId> = doc.objects.keys().copied().collect();
    for id in ids {
        let Some(Object::Stream(s)) = doc.objects.get(&id) else {
            continue;
        };
        if name_is(s.dict.get(b"Type").ok(), b"XRef")
            || name_is(s.dict.get(b"Type").ok(), b"ObjStm")
        {
            continue;
        }
        let dict_text = format!("{:?}", s.dict);
        let mut h = DefaultHasher::new();
        dict_text.hash(&mut h);
        s.content.hash(&mut h);
        let bucket = seen.entry(h.finish()).or_default();
        let same = bucket.iter().copied().find(|other| {
            matches!(doc.objects.get(other), Some(Object::Stream(o))
                if o.content == s.content && format!("{:?}", o.dict) == dict_text)
        });
        match same {
            Some(keep) => {
                replace.insert(id, keep);
            }
            None => bucket.push(id),
        }
    }
    if replace.is_empty() {
        return 0;
    }
    for obj in doc.objects.values_mut() {
        retarget(obj, &replace);
    }
    for v in doc.trailer.iter_mut() {
        retarget(v.1, &replace);
    }
    for id in replace.keys() {
        doc.objects.remove(id);
    }
    replace.len() as u32
}

fn retarget(obj: &mut Object, map: &HashMap<ObjectId, ObjectId>) {
    match obj {
        Object::Reference(id) => {
            if let Some(n) = map.get(id) {
                *id = *n;
            }
        }
        Object::Array(a) => a.iter_mut().for_each(|o| retarget(o, map)),
        Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| retarget(o, map)),
        Object::Stream(s) => s.dict.iter_mut().for_each(|(_, o)| retarget(o, map)),
        _ => {}
    }
}

/// Flate-compress unfiltered streams and recompress plain Flate streams at level 9,
/// keeping whichever encoding is smaller.
fn recompress_streams(doc: &mut Document, sink: &dyn ProgressSink) -> Result<()> {
    for (n, obj) in doc.objects.values_mut().enumerate() {
        if n % 64 == 0 {
            sink.check()?;
        }
        let Object::Stream(s) = obj else {
            continue;
        };
        if !s.allows_compression {
            continue;
        }
        let filters: Option<Vec<Vec<u8>>> = s
            .filters()
            .ok()
            .map(|f| f.into_iter().map(<[u8]>::to_vec).collect());
        match filters.as_deref() {
            None => {
                let _ = s.compress();
            }
            Some([f]) if f == b"FlateDecode" && s.dict.get(b"DecodeParms").is_err() => {
                let mut copy = s.clone();
                if copy.decompress().is_ok() && copy.compress().is_ok() {
                    let flated = copy.dict.get(b"Filter").is_ok();
                    if flated && copy.content.len() < s.content.len() {
                        *s = copy;
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

// ---- removing extras ----------------------------------------------------------------

fn catalog_id(doc: &Document) -> Option<ObjectId> {
    doc.trailer.get(b"Root").ok()?.as_reference().ok()
}

/// The catalog's /Names dictionary, as an object id when it is indirect.
fn names_location(doc: &Document) -> Option<(Option<ObjectId>, &Dictionary)> {
    let names = doc.catalog().ok()?.get(b"Names").ok()?;
    let (id, obj) = doc.dereference(names).ok()?;
    Some((id, obj.as_dict().ok()?))
}

fn has_metadata(doc: &Document) -> bool {
    doc.trailer.get(b"Info").is_ok() || doc.catalog().is_ok_and(|c| c.get(b"Metadata").is_ok())
}

fn count_thumbnails(doc: &Document) -> u32 {
    doc.get_pages()
        .values()
        .filter(|id| {
            doc.get_dictionary(**id)
                .is_ok_and(|d| d.get(b"Thumb").is_ok())
        })
        .count() as u32
}

fn has_attachments(doc: &Document) -> bool {
    names_location(doc).is_some_and(|(_, n)| n.get(b"EmbeddedFiles").is_ok())
        || !attachment_annots(doc).is_empty()
}

fn has_js_names(doc: &Document) -> bool {
    names_location(doc).is_some_and(|(_, n)| n.get(b"JavaScript").is_ok())
}

/// File attachment annotations, as (page id, annotation id).
fn attachment_annots(doc: &Document) -> Vec<(ObjectId, ObjectId)> {
    let mut out = Vec::new();
    for page in doc.get_pages().values() {
        let Some(annots) = doc
            .get_dictionary(*page)
            .ok()
            .and_then(|d| d.get(b"Annots").ok())
            .and_then(|o| doc.dereference(o).ok())
            .and_then(|(_, o)| o.as_array().ok())
        else {
            continue;
        };
        for a in annots {
            if let Ok(id) = a.as_reference()
                && doc
                    .get_dictionary(id)
                    .is_ok_and(|d| name_is(d.get(b"Subtype").ok(), b"FileAttachment"))
            {
                out.push((*page, id));
            }
        }
    }
    out
}

/// Ids of action dictionaries that run JavaScript.
fn js_action_ids(doc: &Document) -> HashSet<ObjectId> {
    doc.objects
        .iter()
        .filter(|(_, o)| {
            o.as_dict()
                .is_ok_and(|d| name_is(d.get(b"S").ok(), b"JavaScript"))
        })
        .map(|(id, _)| *id)
        .collect()
}

fn count_name_tree(doc: &Document, node: &Object, depth: usize) -> u32 {
    let Some(d) = doc
        .dereference(node)
        .ok()
        .and_then(|(_, o)| o.as_dict().ok())
    else {
        return 0;
    };
    let leaves = d
        .get(b"Names")
        .ok()
        .and_then(|o| o.as_array().ok())
        .map_or(0, |a| (a.len() / 2) as u32);
    let kids = if depth < 32 {
        d.get(b"Kids")
            .ok()
            .and_then(|o| o.as_array().ok())
            .map_or(0, |k| {
                k.iter().map(|c| count_name_tree(doc, c, depth + 1)).sum()
            })
    } else {
        0
    };
    leaves + kids
}

fn strip(doc: &mut Document, o: &StripOptions) -> Removed {
    let mut removed = Removed::default();
    let cat = catalog_id(doc);

    if o.metadata {
        removed.metadata = has_metadata(doc);
        doc.trailer.remove(b"Info");
        for obj in doc.objects.values_mut() {
            match obj {
                Object::Dictionary(d) => {
                    d.remove(b"Metadata");
                }
                Object::Stream(s) => {
                    s.dict.remove(b"Metadata");
                }
                _ => {}
            }
        }
    }

    if o.thumbnails {
        for page in doc.get_pages().values() {
            if let Ok(d) = doc.get_dictionary_mut(*page)
                && d.remove(b"Thumb").is_some()
            {
                removed.thumbnails += 1;
            }
        }
    }

    if o.attachments {
        if let Some((id, names)) = names_location(doc) {
            if let Ok(tree) = names.get(b"EmbeddedFiles") {
                removed.attachments += count_name_tree(doc, tree, 0).max(1);
            }
            remove_from_names(doc, id, b"EmbeddedFiles");
        }
        if let Some(c) = cat.and_then(|c| doc.get_dictionary_mut(c).ok()) {
            c.remove(b"AF");
        }
        let annots = attachment_annots(doc);
        removed.attachments += annots.len() as u32;
        let drop: HashSet<ObjectId> = annots.iter().map(|(_, a)| *a).collect();
        let pages: HashSet<ObjectId> = annots.iter().map(|(p, _)| *p).collect();
        for page in pages {
            filter_annots(doc, page, &drop);
        }
    }

    if o.javascript {
        if let Some((id, names)) = names_location(doc) {
            if let Ok(tree) = names.get(b"JavaScript") {
                removed.javascript += count_name_tree(doc, tree, 0).max(1);
            }
            remove_from_names(doc, id, b"JavaScript");
        }
        let js = js_action_ids(doc);
        let is_js = |o: &Object| match o {
            Object::Reference(id) => js.contains(id),
            Object::Dictionary(d) => name_is(d.get(b"S").ok(), b"JavaScript"),
            _ => false,
        };
        for obj in doc.objects.values_mut() {
            let d = match obj {
                Object::Dictionary(d) => d,
                Object::Stream(s) => &mut s.dict,
                _ => continue,
            };
            // Additional actions (page open/close, field keystroke/format/calculate, ...).
            if d.remove(b"AA").is_some() {
                removed.javascript += 1;
            }
            for key in [&b"A"[..], b"OpenAction"] {
                if d.get(key).is_ok_and(is_js) {
                    d.remove(key);
                    removed.javascript += 1;
                }
            }
        }
    }
    removed
}

fn remove_from_names(doc: &mut Document, names_id: Option<ObjectId>, key: &[u8]) {
    let dict = match names_id {
        Some(id) => doc.get_dictionary_mut(id).ok(),
        None => catalog_id(doc)
            .and_then(|c| doc.get_dictionary_mut(c).ok())
            .and_then(|c| c.get_mut(b"Names").ok())
            .and_then(|n| n.as_dict_mut().ok()),
    };
    if let Some(d) = dict {
        d.remove(key);
    }
}

fn filter_annots(doc: &mut Document, page: ObjectId, drop: &HashSet<ObjectId>) {
    let keep = |a: &Object| a.as_reference().map_or(true, |id| !drop.contains(&id));
    let target = doc
        .get_dictionary(page)
        .ok()
        .and_then(|d| d.get(b"Annots").ok())
        .and_then(|o| o.as_reference().ok());
    let arr = match target {
        Some(id) => doc
            .get_object_mut(id)
            .ok()
            .and_then(|o| o.as_array_mut().ok()),
        None => doc
            .get_dictionary_mut(page)
            .ok()
            .and_then(|d| d.get_mut(b"Annots").ok())
            .and_then(|o| o.as_array_mut().ok()),
    };
    if let Some(a) = arr {
        a.retain(keep);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matrix_product_applies_left_first() {
        // Scale by 2, then translate by (10, 0).
        let m = mul(
            &[2.0, 0.0, 0.0, 2.0, 0.0, 0.0],
            &[1.0, 0.0, 0.0, 1.0, 10.0, 0.0],
        );
        assert_eq!(m, [2.0, 0.0, 0.0, 2.0, 10.0, 0.0]);
        let r = mul(
            &[0.0, 1.0, -1.0, 0.0, 0.0, 0.0],
            &[3.0, 0.0, 0.0, 3.0, 0.0, 0.0],
        );
        assert_eq!(r, [0.0, 3.0, -3.0, 0.0, 0.0, 0.0]);
    }

    #[test]
    fn resize_only_above_threshold_and_per_axis() {
        let img = |dx: f64, dy: f64| SurveyedImage {
            kind: Ok(ImageKind {
                encoding: Encoding::Raw,
                width: 3000,
                height: 1500,
                comps: 3,
            }),
            smask: None,
            dpi_x: Some(dx),
            dpi_y: Some(dy),
        };
        let o = Preset::Custom.images().unwrap(); // above 225 → 150
        assert_eq!(img(200.0, 200.0).resize_to(&o), None);
        assert_eq!(img(300.0, 300.0).resize_to(&o), Some((1500, 750)));
        // Stretched: only the over-resolved axis shrinks.
        assert_eq!(img(300.0, 100.0).resize_to(&o), Some((1500, 1500)));
        let unknown = SurveyedImage {
            dpi_x: None,
            dpi_y: None,
            ..img(0.0, 0.0)
        };
        assert_eq!(unknown.resize_to(&o), None);
    }

    #[test]
    fn options_are_validated() {
        let mut o = Preset::Balanced.images().unwrap();
        assert!(o.validate().is_ok());
        o.quality = 0;
        assert!(o.validate().is_err());
        let mut o = Preset::Balanced.images().unwrap();
        o.threshold_dpi = 100.0;
        assert!(o.validate().is_err());
        o.threshold_dpi = 150.0;
        o.target_dpi = 10.0;
        assert!(o.validate().is_err());
    }
}
