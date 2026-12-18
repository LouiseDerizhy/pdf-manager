mod common;

use std::io::Cursor;

use common::{Fixture, LETTER};
use image::codecs::jpeg::JpegEncoder;
use image::{ExtendedColorType, GenericImageView};
use lopdf::{Document, Object, ObjectId, Stream, dictionary};
use pdf_core::{
    CancelToken, CompressOptions, FnSink, NoProgress, PdfError, Preset, StripOptions, analyze,
    compress,
};

// ---- fixtures -------------------------------------------------------------------------

/// Photo-like RGB pixels: smooth gradients plus deterministic noise (so Flate cannot
/// shrink them much, like a real photo).
fn photo(w: u32, h: u32) -> Vec<u8> {
    let mut seed: u32 = 0x1234_5678;
    let mut out = Vec::with_capacity((w * h * 3) as usize);
    for y in 0..h {
        for x in 0..w {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let n = (seed % 24) as i32 - 12;
            let r = (x * 255 / w.max(1)) as i32 + n;
            let g = (y * 255 / h.max(1)) as i32 + n;
            let b = 128 + ((x + y) % 64) as i32 + n;
            for c in [r, g, b] {
                out.push(c.clamp(0, 255) as u8);
            }
        }
    }
    out
}

fn gray(rgb: &[u8]) -> Vec<u8> {
    rgb.chunks(3)
        .map(|p| ((p[0] as u32 * 3 + p[1] as u32 * 6 + p[2] as u32) / 10) as u8)
        .collect()
}

fn jpeg(rgb: &[u8], w: u32, h: u32, quality: u8) -> Vec<u8> {
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality)
        .encode(rgb, w, h, ExtendedColorType::Rgb8)
        .unwrap();
    out
}

fn flate(data: &[u8]) -> Stream {
    let mut s = Stream::new(dictionary! {}, data.to_vec());
    s.compress().unwrap();
    s
}

/// An image XObject. `colour` is the /ColorSpace value; data is stored Flate-compressed
/// unless `dct` is set (then it is used as is).
fn image_stream(w: u32, h: u32, colour: Object, data: Vec<u8>, dct: bool) -> Stream {
    let mut s = if dct {
        let mut s = Stream::new(dictionary! { "Filter" => "DCTDecode" }, data);
        s.allows_compression = false;
        s
    } else {
        flate(&data)
    };
    s.dict.set("Type", "XObject");
    s.dict.set("Subtype", "Image");
    s.dict.set("Width", w as i64);
    s.dict.set("Height", h as i64);
    s.dict.set("ColorSpace", colour);
    s.dict.set("BitsPerComponent", 8);
    s
}

/// Draw XObject `id` on page `page` (0-based) at (x, y, width, height) in points.
fn place(doc: &mut Document, page: usize, id: ObjectId, name: &str, at: [f64; 4]) {
    let page_id = *doc.get_pages().get(&(page as u32 + 1)).unwrap();
    let ops = format!(
        "q {} 0 0 {} {} {} cm /{name} Do Q\n",
        at[2], at[3], at[0], at[1]
    );
    let content = doc.add_object(Stream::new(dictionary! {}, ops.into_bytes()));
    let page_dict = doc.get_dictionary_mut(page_id).unwrap();
    let mut list = match page_dict.get(b"Contents").unwrap().clone() {
        Object::Array(a) => a,
        one => vec![one],
    };
    list.push(content.into());
    page_dict.set("Contents", list);
    let res = page_dict
        .get_mut(b"Resources")
        .unwrap()
        .as_dict_mut()
        .unwrap();
    if res.get(b"XObject").is_err() {
        res.set("XObject", dictionary! {});
    }
    res.get_mut(b"XObject")
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set(name, id);
}

fn save(doc: &mut Document) -> Vec<u8> {
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

fn reload(bytes: &[u8]) -> Document {
    Document::load_mem(bytes).unwrap()
}

/// All image XObjects of a document (soft masks included), by id.
fn images(doc: &Document) -> Vec<(ObjectId, &Stream)> {
    doc.objects
        .iter()
        .filter_map(|(id, o)| match o {
            Object::Stream(s)
                if s.dict.get(b"Subtype").and_then(|n| n.as_name()).ok() == Some(b"Image") =>
            {
                Some((*id, s))
            }
            _ => None,
        })
        .collect()
}

fn int(s: &Stream, key: &[u8]) -> i64 {
    s.dict.get(key).unwrap().as_i64().unwrap()
}

fn filter(s: &Stream) -> Option<&[u8]> {
    s.dict.get(b"Filter").ok().and_then(|f| f.as_name().ok())
}

fn opts(p: Preset) -> CompressOptions {
    CompressOptions {
        images: p.images(),
        strip: StripOptions::default(),
    }
}

fn run(bytes: &[u8], o: &CompressOptions) -> (Option<Vec<u8>>, pdf_core::CompressReport) {
    compress(bytes, None, o, &NoProgress).unwrap()
}

/// A letter page with one 1500×1500 RGB photo shown 4 inches wide (375 DPI).
fn hi_res_photo(dct: bool) -> Vec<u8> {
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let px = photo(1500, 1500);
    let data = if dct { jpeg(&px, 1500, 1500, 95) } else { px };
    let id = doc.add_object(image_stream(1500, 1500, "DeviceRGB".into(), data, dct));
    place(&mut doc, 0, id, "Im0", [72.0, 72.0, 288.0, 288.0]);
    save(&mut doc)
}

// ---- lossless -------------------------------------------------------------------------

#[test]
fn lossless_merges_duplicates_drops_unused_and_shrinks() {
    let mut doc = Fixture::uniform(30, LETTER).build_doc();
    // The same uncompressed stream stored on every page, plus junk nobody references.
    let filler = "0 0 m 100 100 l S\n".repeat(400).into_bytes();
    for page in 0..30 {
        let id = doc.add_object(Stream::new(dictionary! {}, filler.clone()));
        let page_id = *doc.get_pages().get(&(page + 1)).unwrap();
        let d = doc.get_dictionary_mut(page_id).unwrap();
        let old = d.get(b"Contents").unwrap().clone();
        d.set("Contents", vec![old, id.into()]);
    }
    for i in 0..10u8 {
        doc.add_object(Stream::new(dictionary! {}, vec![b'a' + i; 5000]));
    }
    let input = save(&mut doc);

    let (out, report) = run(&input, &opts(Preset::Lossless));
    let out = out.expect("smaller");
    assert!(
        out.len() < input.len() / 4,
        "{} → {}",
        input.len(),
        out.len()
    );
    assert_eq!(report.duplicates_merged, 29);
    assert!(report.unused_removed >= 10, "{report:?}");
    assert_eq!(report.after, out.len() as u64);
    assert!(!report.kept_original);

    let back = reload(&out);
    assert_eq!(back.get_pages().len(), 30);
    // Every page still draws the shared stream and its own number.
    let p30 = *back.get_pages().get(&30).unwrap();
    let content = back.get_page_content(p30);
    assert!(common::find(&content, b"(Page 30)").is_some());
    assert!(common::find(&content, b"100 100 l").is_some());
    // Written with a cross-reference stream (PDF 1.5+).
    assert!(common::find(&out, b"/XRef").is_some());
}

#[test]
fn never_grows_already_optimal_file() {
    let input = hi_res_photo(true);
    let (first, _) = run(&input, &opts(Preset::Lossless));
    let first = first.unwrap_or(input);
    let (again, report) = run(&first, &opts(Preset::Lossless));
    assert!(again.is_none(), "second pass should keep the original");
    assert!(report.kept_original);
    assert_eq!(report.after, report.before);
}

#[test]
fn lossless_leaves_images_alone() {
    let input = hi_res_photo(true);
    let before = images(&reload(&input))[0].1.content.clone();
    let (out, report) = run(&input, &opts(Preset::Lossless));
    assert_eq!(report.images_found, 1);
    assert_eq!(report.images_recompressed, 0);
    if let Some(out) = out {
        assert_eq!(images(&reload(&out))[0].1.content, before);
    }
}

// ---- images ---------------------------------------------------------------------------

#[test]
fn balanced_downsamples_raw_photo_to_150_dpi() {
    let input = hi_res_photo(false);
    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert_eq!((a.image_count, a.eligible, a.to_downsample), (1, 1, 1));
    assert_eq!(a.eligible_dpi.len(), 1);
    assert!((a.eligible_dpi[0] - 375.0).abs() < 0.01);
    assert!((a.max_dpi.unwrap() - 375.0).abs() < 0.01, "{:?}", a.max_dpi);
    assert!(a.image_bytes as f64 > 0.8 * input.len() as f64);

    let (out, report) = run(&input, &opts(Preset::Balanced));
    let out = out.unwrap();
    assert_eq!(report.images_downsampled, 1);
    assert_eq!(report.images_recompressed, 1);
    assert!(
        out.len() * 10 < input.len(),
        "{} → {}",
        input.len(),
        out.len()
    );

    let doc = reload(&out);
    let imgs = images(&doc);
    assert_eq!(imgs.len(), 1);
    let s = imgs[0].1;
    // 4 inches at 150 DPI.
    assert_eq!((int(s, b"Width"), int(s, b"Height")), (600, 600));
    assert_eq!(filter(s), Some(&b"DCTDecode"[..]));
    let decoded = image::load(Cursor::new(&s.content), image::ImageFormat::Jpeg).unwrap();
    assert_eq!(decoded.dimensions(), (600, 600));
    // Still the same picture: left edge dark red, right edge bright red.
    let px = decoded.to_rgb8();
    assert!(px.get_pixel(5, 300)[0] < 60 && px.get_pixel(594, 300)[0] > 190);
}

#[test]
fn strong_goes_to_100_dpi_and_smaller_than_balanced() {
    let input = hi_res_photo(true);
    let (b, _) = run(&input, &opts(Preset::Balanced));
    let (s, report) = run(&input, &opts(Preset::Strong));
    let (b, s) = (b.unwrap(), s.unwrap());
    assert_eq!(report.images_downsampled, 1);
    assert!(s.len() < b.len());
    let doc = reload(&s);
    assert_eq!(int(images(&doc)[0].1, b"Width"), 400);
}

#[test]
fn image_below_threshold_is_not_downsampled() {
    // 300 px over 3 inches = 100 DPI.
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let px = photo(300, 300);
    let id = doc.add_object(image_stream(
        300,
        300,
        "DeviceRGB".into(),
        jpeg(&px, 300, 300, 98),
        true,
    ));
    place(&mut doc, 0, id, "Im0", [72.0, 72.0, 216.0, 216.0]);
    let input = save(&mut doc);

    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert_eq!(a.to_downsample, 0);
    let (out, report) = run(&input, &opts(Preset::Balanced));
    assert_eq!(report.images_downsampled, 0);
    // Re-encoding a quality-98 JPEG at 75 is worth it; the size stays 300×300.
    assert_eq!(report.images_recompressed, 1);
    let doc = reload(&out.unwrap());
    assert_eq!(int(images(&doc)[0].1, b"Width"), 300);
}

#[test]
fn largest_placement_decides_resolution() {
    // The same 1200 px image shown 2 in wide on page 1 (600 DPI) and 8 in wide on
    // page 2 (150 DPI): downsampling to 150 DPI would blur page 2, so nothing shrinks.
    let mut doc = Fixture::uniform(2, LETTER).build_doc();
    let id = doc.add_object(image_stream(
        1200,
        1200,
        "DeviceRGB".into(),
        photo(1200, 1200),
        false,
    ));
    place(&mut doc, 0, id, "Im0", [72.0, 72.0, 144.0, 144.0]);
    place(&mut doc, 1, id, "Im0", [0.0, 0.0, 576.0, 576.0]);
    let input = save(&mut doc);
    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert!((a.max_dpi.unwrap() - 150.0).abs() < 0.01);
    assert_eq!(a.to_downsample, 0);
}

#[test]
fn resolution_is_found_through_form_xobjects_and_rotation() {
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let img = doc.add_object(image_stream(
        1500,
        1500,
        "DeviceRGB".into(),
        photo(1500, 1500),
        false,
    ));
    // Form draws the image in its unit square, scaled by the form's /Matrix (2 in),
    // and the page rotates the form by 90°.
    let form = doc.add_object(Stream::new(
        dictionary! {
            "Type" => "XObject", "Subtype" => "Form",
            "BBox" => vec![0.into(), 0.into(), 1.into(), 1.into()],
            "Matrix" => vec![144.into(), 0.into(), 0.into(), 144.into(), 0.into(), 0.into()],
            "Resources" => dictionary! { "XObject" => dictionary! { "Pic" => img } },
        },
        b"q 1 0 0 1 0 0 cm /Pic Do Q".to_vec(),
    ));
    let page_id = *doc.get_pages().get(&1).unwrap();
    let ops = b"q 0 1 -1 0 300 100 cm /Fm Do Q".to_vec();
    let content = doc.add_object(Stream::new(dictionary! {}, ops));
    let d = doc.get_dictionary_mut(page_id).unwrap();
    d.set("Contents", vec![content.into()]);
    d.get_mut(b"Resources")
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set("XObject", dictionary! { "Fm" => form });
    let input = save(&mut doc);

    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert!((a.max_dpi.unwrap() - 750.0).abs() < 0.01, "{:?}", a.max_dpi);
    let (out, _) = run(&input, &opts(Preset::Balanced));
    let doc = reload(&out.unwrap());
    let w = images(&doc)
        .iter()
        .map(|(_, s)| int(s, b"Width"))
        .next()
        .unwrap();
    assert_eq!(w, 300);
}

#[test]
fn unplaced_images_are_not_downsampled() {
    // Referenced only from an annotation appearance we do not walk: resolution unknown.
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let id = doc.add_object(image_stream(
        1500,
        1500,
        "DeviceRGB".into(),
        photo(1500, 1500),
        false,
    ));
    let page_id = *doc.get_pages().get(&1).unwrap();
    doc.get_dictionary_mut(page_id).unwrap().set("Thumb", id);
    let input = save(&mut doc);
    let a = analyze(&input, None, &opts(Preset::Strong)).unwrap();
    assert_eq!((a.eligible, a.to_downsample, a.max_dpi), (1, 0, None));
    let (out, report) = run(&input, &opts(Preset::Strong));
    assert_eq!(report.images_downsampled, 0);
    let doc = reload(&out.unwrap());
    assert_eq!(int(images(&doc)[0].1, b"Width"), 1500);
}

#[test]
fn grayscale_option_converts_colour_images() {
    let input = hi_res_photo(false);
    let mut o = opts(Preset::Balanced);
    o.images.as_mut().unwrap().grayscale = true;
    let (out, report) = run(&input, &o);
    assert_eq!(report.images_recompressed, 1);
    let doc = reload(&out.unwrap());
    let s = images(&doc)[0].1;
    assert_eq!(
        s.dict.get(b"ColorSpace").unwrap().as_name().unwrap(),
        b"DeviceGray"
    );
    let decoded = image::load(Cursor::new(&s.content), image::ImageFormat::Jpeg).unwrap();
    assert_eq!(decoded.color().channel_count(), 1);
}

#[test]
fn gray_and_icc_images_keep_their_colour_space() {
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let g = gray(&photo(1200, 1200));
    let gid = doc.add_object(image_stream(1200, 1200, "DeviceGray".into(), g, false));
    let icc = doc.add_object(Stream::new(dictionary! { "N" => 3 }, vec![0; 128]));
    let cs = Object::Array(vec!["ICCBased".into(), icc.into()]);
    let cid = doc.add_object(image_stream(1200, 1200, cs, photo(1200, 1200), false));
    place(&mut doc, 0, gid, "G", [0.0, 0.0, 144.0, 144.0]);
    place(&mut doc, 0, cid, "C", [200.0, 0.0, 144.0, 144.0]);
    let input = save(&mut doc);
    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert_eq!((a.eligible, a.to_downsample), (2, 2), "{a:?}");
    let (out, report) = run(&input, &opts(Preset::Balanced));
    assert_eq!(report.images_downsampled, 2, "{report:?}");
    let doc = reload(&out.unwrap());
    for (_, s) in images(&doc) {
        let cs = s.dict.get(b"ColorSpace").unwrap();
        match cs {
            Object::Name(n) => assert_eq!(n, b"DeviceGray"),
            Object::Array(a) => assert_eq!(a[0].as_name().unwrap(), b"ICCBased"),
            other => panic!("{other:?}"),
        }
        assert_eq!(int(s, b"Width"), 300);
    }
}

#[test]
fn soft_masks_are_kept_and_still_linked() {
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let alpha = gray(&photo(800, 800));
    let mask = doc.add_object(image_stream(800, 800, "DeviceGray".into(), alpha, false));
    let mut s = image_stream(1500, 1500, "DeviceRGB".into(), photo(1500, 1500), false);
    s.dict.set("SMask", mask);
    let id = doc.add_object(s);
    place(&mut doc, 0, id, "Im0", [72.0, 72.0, 288.0, 288.0]);
    let input = save(&mut doc);

    let a = analyze(&input, None, &opts(Preset::Balanced)).unwrap();
    assert_eq!(a.image_count, 1, "the mask is not a separate image");
    let (out, report) = run(&input, &opts(Preset::Balanced));
    assert_eq!(report.images_downsampled, 1);
    let doc = reload(&out.unwrap());
    let main = images(&doc)
        .into_iter()
        .find(|(_, s)| s.dict.get(b"SMask").is_ok())
        .expect("image keeps its mask");
    let mask_id = main.1.dict.get(b"SMask").unwrap().as_reference().unwrap();
    let mask = doc.get_object(mask_id).unwrap().as_stream().unwrap();
    assert_eq!(int(mask, b"Width"), 800);
    assert_eq!(int(main.1, b"Width"), 600);
}

#[test]
fn unsafe_images_are_skipped_untouched_and_counted() {
    let mut doc = Fixture::uniform(1, LETTER).build_doc();
    let n = 900u32;
    let cmyk = doc.add_object(image_stream(
        n,
        n,
        "DeviceCMYK".into(),
        vec![7; (n * n * 4) as usize],
        false,
    ));
    let pal = Object::Array(vec![
        "Indexed".into(),
        "DeviceRGB".into(),
        1.into(),
        Object::string_literal(vec![0, 0, 0, 255, 255, 255]),
    ]);
    let indexed = doc.add_object(image_stream(n, n, pal, vec![1; (n * n) as usize], false));
    let mut jb = image_stream(n, n, "DeviceGray".into(), vec![1, 2, 3], true);
    jb.dict.set("Filter", "JBIG2Decode");
    jb.dict.set("BitsPerComponent", 1);
    let jbig2 = doc.add_object(jb);
    let mut st = image_stream(
        n,
        n,
        "DeviceGray".into(),
        vec![0; (n * n / 8) as usize],
        false,
    );
    st.dict.remove(b"ColorSpace");
    st.dict.set("ImageMask", true);
    st.dict.set("BitsPerComponent", 1);
    let stencil = doc.add_object(st);
    let mut inv = image_stream(n, n, "DeviceGray".into(), gray(&photo(n, n)), false);
    inv.dict.set("Decode", vec![1.into(), 0.into()]);
    let inverted = doc.add_object(inv);
    for (i, id) in [cmyk, indexed, jbig2, stencil, inverted]
        .into_iter()
        .enumerate()
    {
        place(
            &mut doc,
            0,
            id,
            &format!("I{i}"),
            [i as f64 * 100.0, 0.0, 72.0, 72.0],
        );
    }
    let input = save(&mut doc);
    // Image data as the reader sees it (Flate may be redone, the samples may not change).
    let decoded = |bytes: &[u8]| {
        let mut v: Vec<Vec<u8>> = images(&reload(bytes))
            .into_iter()
            .map(|(_, s)| {
                s.decompressed_content()
                    .unwrap_or_else(|_| s.content.clone())
            })
            .collect();
        v.sort();
        v
    };
    let before = decoded(&input);
    let a = analyze(&input, None, &opts(Preset::Strong)).unwrap();
    assert_eq!(a.eligible, 0);
    let s = a.skipped;
    assert_eq!(
        (s.cmyk, s.indexed, s.jbig2, s.masked, s.unsupported),
        (1, 1, 1, 1, 1)
    );
    assert_eq!(s.total(), 5);

    let (out, report) = run(&input, &opts(Preset::Strong));
    assert_eq!(report.skipped.total(), 5);
    assert_eq!(report.images_recompressed, 0);
    let out = out.unwrap_or_else(|| input.clone());
    assert_eq!(decoded(&out), before);
}

// ---- extras ---------------------------------------------------------------------------

#[test]
fn strips_metadata_thumbnails_attachments_and_javascript() {
    let mut f = Fixture::uniform(2, LETTER);
    f.title = Some("Secret title".into());
    let mut doc = f.build_doc();
    let cat = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
    let xmp = doc.add_object(Stream::new(
        dictionary! { "Type" => "Metadata", "Subtype" => "XML" },
        b"<x:xmpmeta>Secret title</x:xmpmeta>".to_vec(),
    ));
    let file = doc.add_object(Stream::new(
        dictionary! { "Type" => "EmbeddedFile" },
        b"hello".to_vec(),
    ));
    let spec = doc.add_object(dictionary! {
        "Type" => "Filespec", "F" => Object::string_literal("a.txt"),
        "EF" => dictionary! { "F" => file },
    });
    let js = doc.add_object(
        dictionary! { "S" => "JavaScript", "JS" => Object::string_literal("app.alert(1)") },
    );
    let names = doc.add_object(dictionary! {
        "EmbeddedFiles" => dictionary! { "Names" => vec![Object::string_literal("a.txt"), spec.into()] },
        "JavaScript" => dictionary! { "Names" => vec![Object::string_literal("init"), js.into()] },
    });
    {
        let c = doc.get_dictionary_mut(cat).unwrap();
        c.set("Metadata", xmp);
        c.set("Names", names);
        c.set("OpenAction", js);
    }
    let thumb = doc.add_object(image_stream(
        10,
        10,
        "DeviceRGB".into(),
        photo(10, 10),
        false,
    ));
    let p1 = *doc.get_pages().get(&1).unwrap();
    let attach = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "FileAttachment",
        "Rect" => vec![0.into(), 0.into(), 10.into(), 10.into()], "FS" => spec,
    });
    {
        let p = doc.get_dictionary_mut(p1).unwrap();
        p.set("Thumb", thumb);
        p.set("Annots", vec![attach.into()]);
        p.set("AA", dictionary! { "O" => js });
    }
    let input = save(&mut doc);

    let a = analyze(&input, None, &opts(Preset::Lossless)).unwrap();
    assert!(a.has_metadata && a.has_thumbnails && a.has_attachments && a.has_javascript);

    // Nothing is removed unless asked.
    let (out, _) = run(&input, &opts(Preset::Lossless));
    let kept = out.unwrap_or_else(|| input.clone());
    let a2 = analyze(&kept, None, &opts(Preset::Lossless)).unwrap();
    assert!(a2.has_metadata && a2.has_thumbnails && a2.has_attachments && a2.has_javascript);

    let o = CompressOptions {
        images: None,
        strip: StripOptions {
            metadata: true,
            thumbnails: true,
            attachments: true,
            javascript: true,
        },
    };
    let (out, report) = run(&input, &o);
    let out = out.unwrap();
    assert!(report.removed.metadata);
    assert_eq!(report.removed.thumbnails, 1);
    assert_eq!(report.removed.attachments, 2, "embedded file + annotation");
    assert!(report.removed.javascript >= 3, "{:?}", report.removed);
    let a3 = analyze(&out, None, &opts(Preset::Lossless)).unwrap();
    assert!(!a3.has_metadata && !a3.has_thumbnails && !a3.has_attachments && !a3.has_javascript);
    assert!(common::find(&out, b"Secret title").is_none());
    assert!(common::find(&out, b"app.alert").is_none());
    assert_eq!(reload(&out).get_pages().len(), 2);
}

// ---- documents ------------------------------------------------------------------------

#[test]
fn encrypted_input_keeps_its_password() {
    let mut doc = Fixture::uniform(3, LETTER).build_doc();
    let id = doc.add_object(image_stream(
        1500,
        1500,
        "DeviceRGB".into(),
        photo(1500, 1500),
        false,
    ));
    place(&mut doc, 0, id, "Im0", [72.0, 72.0, 288.0, 288.0]);
    let state = lopdf::EncryptionState::try_from(lopdf::EncryptionVersion::V2 {
        document: &doc,
        owner_password: "owner",
        user_password: "secret",
        key_length: 128,
        permissions: lopdf::Permissions::all(),
    })
    .unwrap();
    doc.encrypt(&state).unwrap();
    let input = save(&mut doc);

    assert_eq!(
        compress(&input, None, &opts(Preset::Balanced), &NoProgress).unwrap_err(),
        PdfError::PasswordRequired
    );
    let (out, report) =
        compress(&input, Some("secret"), &opts(Preset::Balanced), &NoProgress).unwrap();
    let out = out.unwrap();
    assert!(report.encrypted);
    assert_eq!(report.images_downsampled, 1);
    assert!(out.len() * 4 < input.len());
    assert_eq!(
        pdf_core::inspect(&out, None).unwrap_err(),
        PdfError::PasswordRequired
    );
    let info = pdf_core::inspect(&out, Some("secret")).unwrap();
    assert_eq!(info.page_count, 3);
}

#[test]
fn many_pages_forms_and_outline_survive() {
    for input in [
        common::many_pages(300),
        common::with_form_and_annotations(),
        common::with_outline(),
        common::mixed(),
    ] {
        let before = pdf_core::inspect(&input, None).unwrap();
        let (out, _) = run(&input, &opts(Preset::Strong));
        let out = out.unwrap_or_else(|| input.clone());
        let after = pdf_core::inspect(&out, None).unwrap();
        assert_eq!(after.page_count, before.page_count);
        assert_eq!(after.outline, before.outline);
        for (a, b) in after.pages.iter().zip(&before.pages) {
            assert_eq!((a.width, a.height, a.rotate), (b.width, b.height, b.rotate));
        }
        let had_form = common::find(&input, b"/AcroForm").is_some();
        let doc = reload(&out);
        assert_eq!(doc.catalog().unwrap().get(b"AcroForm").is_ok(), had_form);
    }
}

#[test]
fn bad_inputs_give_clear_errors() {
    let o = opts(Preset::Balanced);
    assert_eq!(
        compress(b"", None, &o, &NoProgress).unwrap_err(),
        PdfError::EmptyFile
    );
    assert_eq!(
        compress(b"hello world", None, &o, &NoProgress).unwrap_err(),
        PdfError::NotAPdf
    );
    assert!(matches!(
        compress(&common::truncated(), None, &o, &NoProgress).unwrap_err(),
        PdfError::Corrupt { .. } | PdfError::NoPages
    ));
    let mut bad = o;
    bad.images.as_mut().unwrap().quality = 0;
    assert!(matches!(
        analyze(&common::one_page(), None, &bad).unwrap_err(),
        PdfError::InvalidPlan { .. }
    ));
}

#[test]
fn broken_xref_still_compresses() {
    let input = common::broken_xref();
    let (out, _) = run(&input, &opts(Preset::Lossless));
    let out = out.unwrap_or(input);
    assert!(pdf_core::inspect(&out, None).unwrap().page_count >= 1);
}

#[test]
fn cancel_stops_the_job() {
    let token = CancelToken::new();
    token.cancel();
    let sink = FnSink::new(|_| {}, Some(token));
    assert_eq!(
        compress(&hi_res_photo(false), None, &opts(Preset::Balanced), &sink).unwrap_err(),
        PdfError::Cancelled
    );
}

#[test]
fn reports_progress_per_image() {
    let seen = std::sync::Mutex::new(Vec::new());
    let sink = FnSink::new(
        |p: pdf_core::Progress| seen.lock().unwrap().push(p.stage),
        None,
    );
    run(&hi_res_photo(false), &opts(Preset::Balanced));
    compress(&hi_res_photo(false), None, &opts(Preset::Balanced), &sink).unwrap();
    let stages = seen.into_inner().unwrap();
    for s in ["images", "streams", "write"] {
        assert!(stages.contains(&s), "{stages:?}");
    }
}

#[test]
fn output_renders_like_the_input() {
    // The downsampled page still renders: the photo area keeps its gradient.
    let input = hi_res_photo(false);
    let (out, _) = run(&input, &opts(Preset::Strong));
    let out = out.unwrap();
    let render = |bytes: &[u8]| {
        use hayro::hayro_interpret::InterpreterSettings;
        use hayro::hayro_syntax::Pdf;
        use hayro::vello_cpu::color::palette::css::WHITE;
        use hayro::{PixmapSettings, RenderCache, RenderSettings};
        let pdf = Pdf::new(bytes.to_vec()).expect("hayro opens the file");
        let page = &pdf.pages()[0];
        hayro::render(
            page,
            &RenderCache::new(),
            &InterpreterSettings::default(),
            &RenderSettings::default(),
            &PixmapSettings {
                x_scale: 0.5,
                y_scale: 0.5,
                bg_color: WHITE,
            },
        )
    };
    let (a, b) = (render(&input), render(&out));
    assert_eq!((a.width(), a.height()), (b.width(), b.height()));
    // Compare mean colour of the image area (72..360 pt from the bottom-left).
    let mean = |p: &hayro::vello_cpu::Pixmap| {
        let (w, h) = (p.width() as usize, p.height() as usize);
        let data = p.data_as_u8_slice();
        let mut sum = [0u64; 3];
        let mut n = 0u64;
        for y in (h - 180)..(h - 36) {
            for x in 36..180 {
                let i = (y * w + x) * 4;
                for c in 0..3 {
                    sum[c] += data[i + c] as u64;
                }
                n += 1;
            }
        }
        sum.map(|s| s / n)
    };
    let (ma, mb) = (mean(&a), mean(&b));
    for c in 0..3 {
        assert!(ma[c].abs_diff(mb[c]) <= 6, "{ma:?} vs {mb:?}");
    }
}

/// Real PDFs from `tests/fixtures/real/` (gitignored): every preset keeps the page count
/// and sizes and never grows the file. Run with `cargo test -- --ignored`.
#[test]
#[ignore]
fn real_files_all_presets() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/real");
    for entry in std::fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("pdf") {
            continue;
        }
        let input = std::fs::read(&path).unwrap();
        let Ok(before) = pdf_core::inspect(&input, None) else {
            continue;
        };
        for p in [Preset::Lossless, Preset::Balanced, Preset::Strong] {
            let (out, report) = run(&input, &opts(p));
            assert!(report.after <= report.before, "{path:?} {p:?}");
            if let Some(out) = out {
                let after = pdf_core::inspect(&out, None).unwrap();
                assert_eq!(after.page_count, before.page_count, "{path:?} {p:?}");
                for (a, b) in after.pages.iter().zip(&before.pages) {
                    assert_eq!((a.width, a.height, a.rotate), (b.width, b.height, b.rotate));
                }
            }
            println!(
                "{} {p:?}: {} → {} ({} images, {} downsampled, {} skipped)",
                path.display(),
                report.before,
                report.after,
                report.images_found,
                report.images_downsampled,
                report.skipped.total()
            );
        }
    }
}
