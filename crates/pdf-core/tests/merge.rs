mod common;

use common::*;
use lopdf::{Document, Object, Stream, dictionary};
use pdf_core::{
    MergeFileSpec, MergePlan, MergeRequest, NoProgress, Orientation, PageSizeMode, PdfError,
    Scaling, TargetSize, inspect, merge, preview_merge,
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

fn spec(name: &str) -> MergeFileSpec {
    MergeFileSpec {
        name: name.into(),
        ranges: String::new(),
        rotate: 0,
    }
}

fn request(names: &[&str], size: PageSizeMode) -> MergeRequest {
    MergeRequest {
        files: names.iter().map(|n| spec(n)).collect(),
        size,
        blank_after_odd: false,
        file_bookmarks: false,
        keep_bookmarks: false,
    }
}

fn uniform(target: TargetSize, scaling: Scaling, auto_rotate: bool) -> PageSizeMode {
    PageSizeMode::Uniform {
        target,
        scaling,
        auto_rotate,
        orientation: Orientation::Portrait,
        margin_mm: 0.0,
    }
}

fn plan_for(inputs: &[Vec<u8>], req: &MergeRequest) -> pdf_core::Result<MergePlan> {
    let infos: Vec<_> = inputs
        .iter()
        .map(|b| inspect(b, None).unwrap().pages)
        .collect();
    preview_merge(&infos, req)
}

fn run(inputs: &[Vec<u8>], req: &MergeRequest) -> Vec<u8> {
    let plan = plan_for(inputs, req).unwrap();
    run_plan(inputs, &plan)
}

fn run_plan(inputs: &[Vec<u8>], plan: &MergePlan) -> Vec<u8> {
    let passwords = vec![None; inputs.len()];
    merge(
        plan,
        &passwords,
        &mut |i| Ok(inputs[i].clone()),
        &NoProgress,
    )
    .unwrap()
}

fn sizes(bytes: &[u8]) -> Vec<(i64, i64, u16)> {
    inspect(bytes, None)
        .unwrap()
        .pages
        .iter()
        .map(|p| (p.width.round() as i64, p.height.round() as i64, p.rotate))
        .collect()
}

const A4_PT: (i64, i64) = (595, 842);

// ---------------------------------------------------------------------------
// Keep original size
// ---------------------------------------------------------------------------

#[test]
fn keep_mode_concatenates_pages_as_they_are() {
    let a = mixed();
    let b = one_page();
    let c = many_pages(300);
    let out = run(
        &[a.clone(), b.clone(), c.clone()],
        &request(&["a", "b", "c"], PageSizeMode::Keep),
    );
    let expected: Vec<_> = [sizes(&a), sizes(&b), sizes(&c)].concat();
    assert_eq!(sizes(&out), expected);
    assert_eq!(expected.len(), 8 + 1 + 300);
    // The output is a normal PDF lopdf can reopen.
    let doc = Document::load_mem(&out).unwrap();
    assert_eq!(doc.get_pages().len(), 309);
}

#[test]
fn keep_mode_takes_page_ranges_and_file_rotation() {
    let a = many_pages(10);
    let mut req = request(&["a", "a again"], PageSizeMode::Keep);
    req.files[0].ranges = "8-end, 1".into();
    req.files[1].ranges = "2".into();
    req.files[1].rotate = 90;
    let plan = plan_for(&[a.clone(), a.clone()], &req).unwrap();
    let pages: Vec<_> = plan.pages.iter().map(|p| (p.file, p.page)).collect();
    assert_eq!(
        pages,
        vec![
            (Some(0), 8),
            (Some(0), 9),
            (Some(0), 10),
            (Some(0), 1),
            (Some(1), 2)
        ]
    );
    let out = run_plan(&[a.clone(), a], &plan);
    let s = sizes(&out);
    assert_eq!(s.len(), 5);
    assert_eq!(s[4], (A4_PT.1, A4_PT.0, 90));
}

#[test]
fn keep_mode_preserves_annotations_forms_and_merges_fields() {
    let f = with_form_and_annotations();
    let out = run(&[f.clone(), f], &request(&["x", "y"], PageSizeMode::Keep));
    let info = inspect(&out, None).unwrap();
    assert_eq!(info.page_count, 6);
    assert!(info.has_annotations);
    assert!(info.has_forms);
    let doc = Document::load_mem(&out).unwrap();
    let af = doc.catalog().unwrap().get(b"AcroForm").unwrap();
    let af = match af {
        Object::Reference(id) => doc.get_dictionary(*id).unwrap(),
        Object::Dictionary(d) => d,
        _ => panic!("AcroForm"),
    };
    let fields = af.get(b"Fields").unwrap().as_array().unwrap();
    assert_eq!(fields.len(), 2, "fields from both files");
}

#[test]
fn bookmarks_per_file_and_from_sources() {
    let a = with_outline();
    let b = one_page();
    let mut req = request(&["Report.pdf", "Cover.pdf"], PageSizeMode::Keep);
    req.file_bookmarks = true;
    req.keep_bookmarks = true;
    req.files[0].ranges = "4-10".into();
    let out = run(&[a, b], &req);
    let outline: Vec<_> = inspect(&out, None)
        .unwrap()
        .outline
        .into_iter()
        .map(|e| (e.level, e.title, e.page))
        .collect();
    assert_eq!(
        outline,
        vec![
            (1, "Report.pdf".into(), 1),
            // Chapter 1 (page 1) is not merged; its section 1.2 (page 4) moves up.
            (2, "Section 1.2".into(), 1),
            (2, "Chapter 2".into(), 3),
            (2, "Chapter 3".into(), 6),
            (1, "Cover.pdf".into(), 8),
        ]
    );
}

#[test]
fn blank_page_after_odd_files_except_the_last() {
    let mut req = request(&["a", "b", "c"], PageSizeMode::Keep);
    req.blank_after_odd = true;
    let inputs = [one_page(), many_pages(2), one_page()];
    let plan = plan_for(&inputs, &req).unwrap();
    let files: Vec<_> = plan.pages.iter().map(|p| p.file).collect();
    assert_eq!(files, vec![Some(0), None, Some(1), Some(1), Some(2)]);
    let out = run_plan(&inputs, &plan);
    assert_eq!(inspect(&out, None).unwrap().page_count, 5);
}

#[test]
fn encrypted_input_needs_its_password() {
    let enc = encrypted("secret");
    let req = request(&["plain", "locked"], PageSizeMode::Keep);
    let inputs = [one_page(), enc];
    let plan = preview_merge(
        &[
            inspect(&inputs[0], None).unwrap().pages,
            inspect(&inputs[1], Some("secret")).unwrap().pages,
        ],
        &req,
    )
    .unwrap();
    let err = merge(
        &plan,
        &[None, None],
        &mut |i| Ok(inputs[i].clone()),
        &NoProgress,
    )
    .unwrap_err();
    assert!(
        matches!(&err, PdfError::InFile { file: 1, name, error } if name == "locked" && **error == PdfError::PasswordRequired),
        "{err:?}"
    );
    assert!(err.to_string().starts_with("locked: "));
    let out = merge(
        &plan,
        &[None, Some("secret".into())],
        &mut |i| Ok(inputs[i].clone()),
        &NoProgress,
    )
    .unwrap();
    let enc_pages = inspect(&inputs[1], Some("secret")).unwrap().page_count;
    assert_eq!(inspect(&out, None).unwrap().page_count, 1 + enc_pages);
}

#[test]
fn damaged_input_is_reported_with_its_file() {
    let req = request(&["good", "bad"], PageSizeMode::Keep);
    let plan = preview_merge(
        &[
            inspect(&one_page(), None).unwrap().pages,
            inspect(&one_page(), None).unwrap().pages,
        ],
        &req,
    )
    .unwrap();
    let inputs = [one_page(), truncated()];
    let err = merge(
        &plan,
        &[None, None],
        &mut |i| Ok(inputs[i].clone()),
        &NoProgress,
    )
    .unwrap_err();
    assert!(matches!(err, PdfError::InFile { file: 1, .. }), "{err:?}");
}

#[test]
fn plan_errors_name_the_file() {
    let mut req = request(&["a", "b"], PageSizeMode::Keep);
    req.files[1].ranges = "5".into();
    let err = plan_for(&[one_page(), many_pages(3)], &req).unwrap_err();
    assert!(matches!(&err, PdfError::InFile { file: 1, .. }), "{err:?}");
    assert!(err.to_string().starts_with("b: "), "{err}");

    assert!(preview_merge(&[], &request(&[], PageSizeMode::Keep)).is_err());

    let mut bad_margin = request(&["a"], uniform(TargetSize::A5, Scaling::Fit, true));
    if let PageSizeMode::Uniform { margin_mm, .. } = &mut bad_margin.size {
        *margin_mm = 80.0;
    }
    assert!(matches!(
        plan_for(&[one_page()], &bad_margin),
        Err(PdfError::InvalidPlan { .. })
    ));
}

#[test]
fn cancel_stops_merge() {
    let token = pdf_core::CancelToken::new();
    token.cancel();
    let sink = pdf_core::FnSink::new(|_| {}, Some(token));
    let inputs = [one_page()];
    let plan = plan_for(&inputs, &request(&["a"], PageSizeMode::Keep)).unwrap();
    assert_eq!(
        merge(&plan, &[None], &mut |i| Ok(inputs[i].clone()), &sink).unwrap_err(),
        PdfError::Cancelled
    );
}

// ---------------------------------------------------------------------------
// Uniform size: plan geometry
// ---------------------------------------------------------------------------

#[test]
fn uniform_targets_and_orientation() {
    let inputs = [mixed()];
    let size = |target, orientation| {
        let mut req = request(&["m"], uniform(target, Scaling::Fit, true));
        if let PageSizeMode::Uniform { orientation: o, .. } = &mut req.size {
            *o = orientation;
        }
        let p = plan_for(&inputs, &req).unwrap();
        let first = &p.pages[0];
        assert!(
            p.pages
                .iter()
                .all(|q| q.width == first.width && q.height == first.height)
        );
        (first.width.round() as i64, first.height.round() as i64)
    };
    assert_eq!(size(TargetSize::A4, Orientation::Portrait), A4_PT);
    assert_eq!(
        size(TargetSize::A4, Orientation::Landscape),
        (A4_PT.1, A4_PT.0)
    );
    assert_eq!(size(TargetSize::Letter, Orientation::Portrait), (612, 792));
    assert_eq!(size(TargetSize::A3, Orientation::Portrait), (842, 1191));
    // mixed(): 4 of 8 pages are landscape as displayed → tie → portrait.
    assert_eq!(size(TargetSize::A5, Orientation::Majority), (420, 595));
    // First page is A4 portrait; largest is A3 (842x1191).
    assert_eq!(size(TargetSize::FirstPage, Orientation::Landscape), A4_PT);
    assert_eq!(
        size(TargetSize::Largest, Orientation::Landscape),
        (842, 1191)
    );
    assert_eq!(
        size(
            TargetSize::Custom {
                width_mm: 100.0,
                height_mm: 50.0
            },
            Orientation::Portrait
        ),
        (142, 283)
    );
}

#[test]
fn fit_keeps_whole_content_and_fill_covers_the_page() {
    // A landscape page (842x595) onto A4 portrait, without auto-rotate.
    let src = Fixture::pages([PageSpec::new(A4).landscape()]).build();
    let fit = plan_for(
        std::slice::from_ref(&src),
        &request(&["l"], uniform(TargetSize::A4, Scaling::Fit, false)),
    )
    .unwrap();
    let p = fit.pages[0].placement.unwrap();
    assert!((p.width - 595.0).abs() < 0.5 && (p.height - 595.0 * 595.0 / 842.0).abs() < 0.5);
    assert!(
        (p.y - (fit.pages[0].height - p.height) / 2.0).abs() < 0.01,
        "centred"
    );
    assert!(p.clip.is_none());

    let fill = plan_for(
        &[src],
        &request(&["l"], uniform(TargetSize::A4, Scaling::Fill, false)),
    )
    .unwrap();
    let p = fill.pages[0].placement.unwrap();
    assert!((p.height - 842.0).abs() < 0.5 && p.width > 595.0);
    assert!(p.clip.is_some());
}

#[test]
fn auto_rotate_turns_content_with_other_orientation() {
    let src = mixed();
    let plan = plan_for(
        std::slice::from_ref(&src),
        &request(&["m"], uniform(TargetSize::A4, Scaling::Fit, true)),
    )
    .unwrap();
    let info = inspect(&src, None).unwrap();
    for (p, i) in plan.pages.iter().zip(&info.pages) {
        assert_eq!(p.auto_rotated, i.width > i.height, "page {}", i.number);
        let pl = p.placement.unwrap();
        // The placed content is portrait like the page, and fills its width or height.
        assert!(pl.height >= pl.width - 0.01, "page {}", i.number);
        assert!((pl.width - 595.0).abs() < 0.5 || (pl.height - 842.0).abs() < 0.5);
    }
}

#[test]
fn uniform_output_has_target_size_and_no_rotate() {
    let src = mixed();
    let mut req = request(&["m", "f"], uniform(TargetSize::A4, Scaling::Fit, true));
    req.files[1].rotate = 270;
    let out = run(&[src, with_form_and_annotations()], &req);
    let info = inspect(&out, None).unwrap();
    assert_eq!(info.page_count, 11);
    for p in &info.pages {
        assert_eq!(
            (p.width.round() as i64, p.height.round() as i64, p.rotate),
            (595, 842, 0)
        );
    }
    // Annotations and form fields cannot follow the transform: they are dropped.
    assert!(!info.has_annotations);
    assert!(!info.has_forms);
    let plan = plan_for(&[mixed(), with_form_and_annotations()], &req).unwrap();
    assert!(
        plan.warnings
            .contains(&pdf_core::MergeWarning::AnnotationsDropped)
    );
}

// ---------------------------------------------------------------------------
// Visual: render the output and look at where the ink is
// ---------------------------------------------------------------------------

struct Raster {
    width: usize,
    height: usize,
    dark: Vec<bool>,
}

impl Raster {
    fn ink_box(&self) -> Option<[usize; 4]> {
        let mut b: Option<[usize; 4]> = None;
        for y in 0..self.height {
            for x in 0..self.width {
                if self.dark[y * self.width + x] {
                    let r = b.get_or_insert([x, y, x, y]);
                    r[0] = r[0].min(x);
                    r[1] = r[1].min(y);
                    r[2] = r[2].max(x);
                    r[3] = r[3].max(y);
                }
            }
        }
        b
    }

    /// Dark pixels in each quadrant of `area` (x0, y0, x1, y1): [TL, TR, BL, BR].
    fn quadrants(&self, [x0, y0, x1, y1]: [usize; 4]) -> [usize; 4] {
        let (mx, my) = ((x0 + x1) / 2, (y0 + y1) / 2);
        let mut q = [0; 4];
        for y in y0..=y1 {
            for x in x0..=x1 {
                if self.dark[y * self.width + x] {
                    q[usize::from(y > my) * 2 + usize::from(x > mx)] += 1;
                }
            }
        }
        q
    }
}

fn render(pdf: &[u8]) -> Vec<Raster> {
    use hayro::hayro_interpret::InterpreterSettings;
    use hayro::hayro_syntax::Pdf;
    use hayro::vello_cpu::color::palette::css::WHITE;
    use hayro::{PixmapSettings, RenderCache, RenderSettings};

    let pdf = Pdf::new(pdf.to_vec()).expect("hayro opens the output");
    let cache = RenderCache::new();
    let settings = InterpreterSettings::default();
    pdf.pages()
        .iter()
        .map(|page| {
            let pix = hayro::render(
                page,
                &cache,
                &settings,
                &RenderSettings::default(),
                &PixmapSettings {
                    x_scale: 1.0,
                    y_scale: 1.0,
                    bg_color: WHITE,
                },
            );
            let (width, height) = (pix.width() as usize, pix.height() as usize);
            let dark = pix
                .data_as_u8_slice()
                .chunks_exact(4)
                .map(|px| (px[0] as u32 + px[1] as u32 + px[2] as u32) < 3 * 128)
                .collect();
            Raster {
                width,
                height,
                dark,
            }
        })
        .collect()
}

/// One page per spec: a frame around the crop box and a solid square in the
/// corner that is top-left *as displayed* (after `/Rotate`).
/// (size, /Rotate, CropBox)
type MarkedPage = ((f64, f64), i64, Option<[f64; 4]>);

fn marked(pages: &[MarkedPage]) -> Vec<u8> {
    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::new();
    for &((w, h), rotate, crop) in pages {
        let [x0, y0, x1, y1] = crop.unwrap_or([0.0, 0.0, w, h]);
        let s = (x1 - x0).min(y1 - y0) / 5.0;
        // Displayed top-left corner, in user space.
        let (mx, my) = match rotate {
            90 => (x0, y0),
            180 => (x1 - s, y0),
            270 => (x1 - s, y1 - s),
            _ => (x0, y1 - s),
        };
        let content = format!(
            "0 g 6 w {} {} {} {} re S {mx} {my} {s} {s} re f\n",
            x0 + 3.0,
            y0 + 3.0,
            x1 - x0 - 6.0,
            y1 - y0 - 6.0
        );
        let c = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
        let mut page = dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), w.into(), h.into()],
            "Contents" => c,
            "Resources" => dictionary! {},
            "Rotate" => rotate,
        };
        if let Some(c) = crop {
            page.set(
                "CropBox",
                c.iter().map(|v| Object::Real(*v)).collect::<Vec<_>>(),
            );
        }
        kids.push(Object::Reference(doc.add_object(page)));
    }
    let n = kids.len() as i64;
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => n }),
    );
    let cat = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", cat);
    let mut buf = Vec::new();
    doc.save_to(&mut buf).unwrap();
    buf
}

/// Expected ink box of a placement, in pixels (y down), at scale 1.
fn expected_box(page_h: f64, p: &pdf_core::Placement) -> [f64; 4] {
    [p.x, page_h - (p.y + p.height), p.x + p.width, page_h - p.y]
}

fn assert_close(actual: [usize; 4], expected: [f64; 4], tol: f64, what: &str) {
    for k in 0..4 {
        assert!(
            (actual[k] as f64 - expected[k]).abs() <= tol,
            "{what}: ink box {actual:?}, expected {expected:?}"
        );
    }
}

fn biggest_quadrant(q: [usize; 4]) -> usize {
    (0..4).max_by_key(|&i| q[i]).unwrap()
}
const TL: usize = 0;
const BL: usize = 2;

#[test]
fn visual_fixture_and_renderer_agree_on_rotation() {
    // Sanity check of the test tools: the marker is top-left on every source page.
    let src = marked(&[
        ((400.0, 300.0), 0, None),
        ((400.0, 300.0), 90, None),
        ((400.0, 300.0), 180, None),
        ((400.0, 300.0), 270, None),
        ((600.0, 600.0), 0, Some([100.0, 50.0, 500.0, 350.0])),
    ]);
    for (i, r) in render(&src).iter().enumerate() {
        let b = r.ink_box().unwrap();
        assert_eq!(
            biggest_quadrant(r.quadrants(b)),
            TL,
            "source page {}",
            i + 1
        );
    }
}

#[test]
fn visual_uniform_fit_places_and_rotates_content() {
    // Landscape, rotated landscape (displays portrait), cropped, portrait.
    let src = marked(&[
        ((842.0, 595.0), 0, None),
        ((842.0, 595.0), 90, None),
        ((600.0, 600.0), 0, Some([100.0, 50.0, 500.0, 350.0])),
        ((300.0, 500.0), 180, None),
    ]);
    let mut req = request(&["v"], uniform(TargetSize::A4, Scaling::Fit, true));
    if let PageSizeMode::Uniform { margin_mm, .. } = &mut req.size {
        *margin_mm = 10.0;
    }
    let plan = plan_for(std::slice::from_ref(&src), &req).unwrap();
    let out = run_plan(&[src], &plan);
    let pages = render(&out);
    assert_eq!(pages.len(), 4);

    for (i, (r, p)) in pages.iter().zip(&plan.pages).enumerate() {
        let what = format!("output page {}", i + 1);
        // Page raster has the target size and orientation (renderer truncates).
        assert_eq!(
            (r.width, r.height),
            (p.width as usize, p.height as usize),
            "{what}"
        );
        assert!(r.height > r.width, "{what}");
        let pl = p.placement.unwrap();
        let ink = r.ink_box().expect("page has ink");
        assert_close(ink, expected_box(p.height, &pl), 2.0, &what);
        // The source's top-left marker: top-left if the content was not turned,
        // bottom-left after the counter-clockwise quarter turn.
        let expected = if p.auto_rotated { BL } else { TL };
        assert_eq!(biggest_quadrant(r.quadrants(ink)), expected, "{what}");
    }
    // Pages 1 and 3 are landscape as displayed and were turned; 2 and 4 are portrait.
    let turned: Vec<_> = plan.pages.iter().map(|p| p.auto_rotated).collect();
    assert_eq!(turned, vec![true, false, true, false]);
}

#[test]
fn visual_fill_clips_to_the_margin_box() {
    let src = marked(&[((842.0, 595.0), 0, None)]);
    let mut req = request(&["v"], uniform(TargetSize::A4, Scaling::Fill, false));
    if let PageSizeMode::Uniform { margin_mm, .. } = &mut req.size {
        *margin_mm = 20.0;
    }
    let plan = plan_for(std::slice::from_ref(&src), &req).unwrap();
    let out = run_plan(&[src], &plan);
    let r = &render(&out)[0];
    let (w, h) = (plan.pages[0].width, plan.pages[0].height);
    let m = 20.0 * pdf_core::merge::PT_PER_MM;
    let ink = r.ink_box().unwrap();
    // Content covers the whole margin box and nothing outside it.
    assert_close(ink, [m, m, w - m, h - m], 2.0, "fill");
}

#[test]
fn visual_keep_mode_keeps_rotation_and_file_rotation() {
    let src = marked(&[((400.0, 300.0), 0, None), ((400.0, 300.0), 90, None)]);
    let mut req = request(&["a", "b"], PageSizeMode::Keep);
    req.files[1].rotate = 90;
    let out = run(&[src.clone(), src], &req);
    let rasters = render(&out);
    let dims: Vec<_> = rasters.iter().map(|r| (r.width, r.height)).collect();
    assert_eq!(dims, vec![(400, 300), (300, 400), (300, 400), (400, 300)]);
    // Unrotated file: marker top-left. File turned 90° clockwise: marker top-right.
    for (i, r) in rasters.iter().enumerate() {
        let q = biggest_quadrant(r.quadrants(r.ink_box().unwrap()));
        assert_eq!(q, if i < 2 { TL } else { 1 }, "page {}", i + 1);
    }
}

#[test]
fn inherited_attributes_survive_both_modes() {
    let src = inherited_attributes();
    let before = sizes(&src);
    let keep = run(
        std::slice::from_ref(&src),
        &request(&["i"], PageSizeMode::Keep),
    );
    assert_eq!(sizes(&keep), before);

    let req = request(&["i"], uniform(TargetSize::Letter, Scaling::Fit, true));
    let plan = plan_for(std::slice::from_ref(&src), &req).unwrap();
    let out = run_plan(&[src], &plan);
    for (r, p) in render(&out).iter().zip(&plan.pages) {
        // This fixture draws for A4 inside an inherited Letter box: check that what is
        // drawn stays inside the placement (crop box clipped, transform right).
        let ink = r.ink_box().expect("content drawn");
        let e = expected_box(p.height, &p.placement.unwrap());
        assert!(
            (ink[0] as f64) >= e[0] - 2.0
                && (ink[1] as f64) >= e[1] - 2.0
                && (ink[2] as f64) <= e[2] + 2.0
                && (ink[3] as f64) <= e[3] + 2.0,
            "ink {ink:?} outside {e:?}"
        );
        assert!(
            (ink[2] - ink[0]) as f64 > (e[2] - e[0]) * 0.8,
            "content scaled to fit"
        );
    }
}
