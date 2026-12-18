mod common;

use common::*;
use lopdf::{Document, Object, Stream, dictionary};
use pdf_core::extract::ExtractOptions;
use pdf_core::{
    CancelToken, FnSink, NoProgress, PdfError, SplitMode, SplitRequest, preview_split, size_groups,
    split_groups,
};

const KB: u64 = 1024;

/// `n` pages; each page carries `own` bytes of extra content, and every page refers to
/// one shared stream of `shared` bytes (like a logo or a font used on every page).
fn heavy(n: usize, own: usize, shared: usize) -> Vec<u8> {
    let mut doc: Document = Fixture::uniform(n, A4).build_doc();
    let shared_id = doc.add_object(Stream::new(dictionary! {}, comment_bytes(shared, b'S')));
    let pages: Vec<_> = doc.get_pages().into_values().collect();
    for id in pages {
        let extra = doc.add_object(Stream::new(dictionary! {}, comment_bytes(own, b'P')));
        let page = doc.get_dictionary_mut(id).unwrap();
        let contents = page.get(b"Contents").unwrap().clone();
        page.set("Contents", vec![contents, Object::Reference(extra)]);
        page.set("PieceInfo", shared_id);
    }
    let mut buf = Vec::new();
    doc.save_to(&mut buf).unwrap();
    buf
}

/// A content stream that is only a comment: valid, renders nothing.
fn comment_bytes(len: usize, fill: u8) -> Vec<u8> {
    let mut v = vec![b'%'];
    v.extend(std::iter::repeat_n(fill, len.saturating_sub(2)));
    v.push(b'\n');
    v
}

fn split_sizes(src: &[u8], groups: &[Vec<u32>]) -> Vec<u64> {
    let mut sizes = Vec::new();
    split_groups(
        src,
        None,
        groups,
        ExtractOptions::default(),
        &NoProgress,
        &mut |_, b| {
            sizes.push(b.len() as u64);
            Ok(())
        },
    )
    .unwrap();
    sizes
}

#[test]
fn groups_are_consecutive_cover_every_page_and_fit_the_limit() {
    let src = heavy(20, 30 * 1024, 0);
    let max = 100 * KB;
    let plan = size_groups(&src, None, max, &NoProgress).unwrap();

    let flat: Vec<u32> = plan.groups.iter().flatten().copied().collect();
    assert_eq!(flat, (1..=20).collect::<Vec<_>>());
    assert!(plan.oversized.is_empty());
    // ~30 KB per page → 3 pages per 100 KB file.
    assert!(
        plan.groups
            .iter()
            .all(|g| g.len() == 3 || g == plan.groups.last().unwrap())
    );
    assert_eq!(plan.groups.len(), 7);
    assert_eq!(plan.estimates.len(), plan.groups.len());

    // The written files really are under the limit, and close to the estimate.
    let real = split_sizes(&src, &plan.groups);
    for (r, e) in real.iter().zip(&plan.estimates) {
        assert!(*r <= max, "real {r} > max {max}");
        let diff = r.abs_diff(*e) as f64 / *r as f64;
        assert!(diff < 0.15, "estimate {e} vs real {r}");
    }
}

#[test]
fn shared_objects_count_once_per_file() {
    // 40 KB shared + 5 KB per page: counting the shared stream per page would allow
    // only 1 page per 100 KB; counted once it is 11 pages.
    let src = heavy(30, 5 * 1024, 40 * 1024);
    let plan = size_groups(&src, None, 100 * KB, &NoProgress).unwrap();
    assert!(plan.groups[0].len() >= 10, "{:?}", plan.groups);
    for r in split_sizes(&src, &plan.groups) {
        assert!(r <= 100 * KB);
    }
}

#[test]
fn a_page_larger_than_the_limit_gets_its_own_file_and_is_reported() {
    let src = heavy(3, 60 * 1024, 0);
    let plan = size_groups(&src, None, 50 * KB, &NoProgress).unwrap();
    assert_eq!(plan.groups, vec![vec![1], vec![2], vec![3]]);
    assert_eq!(plan.oversized, vec![1, 2, 3]);
}

#[test]
fn a_large_limit_keeps_everything_in_one_file() {
    let src = many_pages(300);
    let plan = size_groups(&src, None, 1024 * 1024 * KB, &NoProgress).unwrap();
    assert_eq!(plan.groups.len(), 1);
    assert_eq!(plan.groups[0].len(), 300);
}

#[test]
fn bad_input_and_tiny_limit_are_errors() {
    assert!(matches!(
        size_groups(&one_page(), None, 1, &NoProgress),
        Err(PdfError::InvalidPlan { .. })
    ));
    assert!(matches!(
        size_groups(&truncated(), None, 100 * KB, &NoProgress),
        Err(PdfError::Corrupt { .. })
    ));
    assert!(matches!(
        size_groups(&encrypted("secret"), None, 100 * KB, &NoProgress),
        Err(PdfError::PasswordRequired)
    ));
    assert!(size_groups(&encrypted("secret"), Some("secret"), 100 * KB, &NoProgress).is_ok());
}

#[test]
fn estimation_can_be_cancelled() {
    let token = CancelToken::new();
    token.cancel();
    let sink = FnSink::new(|_| {}, Some(token));
    assert!(matches!(
        size_groups(&many_pages(10), None, 100 * KB, &sink),
        Err(PdfError::Cancelled)
    ));
}

#[test]
fn precomputed_groups_feed_the_plan() {
    let src = heavy(6, 30 * 1024, 0);
    let plan = size_groups(&src, None, 70 * KB, &NoProgress).unwrap();
    let req = SplitRequest {
        mode: SplitMode::Groups {
            groups: plan.groups.clone(),
        },
        names: String::new(),
        naming: pdf_core::naming::NamingContext {
            original: "doc".into(),
            date: "2026-12-19".into(),
            default_pattern: pdf_core::naming::DEFAULT_PATTERN.into(),
        },
    };
    let split = preview_split(6, &[], &req).unwrap();
    assert_eq!(split.groups(), plan.groups);

    let bad = SplitRequest {
        mode: SplitMode::Groups {
            groups: vec![vec![1, 7]],
        },
        ..req
    };
    assert!(matches!(
        preview_split(6, &[], &bad),
        Err(PdfError::InvalidPlan { .. })
    ));
}
