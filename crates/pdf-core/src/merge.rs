//! Merge several PDFs into one (SPEC 2).
//!
//! Like split, merging is planned first: [`preview_merge`] works from page
//! information only (no file access) and returns a [`MergePlan`] that says, for
//! every output page, where it comes from, how large it is and where the source
//! content lands. [`merge`] executes exactly that plan.
//!
//! Two page-size modes:
//! - **Keep**: pages are copied as they are (annotations, links, form fields kept).
//! - **Uniform**: every source page becomes a Form XObject drawn on a new page of
//!   the target size with a `cm` matrix (scale + rotate + translate). The source's
//!   `/Rotate` and `/CropBox` are applied first. Annotations, links and form fields
//!   cannot follow that transform reliably, so they are **dropped** in this mode;
//!   the UI says so.

use lopdf::{Dictionary, Document, Object, ObjectId, Stream, dictionary};
use serde::{Deserialize, Serialize};

use crate::error::{PdfError, Result, guard};
use crate::extract::{ExtractOptions, build_outline, extract_pages, save};
use crate::inspect::{OutlineEntry, PageInfo, load_document, outline, page_info};
use crate::progress::{Progress, ProgressSink};
use crate::ranges::{RangeWarning, parse_ranges};

/// Points per millimetre.
pub const PT_PER_MM: f64 = 72.0 / 25.4;
/// Largest page side PDF viewers are required to handle (200 in).
const MAX_SIDE_PT: f64 = 14_400.0;
/// Bound for decoding one page's content when it is turned into a Form XObject.
const MAX_PAGE_CONTENT: usize = 512 * 1024 * 1024;
const EPS: f64 = 0.01;

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TargetSize {
    A4,
    Letter,
    Legal,
    A3,
    A5,
    /// The (displayed) size of the first output page, in its own orientation.
    FirstPage,
    /// The (displayed) size of the largest page by area, in its own orientation.
    Largest,
    Custom {
        width_mm: f64,
        height_mm: f64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scaling {
    /// Whole content visible; the rest of the page stays white.
    Fit,
    /// Content covers the page; what sticks out is cut off.
    Fill,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Orientation {
    Portrait,
    Landscape,
    /// Whichever orientation most selected pages have (portrait on a tie).
    Majority,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "mode",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PageSizeMode {
    Keep,
    Uniform {
        target: TargetSize,
        scaling: Scaling,
        /// Turn content 90° when its orientation differs from the page's.
        auto_rotate: bool,
        /// Only for preset and custom targets; first/largest page keep their own.
        orientation: Orientation,
        margin_mm: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeFileSpec {
    /// File name, shown in errors and used for the per-file bookmark.
    pub name: String,
    /// Pages to take, Splitter syntax. Empty = all pages.
    #[serde(default)]
    pub ranges: String,
    /// Extra clockwise rotation for every page of this file: 0, 90, 180 or 270.
    #[serde(default)]
    pub rotate: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeRequest {
    pub files: Vec<MergeFileSpec>,
    pub size: PageSizeMode,
    /// Add a blank page after every file with an odd page count (duplex printing).
    #[serde(default)]
    pub blank_after_odd: bool,
    /// One bookmark per source file, titled with its name.
    #[serde(default)]
    pub file_bookmarks: bool,
    /// Keep the sources' own bookmarks (nested under the file bookmark if any).
    #[serde(default)]
    pub keep_bookmarks: bool,
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

/// Where the source content goes on a uniform-size page.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    /// Box covered by the (rotated, scaled) source crop box, in points from the
    /// bottom-left corner of the output page.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Total clockwise rotation applied to the source's unrotated crop box:
    /// its `/Rotate`, the file rotation and auto-rotation.
    pub rotation: u16,
    /// Clip to the area inside the margins (Fill).
    pub clip: Option<[f64; 4]>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedPage {
    /// Source file index; `None` for an inserted blank page.
    pub file: Option<usize>,
    /// 1-based source page; 0 for a blank page.
    pub page: u32,
    /// Output page size in points.
    pub width: f64,
    pub height: f64,
    /// `None`: the page is copied as it is (Keep mode, blank pages).
    pub placement: Option<Placement>,
    /// Content was turned 90° to match the page orientation.
    pub auto_rotated: bool,
    /// Keep mode: clockwise rotation added to the page's `/Rotate`.
    pub extra_rotate: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedFile {
    pub name: String,
    /// Pages taken from this file.
    pub page_count: u32,
    /// 0-based index of its first page in the output.
    pub first_output_page: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MergeWarning {
    Range {
        file: usize,
        warning: RangeWarning,
    },
    /// Uniform size drops annotations, links and form fields.
    AnnotationsDropped,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePlan {
    pub pages: Vec<PlannedPage>,
    pub files: Vec<PlannedFile>,
    /// Shown with the preview; not needed to execute the plan.
    #[serde(default, skip_deserializing)]
    pub warnings: Vec<MergeWarning>,
    pub file_bookmarks: bool,
    pub keep_bookmarks: bool,
}

/// Plan a merge. `files[i]` are the pages of input `i` as [`crate::inspect`] reports them.
pub fn preview_merge(files: &[Vec<PageInfo>], req: &MergeRequest) -> Result<MergePlan> {
    if req.files.is_empty() {
        return Err(invalid("Add at least one PDF to merge."));
    }
    if files.len() != req.files.len() {
        return Err(invalid("The file list changed. Try again."));
    }
    let mut warnings = Vec::new();

    // 1. Selected pages, with their displayed size after /Rotate and the file rotation.
    struct Sel<'a> {
        file: usize,
        info: &'a PageInfo,
        rotation: u16,
        width: f64,
        height: f64,
    }
    let mut selected: Vec<Vec<Sel>> = Vec::with_capacity(files.len());
    for (i, (pages, spec)) in files.iter().zip(&req.files).enumerate() {
        if pages.is_empty() {
            return Err(PdfError::NoPages.in_file(i, &spec.name));
        }
        if spec.rotate % 90 != 0 {
            return Err(
                invalid("Rotation must be 0, 90, 180 or 270 degrees.").in_file(i, &spec.name)
            );
        }
        let numbers: Vec<u32> = if spec.ranges.trim().is_empty() {
            (1..=pages.len() as u32).collect()
        } else {
            let list = parse_ranges(&spec.ranges, pages.len() as u32)
                .map_err(|e| PdfError::Range(e).in_file(i, &spec.name))?;
            warnings.extend(
                list.warnings
                    .iter()
                    .cloned()
                    .map(|warning| MergeWarning::Range { file: i, warning }),
            );
            list.all_pages()
        };
        let sel = numbers
            .into_iter()
            .map(|n| {
                let info = &pages[n as usize - 1];
                let rotation = (info.rotate + spec.rotate) % 360;
                let (w, h) = crop_size(info);
                let (width, height) = if rotation % 180 == 90 { (h, w) } else { (w, h) };
                Sel {
                    file: i,
                    info,
                    rotation,
                    width,
                    height,
                }
            })
            .collect();
        selected.push(sel);
    }

    // 2. Target size.
    let uniform = match req.size {
        PageSizeMode::Keep => None,
        PageSizeMode::Uniform {
            target,
            scaling,
            auto_rotate,
            orientation,
            margin_mm,
        } => {
            let all = || selected.iter().flatten();
            let (w, h) = match target {
                TargetSize::FirstPage => {
                    let p = all().next().expect("non-empty");
                    (p.width, p.height)
                }
                TargetSize::Largest => all()
                    .map(|p| (p.width, p.height))
                    .fold((0.0, 0.0), |a, b| if b.0 * b.1 > a.0 * a.1 { b } else { a }),
                other => {
                    let (w, h) = preset_mm(other);
                    if !(w > 0.0 && h > 0.0)
                        || w * PT_PER_MM > MAX_SIDE_PT
                        || h * PT_PER_MM > MAX_SIDE_PT
                    {
                        return Err(invalid(
                            "Enter a page size between 1 and 5080 mm on each side.",
                        ));
                    }
                    let (short, long) = (w.min(h) * PT_PER_MM, w.max(h) * PT_PER_MM);
                    let landscape = match orientation {
                        Orientation::Portrait => false,
                        Orientation::Landscape => true,
                        Orientation::Majority => {
                            let wide = all().filter(|p| p.width > p.height).count();
                            wide * 2 > all().count()
                        }
                    };
                    if landscape {
                        (long, short)
                    } else {
                        (short, long)
                    }
                }
            };
            if margin_mm.is_nan() || margin_mm < 0.0 {
                return Err(invalid("The margin cannot be negative."));
            }
            let m = margin_mm * PT_PER_MM;
            if w - 2.0 * m < 1.0 || h - 2.0 * m < 1.0 {
                return Err(invalid(
                    "The margin is too large for this page size: nothing would be left to print on.",
                ));
            }
            Some((w, h, m, scaling, auto_rotate))
        }
    };

    // 3. Pages.
    let mut pages = Vec::new();
    let mut planned_files = Vec::new();
    let last_file = selected.len() - 1;
    for (i, sel) in selected.iter().enumerate() {
        planned_files.push(PlannedFile {
            name: req.files[i].name.clone(),
            page_count: sel.len() as u32,
            first_output_page: pages.len(),
        });
        for p in sel {
            pages.push(match uniform {
                None => PlannedPage {
                    file: Some(p.file),
                    page: p.info.number,
                    width: p.width,
                    height: p.height,
                    placement: None,
                    auto_rotated: false,
                    extra_rotate: req.files[i].rotate % 360,
                },
                Some((w, h, m, scaling, auto_rotate)) => {
                    let (bw, bh) = (w - 2.0 * m, h - 2.0 * m);
                    let (mut cw, mut ch) = (p.width, p.height);
                    let mut rotation = p.rotation;
                    let turn = auto_rotate
                        && (cw - ch).abs() > EPS
                        && (bw - bh).abs() > EPS
                        && (cw > ch) != (bw > bh);
                    if turn {
                        // Quarter turn counter-clockwise: the content's top ends up on the left.
                        rotation = (rotation + 270) % 360;
                        std::mem::swap(&mut cw, &mut ch);
                    }
                    let s = match scaling {
                        Scaling::Fit => (bw / cw).min(bh / ch),
                        Scaling::Fill => (bw / cw).max(bh / ch),
                    };
                    let (pw, ph) = (cw * s, ch * s);
                    let overflows = pw > bw + EPS || ph > bh + EPS;
                    PlannedPage {
                        file: Some(p.file),
                        page: p.info.number,
                        width: w,
                        height: h,
                        placement: Some(Placement {
                            x: m + (bw - pw) / 2.0,
                            y: m + (bh - ph) / 2.0,
                            width: pw,
                            height: ph,
                            rotation,
                            clip: overflows.then_some([m, m, bw, bh]),
                        }),
                        auto_rotated: turn,
                        extra_rotate: 0,
                    }
                }
            });
        }
        if req.blank_after_odd && i != last_file && sel.len() % 2 == 1 {
            let (width, height) = match uniform {
                Some((w, h, ..)) => (w, h),
                None => pages
                    .last()
                    .map(|p: &PlannedPage| (p.width, p.height))
                    .unwrap_or((595.0, 842.0)),
            };
            pages.push(PlannedPage {
                file: None,
                page: 0,
                width,
                height,
                placement: None,
                auto_rotated: false,
                extra_rotate: 0,
            });
        }
    }
    if pages.iter().all(|p| p.file.is_none()) {
        return Err(invalid("No pages selected."));
    }
    if uniform.is_some() {
        warnings.push(MergeWarning::AnnotationsDropped);
    }
    Ok(MergePlan {
        pages,
        files: planned_files,
        warnings,
        file_bookmarks: req.file_bookmarks,
        keep_bookmarks: req.keep_bookmarks,
    })
}

fn preset_mm(t: TargetSize) -> (f64, f64) {
    match t {
        TargetSize::A4 => (210.0, 297.0),
        TargetSize::Letter => (215.9, 279.4),
        TargetSize::Legal => (215.9, 355.6),
        TargetSize::A3 => (297.0, 420.0),
        TargetSize::A5 => (148.0, 210.0),
        TargetSize::Custom {
            width_mm,
            height_mm,
        } => (width_mm, height_mm),
        TargetSize::FirstPage | TargetSize::Largest => unreachable!("not a preset"),
    }
}

fn crop_size(info: &PageInfo) -> (f64, f64) {
    let c = info.crop_box;
    (c[2] - c[0], c[3] - c[1])
}

fn invalid(message: impl Into<String>) -> PdfError {
    PdfError::InvalidPlan {
        message: message.into(),
    }
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

/// One input of [`merge`]: how to get its bytes. Called once per file, in order,
/// so only one source is in memory at a time.
pub type ReadInput<'a> = dyn FnMut(usize) -> Result<Vec<u8>> + 'a;

/// Execute a plan from [`preview_merge`]. `passwords[i]` unlocks input `i`.
pub fn merge(
    plan: &MergePlan,
    passwords: &[Option<String>],
    read: &mut ReadInput,
    sink: &dyn ProgressSink,
) -> Result<Vec<u8>> {
    let total = plan.pages.iter().filter(|p| p.file.is_some()).count() as u64;
    let mut done = 0u64;
    sink.report(Progress {
        done,
        total,
        stage: "merge",
        output: None,
    });

    let mut out = Document::with_version("1.4");
    let pages_id = out.new_object_id();
    let mut final_ids: Vec<Option<ObjectId>> = vec![None; plan.pages.len()];
    let mut entries: Vec<OutlineEntry> = Vec::new();
    let mut fields: Vec<Object> = Vec::new();
    let mut acroform: Option<Dictionary> = None;
    let uniform = plan.pages.iter().any(|p| p.placement.is_some());

    for (i, file) in plan.files.iter().enumerate() {
        sink.check()?;
        let positions: Vec<usize> = (0..plan.pages.len())
            .filter(|&k| plan.pages[k].file == Some(i))
            .collect();
        if positions.is_empty() {
            continue;
        }
        let src_pages: Vec<u32> = positions.iter().map(|&k| plan.pages[k].page).collect();
        let pw = passwords.get(i).and_then(|p| p.as_deref());
        let in_file = |e: PdfError| e.in_file(i, &file.name);

        let src = {
            let bytes = read(i).map_err(in_file)?;
            load_document(&bytes, pw).map_err(in_file)?
        };
        if src.version.as_str() > out.version.as_str() {
            out.version = src.version.clone();
        }
        let mut sub = guard(|| extract_pages(&src, &src_pages, ExtractOptions::default()))
            .map_err(in_file)?;
        sub.renumber_objects_with(out.max_id + 1);
        let sub_pages: Vec<ObjectId> = sub.get_pages().into_values().collect();
        let sub_catalog = sub.trailer.get(b"Root").and_then(Object::as_reference).ok();
        let sub_root = sub_catalog
            .and_then(|c| sub.get_dictionary(c).ok())
            .and_then(|c| c.get(b"Pages").and_then(Object::as_reference).ok());
        if !uniform
            && let Some(af) = sub_catalog
                .and_then(|c| sub.get_dictionary(c).ok())
                .and_then(|c| c.get(b"AcroForm").ok())
                .cloned()
        {
            let af = match af {
                Object::Reference(id) => sub.get_dictionary(id).ok().cloned(),
                Object::Dictionary(d) => Some(d),
                _ => None,
            };
            if let Some(af) = af {
                if let Ok(Object::Array(f)) = af.get(b"Fields") {
                    fields.extend(f.iter().cloned());
                }
                if acroform.is_none() {
                    acroform = Some(af);
                }
            }
        }
        for id in [sub_catalog, sub_root].into_iter().flatten() {
            sub.objects.remove(&id);
        }
        let sub_max = sub.objects.keys().map(|id| id.0).max().unwrap_or(0);
        out.objects.append(&mut sub.objects);
        out.max_id = out.max_id.max(sub_max);

        for (k, &pos) in positions.iter().enumerate() {
            sink.check()?;
            let planned = &plan.pages[pos];
            let page_id = sub_pages[k];
            let id = match planned.placement {
                None => {
                    let dict = out.get_dictionary_mut(page_id).map_err(PdfError::corrupt)?;
                    dict.set("Parent", pages_id);
                    if planned.extra_rotate != 0 {
                        let r = dict.get(b"Rotate").and_then(Object::as_i64).unwrap_or(0);
                        dict.set("Rotate", (r + planned.extra_rotate as i64).rem_euclid(360));
                    }
                    page_id
                }
                Some(placement) => {
                    guard(|| place_page(&mut out, page_id, pages_id, planned, &placement))
                        .map_err(in_file)?
                }
            };
            final_ids[pos] = Some(id);
            done += 1;
            sink.report(Progress {
                done,
                total,
                stage: "merge",
                output: None,
            });
        }

        // Bookmarks, in output page numbers (1-based).
        if plan.file_bookmarks {
            entries.push(OutlineEntry {
                level: 1,
                title: file.name.clone(),
                page: positions[0] as u32 + 1,
            });
        }
        if plan.keep_bookmarks {
            let shift = usize::from(plan.file_bookmarks);
            for e in outline(&src) {
                if let Some(k) = src_pages.iter().position(|p| *p == e.page) {
                    entries.push(OutlineEntry {
                        level: e.level + shift,
                        title: e.title,
                        page: positions[k] as u32 + 1,
                    });
                }
            }
        }
    }

    // Blank pages.
    for (pos, planned) in plan.pages.iter().enumerate() {
        if planned.file.is_none() {
            let id = out.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), planned.width.into(), planned.height.into()],
                "Resources" => Dictionary::new(),
            });
            final_ids[pos] = Some(id);
        }
    }
    let kids: Vec<ObjectId> = final_ids
        .into_iter()
        .map(|id| {
            id.ok_or_else(|| PdfError::Internal {
                detail: "a planned page was not produced".into(),
            })
        })
        .collect::<Result<_>>()?;

    out.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>(),
            "Count" => kids.len() as i64,
        }),
    );
    let mut catalog = dictionary! { "Type" => "Catalog", "Pages" => pages_id };
    if let Some(mut af) = acroform {
        af.set("Fields", fields);
        catalog.set("AcroForm", af);
    }
    let numbers: Vec<u32> = (1..=kids.len() as u32).collect();
    if let Some(outlines) = build_outline(&mut out, &entries, &numbers, &kids) {
        catalog.set("Outlines", outlines);
        catalog.set("PageMode", "UseOutlines");
    }
    let catalog_id = out.add_object(catalog);
    out.trailer.set("Root", catalog_id);
    // Objects only the dropped page dictionaries used (annotations in Uniform mode).
    out.prune_objects();
    sink.check()?;
    guard(|| save(out))
}

/// Turn page `page_id` into a Form XObject and return a new page that draws it.
fn place_page(
    out: &mut Document,
    page_id: ObjectId,
    pages_id: ObjectId,
    planned: &PlannedPage,
    p: &Placement,
) -> Result<ObjectId> {
    let info = page_info(out, 0, page_id);
    let crop = info.crop_box;
    let page = out
        .get_dictionary(page_id)
        .map_err(PdfError::corrupt)?
        .clone();

    let mut form = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Form",
        "BBox" => crop.iter().map(|v| Object::Real(*v)).collect::<Vec<_>>(),
        "Resources" => page.get(b"Resources").cloned().unwrap_or_else(|_| Dictionary::new().into()),
    };
    if let Ok(group) = page.get(b"Group") {
        form.set("Group", group.clone());
    }
    let single = match page.get(b"Contents") {
        Ok(Object::Reference(id)) => out.get_object(*id).ok().and_then(|o| o.as_stream().ok()),
        _ => None,
    };
    let stream = match single {
        // One stream: reuse its encoded bytes as they are.
        Some(s) => {
            for key in [b"Filter".as_slice(), b"DecodeParms"] {
                if let Ok(v) = s.dict.get(key) {
                    form.set(key, v.clone());
                }
            }
            Stream::new(form, s.content.clone())
        }
        None => {
            let content = out
                .get_page_content_with_limit(page_id, MAX_PAGE_CONTENT)
                .map_err(PdfError::corrupt)?;
            let mut s = Stream::new(form, content);
            let _ = s.compress();
            s
        }
    };
    let form_id = out.add_object(stream);
    out.objects.remove(&page_id);

    // Source crop box → rotated → scaled → placed.
    let (w0, h0) = (crop[2] - crop[0], crop[3] - crop[1]);
    let rot = match p.rotation {
        90 => [0.0, -1.0, 1.0, 0.0, 0.0, w0],
        180 => [-1.0, 0.0, 0.0, -1.0, w0, h0],
        270 => [0.0, 1.0, -1.0, 0.0, h0, 0.0],
        _ => [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
    };
    let rotated_w = if p.rotation % 180 == 90 { h0 } else { w0 };
    let s = p.width / rotated_w;
    let m = mul(
        mul(
            mul([1.0, 0.0, 0.0, 1.0, -crop[0], -crop[1]], rot),
            [s, 0.0, 0.0, s, 0.0, 0.0],
        ),
        [1.0, 0.0, 0.0, 1.0, p.x, p.y],
    );
    let mut ops = String::from("q\n");
    if let Some([x, y, w, h]) = p.clip {
        ops += &format!("{} {} {} {} re W n\n", num(x), num(y), num(w), num(h));
    }
    ops += &format!(
        "{} {} {} {} {} {} cm\n/P0 Do\nQ\n",
        num(m[0]),
        num(m[1]),
        num(m[2]),
        num(m[3]),
        num(m[4]),
        num(m[5])
    );
    let contents = out.add_object(Stream::new(Dictionary::new(), ops.into_bytes()));
    Ok(out.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), Object::Real(planned.width), Object::Real(planned.height)],
        "Resources" => dictionary! { "XObject" => dictionary! { "P0" => form_id } },
        "Contents" => contents,
    }))
}

type Matrix = [f64; 6];

/// `a` then `b` (PDF row-vector convention).
fn mul(a: Matrix, b: Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

/// A number for a content stream: no exponent, at most 4 decimals.
fn num(v: f64) -> String {
    let s = format!("{:.4}", if v.abs() < 1e-9 { 0.0 } else { v });
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_plain() {
        assert_eq!(num(1.0), "1");
        assert_eq!(num(-0.0), "0");
        assert_eq!(num(0.123456), "0.1235");
        assert_eq!(num(-12.5), "-12.5");
        assert_eq!(num(1e-12), "0");
    }

    #[test]
    fn matrix_product_applies_left_first() {
        // Translate then scale: (1,0) → (3,0) → (6,0).
        let m = mul(
            [1.0, 0.0, 0.0, 1.0, 2.0, 0.0],
            [2.0, 0.0, 0.0, 2.0, 0.0, 0.0],
        );
        assert_eq!(m, [2.0, 0.0, 0.0, 2.0, 4.0, 0.0]);
    }
}
