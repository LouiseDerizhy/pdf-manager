mod common;

use common::*;
use pdf_core::{PdfError, inspect};

#[test]
fn one_page_pdf() {
    let info = inspect(&one_page(), None).unwrap();
    assert_eq!(info.page_count, 1);
    let p = &info.pages[0];
    assert_eq!((p.width, p.height), A4);
    assert_eq!(p.rotate, 0);
    assert!(!info.encrypted);
    assert!(info.outline.is_empty());
}

#[test]
fn three_hundred_pages() {
    let bytes = many_pages(300);
    let info = inspect(&bytes, None).unwrap();
    assert_eq!(info.page_count, 300);
    assert_eq!(info.pages.len(), 300);
    assert_eq!(info.pages[299].number, 300);
    assert_eq!(info.byte_len, bytes.len() as u64);
}

#[test]
fn mixed_sizes_rotation_and_crop() {
    let info = inspect(&mixed(), None).unwrap();
    let dims: Vec<(f64, f64, u16)> = info
        .pages
        .iter()
        .map(|p| (p.width, p.height, p.rotate))
        .collect();
    assert_eq!(
        dims,
        vec![
            (595.0, 842.0, 0),
            (842.0, 595.0, 0),
            (612.0, 792.0, 0),
            (842.0, 1191.0, 0),
            // /Rotate 90 on a portrait page displays as landscape.
            (842.0, 595.0, 90),
            // landscape + 270 displays as portrait
            (595.0, 842.0, 270),
            // CropBox wins over MediaBox
            (495.0, 350.0, 0),
            // negative rotation normalized
            (842.0, 595.0, 270),
        ]
    );
    assert!(!info.pages[0].is_landscape());
    assert!(info.pages[1].is_landscape());
    assert!(info.pages[4].is_landscape());
    assert_eq!(info.pages[6].crop_box, [50.0, 50.0, 545.0, 400.0]);
    assert_eq!(info.pages[6].media_box, [0.0, 0.0, 595.0, 842.0]);
}

#[test]
fn inherited_media_box_and_rotate() {
    let info = inspect(&inherited_attributes(), None).unwrap();
    for p in &info.pages {
        assert_eq!(p.media_box, [0.0, 0.0, 612.0, 792.0]);
        assert_eq!(p.rotate, 90);
        assert_eq!((p.width, p.height), (792.0, 612.0));
    }
}

#[test]
fn outline_is_flattened_with_levels_and_pages() {
    let info = inspect(&with_outline(), None).unwrap();
    let got: Vec<(usize, &str, u32)> = info
        .outline
        .iter()
        .map(|o| (o.level, o.title.as_str(), o.page))
        .collect();
    assert_eq!(
        got,
        vec![
            (1, "Chapter 1", 1),
            (2, "Section 1.1", 2),
            (2, "Section 1.2", 4),
            (1, "Chapter 2", 6),
            (1, "Chapter 3", 9),
        ]
    );
}

#[test]
fn forms_annotations_and_metadata() {
    let info = inspect(&with_form_and_annotations(), None).unwrap();
    assert!(info.has_forms);
    assert!(info.has_annotations);
    assert_eq!(info.title.as_deref(), Some("Form fixture"));
    assert_eq!(info.author.as_deref(), Some("pdf-manager tests"));
    let plain = inspect(&one_page(), None).unwrap();
    assert!(!plain.has_forms && !plain.has_annotations);
}

#[test]
fn encrypted_with_empty_user_password_opens_transparently() {
    let info = inspect(&encrypted(""), None).unwrap();
    assert!(info.encrypted);
    assert_eq!(info.page_count, 2);
}

#[test]
fn encrypted_with_password() {
    let bytes = encrypted("secret");
    assert_eq!(
        inspect(&bytes, None).unwrap_err(),
        PdfError::PasswordRequired
    );
    assert_eq!(
        inspect(&bytes, Some("")).unwrap_err(),
        PdfError::PasswordRequired
    );
    assert_eq!(
        inspect(&bytes, Some("wrong")).unwrap_err(),
        PdfError::WrongPassword
    );
    let info = inspect(&bytes, Some("secret")).unwrap();
    assert!(info.encrypted);
    assert_eq!(info.page_count, 2);
    // The owner password opens it too.
    assert_eq!(inspect(&bytes, Some("owner-secret")).unwrap().page_count, 2);
}

#[test]
fn broken_xref_is_recovered_or_reported() {
    // lopdf rebuilds the xref by scanning; either outcome is fine, a panic is not.
    match inspect(&broken_xref(), None) {
        Ok(info) => assert_eq!(info.page_count, 3),
        Err(e) => assert!(matches!(e, PdfError::Corrupt { .. }), "{e:?}"),
    }
}

#[test]
fn truncated_file_is_recovered_or_reported() {
    match inspect(&truncated(), None) {
        Ok(info) => assert!(info.page_count <= 3),
        Err(e) => assert!(
            matches!(e, PdfError::Corrupt { .. } | PdfError::NoPages),
            "{e:?}"
        ),
    }
}

#[test]
fn errors_have_readable_messages_and_serialize_with_kind() {
    assert_eq!(
        PdfError::PasswordRequired.to_string(),
        "This PDF is password-protected. Enter its password to open it."
    );
    let json = serde_json::to_value(PdfError::WrongPassword).unwrap();
    assert_eq!(json, serde_json::json!({ "kind": "wrongPassword" }));
    let json = serde_json::to_value(PdfError::Corrupt { detail: "x".into() }).unwrap();
    assert_eq!(
        json,
        serde_json::json!({ "kind": "corrupt", "detail": "x" })
    );
    let range = pdf_core::parse_ranges("1, 9", 5).unwrap_err();
    let json = serde_json::to_value(PdfError::from(range)).unwrap();
    assert_eq!(json["kind"], "range");
}

#[test]
fn every_byte_prefix_of_a_small_pdf_is_handled_without_panic() {
    let bytes = one_page();
    for len in (0..bytes.len()).step_by(7) {
        let _ = inspect(&bytes[..len], None);
    }
}

#[test]
fn random_byte_flips_never_panic() {
    let base = mixed();
    // Deterministic pseudo-random corruption (xorshift).
    let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
    for _ in 0..200 {
        let mut b = base.clone();
        for _ in 0..8 {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            let i = (x as usize) % b.len();
            b[i] = (x >> 32) as u8;
        }
        let _ = inspect(&b, None);
    }
}
