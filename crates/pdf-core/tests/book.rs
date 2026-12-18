mod common;

use common::{A4, Fixture};
use lopdf::{Document, Object, SaveOptions};
use pdf_core::{PdfError, inspect, load_document, preview_book_layout, save_book_layout};

fn catalog_name(doc: &Document, key: &[u8]) -> Option<String> {
    doc.catalog()
        .unwrap()
        .get(key)
        .ok()
        .and_then(|o| o.as_name().ok())
        .map(|n| String::from_utf8_lossy(n).into_owned())
}

fn reload(bytes: &[u8], password: Option<&str>) -> Document {
    load_document(bytes, password).expect("output loads")
}

#[test]
fn one_page_gets_two_page_right_without_page_mode() {
    let input = common::one_page();
    let plan = preview_book_layout(&input, None).unwrap();
    assert_eq!(plan.page_layout, None);
    assert!(!plan.has_outlines);
    assert!(!plan.already);
    assert!(plan.incremental);
    assert!(!plan.encrypted);
    assert_eq!(plan.page_count, 1);

    let out = save_book_layout(&input, None).unwrap();
    // Incremental update: the original bytes come first, untouched.
    assert!(out.len() > input.len());
    assert_eq!(&out[..input.len()], &input[..]);

    let doc = reload(&out, None);
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    // No bookmarks: an empty bookmarks panel would only get in the way.
    assert_eq!(catalog_name(&doc, b"PageMode"), None);
    assert_eq!(doc.get_pages().len(), 1);
    assert!(preview_book_layout(&out, None).unwrap().already);
}

#[test]
fn outline_sets_use_outlines_and_keeps_bookmarks() {
    let input = common::with_outline();
    let before = inspect(&input, None).unwrap();
    let plan = preview_book_layout(&input, None).unwrap();
    assert!(plan.has_outlines);

    let out = save_book_layout(&input, None).unwrap();
    let doc = reload(&out, None);
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    assert_eq!(
        catalog_name(&doc, b"PageMode").as_deref(),
        Some("UseOutlines")
    );
    let after = inspect(&out, None).unwrap();
    assert_eq!(after.outline, before.outline);
    assert_eq!(after.page_count, before.page_count);
}

#[test]
fn existing_page_mode_is_kept_when_there_are_no_bookmarks() {
    let mut doc = Fixture::uniform(4, A4).build_doc();
    let root = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
    let cat = doc.get_object_mut(root).unwrap().as_dict_mut().unwrap();
    cat.set("PageMode", Object::Name(b"UseThumbs".to_vec()));
    cat.set("PageLayout", Object::Name(b"OneColumn".to_vec()));
    let mut input = Vec::new();
    doc.save_to(&mut input).unwrap();

    let plan = preview_book_layout(&input, None).unwrap();
    assert_eq!(plan.page_layout.as_deref(), Some("OneColumn"));
    assert_eq!(plan.page_mode.as_deref(), Some("UseThumbs"));

    let out = save_book_layout(&input, None).unwrap();
    let doc = reload(&out, None);
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    assert_eq!(
        catalog_name(&doc, b"PageMode").as_deref(),
        Some("UseThumbs")
    );
}

#[test]
fn already_a_book_is_reported() {
    let input = common::with_outline();
    let pages = reload(&input, None).get_pages().len();
    let once = save_book_layout(&input, None).unwrap();
    let plan = preview_book_layout(&once, None).unwrap();
    assert!(plan.already);
    assert_eq!(plan.page_layout.as_deref(), Some("TwoPageRight"));
    assert_eq!(plan.page_mode.as_deref(), Some("UseOutlines"));
    // Saving again still gives a valid copy (the UI just doesn't offer it).
    let twice = save_book_layout(&once, None).unwrap();
    assert_eq!(reload(&twice, None).get_pages().len(), pages);
}

#[test]
fn password_protected_stays_protected() {
    let input = common::encrypted("secret");
    assert!(matches!(
        preview_book_layout(&input, None),
        Err(PdfError::PasswordRequired)
    ));
    assert!(matches!(
        save_book_layout(&input, Some("nope")),
        Err(PdfError::WrongPassword)
    ));
    let plan = preview_book_layout(&input, Some("secret")).unwrap();
    assert!(plan.encrypted);

    let out = save_book_layout(&input, Some("secret")).unwrap();
    assert_eq!(&out[..input.len()], &input[..]);
    assert!(matches!(
        load_document(&out, None),
        Err(PdfError::PasswordRequired)
    ));
    let doc = reload(&out, Some("secret"));
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    assert_eq!(doc.get_pages().len(), 2);
}

#[test]
fn empty_user_password_stays_encrypted() {
    let input = common::encrypted("");
    let out = save_book_layout(&input, None).unwrap();
    let doc = reload(&out, None);
    assert!(doc.encryption_state.is_some(), "output must stay encrypted");
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
}

#[test]
fn xref_stream_input_gets_an_xref_stream_update() {
    let mut doc = Fixture::uniform(5, A4)
        .bookmark("Start", 1, None)
        .build_doc();
    let mut input = Vec::new();
    let opts = SaveOptions::builder()
        .use_object_streams(true)
        .use_xref_streams(true)
        .build();
    doc.save_with_options(&mut input, opts).unwrap();

    let out = save_book_layout(&input, None).unwrap();
    assert_eq!(&out[..input.len()], &input[..]);
    let tail = &out[input.len()..];
    assert!(
        common::find(tail, b"/XRef").is_some(),
        "the update keeps the file's cross-reference style"
    );
    let doc = reload(&out, None);
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    assert_eq!(
        catalog_name(&doc, b"PageMode").as_deref(),
        Some("UseOutlines")
    );
    assert_eq!(doc.get_pages().len(), 5);
}

#[test]
fn broken_xref_is_rewritten_whole() {
    let input = common::broken_xref();
    let plan = preview_book_layout(&input, None).unwrap();
    // lopdf had to rebuild the table by scanning: no chain to append to.
    assert!(!plan.incremental);
    let out = save_book_layout(&input, None).unwrap();
    let doc = reload(&out, None);
    assert_eq!(
        catalog_name(&doc, b"PageLayout").as_deref(),
        Some("TwoPageRight")
    );
    assert_eq!(doc.get_pages().len(), 3);
    // A fresh file with a correct table, not an update chained to a bad offset.
    let fresh = lopdf::Document::load_mem(&out).unwrap();
    assert_ne!(fresh.xref_start, 0);
    assert!(preview_book_layout(&out, None).unwrap().incremental);
}

#[test]
fn pages_annotations_and_rotation_are_untouched() {
    for input in [
        common::mixed(),
        common::with_form_and_annotations(),
        common::inherited_attributes(),
    ] {
        let before = inspect(&input, None).unwrap();
        let out = save_book_layout(&input, None).unwrap();
        let after = inspect(&out, None).unwrap();
        assert_eq!(after.pages, before.pages);
        assert_eq!(after.has_forms, before.has_forms);
        assert_eq!(after.has_annotations, before.has_annotations);
    }
}

#[test]
fn hundreds_of_pages() {
    let input = common::many_pages(300);
    let out = save_book_layout(&input, None).unwrap();
    assert_eq!(reload(&out, None).get_pages().len(), 300);
    // Only the catalog is appended.
    assert!(out.len() - input.len() < 2048);
}

#[test]
fn bad_input_gives_clear_errors() {
    assert!(matches!(
        save_book_layout(b"", None),
        Err(PdfError::EmptyFile)
    ));
    assert!(matches!(
        save_book_layout(b"hello, not a pdf", None),
        Err(PdfError::NotAPdf)
    ));
    assert!(save_book_layout(&common::truncated(), None).is_err());
}
