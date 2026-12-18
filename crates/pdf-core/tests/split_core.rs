mod common;

use common::*;
use pdf_core::extract::ExtractOptions;
use pdf_core::{CancelToken, FnSink, NoProgress, PdfError, inspect, per_page_groups, split_groups};

fn run(bytes: &[u8], password: Option<&str>, groups: &[Vec<u32>]) -> Vec<Vec<u8>> {
    let mut outs = Vec::new();
    split_groups(
        bytes,
        password,
        groups,
        ExtractOptions::default(),
        &NoProgress,
        &mut |i, b| {
            assert_eq!(i, outs.len());
            outs.push(b);
            Ok(())
        },
    )
    .unwrap();
    outs
}

#[test]
fn per_page_split_of_mixed_document_keeps_sizes_and_rotation() {
    let src = mixed();
    let info = inspect(&src, None).unwrap();
    let outs = run(&src, None, &per_page_groups(info.page_count));
    assert_eq!(outs.len(), info.pages.len());
    for (out, page) in outs.iter().zip(&info.pages) {
        let o = inspect(out, None).unwrap();
        assert_eq!(o.page_count, 1);
        let p = &o.pages[0];
        assert_eq!(
            (p.width, p.height, p.rotate),
            (page.width, page.height, page.rotate)
        );
        assert_eq!(p.crop_box, page.crop_box);
    }
}

#[test]
fn inherited_attributes_are_made_explicit() {
    let outs = run(&inherited_attributes(), None, &[vec![2]]);
    let p = &inspect(&outs[0], None).unwrap().pages[0];
    assert_eq!(p.media_box, [0.0, 0.0, 612.0, 792.0]);
    assert_eq!(p.rotate, 90);
}

#[test]
fn groups_keep_order_and_allow_repeats() {
    let src = mixed();
    let outs = run(&src, None, &[vec![2, 1], vec![3, 3, 3]]);
    let a = inspect(&outs[0], None).unwrap();
    assert_eq!(a.page_count, 2);
    assert!(a.pages[0].is_landscape() && !a.pages[1].is_landscape());
    assert_eq!(inspect(&outs[1], None).unwrap().page_count, 3);
}

#[test]
fn outputs_only_contain_their_own_pages() {
    // A 300-page split into 3 parts: each part must be roughly a third of the size.
    let src = many_pages(300);
    let groups: Vec<Vec<u32>> = vec![
        (1..=100).collect(),
        (101..=200).collect(),
        (201..=300).collect(),
    ];
    let outs = run(&src, None, &groups);
    for out in &outs {
        assert_eq!(inspect(out, None).unwrap().page_count, 100);
        assert!(out.len() < src.len() / 2, "{} vs {}", out.len(), src.len());
    }
}

#[test]
fn encrypted_source_with_password() {
    let src = encrypted("secret");
    let outs = run(&src, Some("secret"), &[vec![1], vec![2]]);
    for out in &outs {
        // Output is written unencrypted (see PROGRESS.md decisions).
        let info = inspect(out, None).unwrap();
        assert_eq!(info.page_count, 1);
        assert!(!info.encrypted);
    }
    let mut sink = |_: usize, _: Vec<u8>| Ok(());
    let err = split_groups(
        &src,
        None,
        &[vec![1]],
        ExtractOptions::default(),
        &NoProgress,
        &mut sink,
    );
    assert_eq!(err.unwrap_err(), PdfError::PasswordRequired);
}

#[test]
fn forms_and_annotations_survive_on_their_pages() {
    let outs = run(
        &with_form_and_annotations(),
        None,
        &[vec![1], vec![2], vec![3]],
    );
    let i1 = inspect(&outs[0], None).unwrap();
    assert!(i1.has_forms && i1.has_annotations);
    let i2 = inspect(&outs[1], None).unwrap();
    assert!(i2.has_annotations);
    let i3 = inspect(&outs[2], None).unwrap();
    assert!(!i3.has_annotations);
}

#[test]
fn out_of_range_page_is_a_plan_error() {
    let mut sink = |_: usize, _: Vec<u8>| Ok(());
    let err = split_groups(
        &one_page(),
        None,
        &[vec![2]],
        ExtractOptions::default(),
        &NoProgress,
        &mut sink,
    );
    assert!(matches!(err.unwrap_err(), PdfError::InvalidPlan { .. }));
}

#[test]
fn cancel_stops_before_next_output() {
    let token = CancelToken::new();
    let t2 = token.clone();
    let sink = FnSink::new(
        move |p: pdf_core::Progress| {
            if p.output == Some(1) {
                t2.cancel();
            }
        },
        Some(token),
    );
    let mut written = 0;
    let err = split_groups(
        &many_pages(10),
        None,
        &per_page_groups(10),
        ExtractOptions::default(),
        &sink,
        &mut |_, _| {
            written += 1;
            Ok(())
        },
    );
    assert_eq!(err.unwrap_err(), PdfError::Cancelled);
    assert_eq!(written, 2);
}

#[test]
fn damaged_input_gives_error_not_panic() {
    let mut sink = |_: usize, _: Vec<u8>| Ok(());
    let err = split_groups(
        &truncated(),
        None,
        &[vec![1]],
        ExtractOptions::default(),
        &NoProgress,
        &mut sink,
    );
    assert!(err.is_err());
}

#[test]
fn plan_then_execute_produces_exactly_the_planned_outputs() {
    use pdf_core::naming::{DEFAULT_PATTERN, NamingContext};
    use pdf_core::{SplitMode, SplitRequest, preview_split};

    let src = with_outline();
    let info = inspect(&src, None).unwrap();
    for mode in [
        SplitMode::Ranges {
            ranges: "1-3, 5, 8-end".into(),
        },
        SplitMode::Extract {
            ranges: "even".into(),
        },
        SplitMode::EveryN { n: 4 },
        SplitMode::EqualParts { parts: 3 },
        SplitMode::CutAfter {
            pages: "2, 9".into(),
        },
        SplitMode::PerPage,
        SplitMode::Bookmarks { level: 1 },
    ] {
        let req = SplitRequest {
            mode: mode.clone(),
            names: String::new(),
            naming: NamingContext {
                original: "book".into(),
                date: "2026-12-19".into(),
                default_pattern: DEFAULT_PATTERN.into(),
            },
        };
        let plan = preview_split(info.page_count, &info.outline, &req).unwrap();
        let outs = run(&src, None, &plan.groups());
        assert_eq!(outs.len(), plan.outputs.len(), "{mode:?}");
        for (out, planned) in outs.iter().zip(&plan.outputs) {
            let o = inspect(out, None).unwrap();
            assert_eq!(o.page_count, planned.page_count, "{mode:?}");
            assert!(o.pages.iter().all(|p| (p.width, p.height) == A4));
        }
    }
}

fn run_with(bytes: &[u8], groups: &[Vec<u32>], opts: ExtractOptions) -> Vec<Vec<u8>> {
    let mut outs = Vec::new();
    split_groups(bytes, None, groups, opts, &NoProgress, &mut |_, b| {
        outs.push(b);
        Ok(())
    })
    .unwrap();
    outs
}

fn titles(bytes: &[u8]) -> Vec<(usize, String, u32)> {
    inspect(bytes, None)
        .unwrap()
        .outline
        .into_iter()
        .map(|e| (e.level, e.title, e.page))
        .collect()
}

#[test]
fn keep_bookmarks_remaps_pages_and_promotes_orphans() {
    let src = with_outline();
    let opts = ExtractOptions {
        keep_bookmarks: true,
        ..Default::default()
    };
    let outs = run_with(
        &src,
        &[(1..=5).collect(), (4..=8).collect(), vec![10]],
        opts,
    );

    assert_eq!(
        titles(&outs[0]),
        vec![
            (1, "Chapter 1".into(), 1),
            (2, "Section 1.1".into(), 2),
            (2, "Section 1.2".into(), 4),
        ]
    );
    // Chapter 1 (page 1) is not in this output: its section moves up a level.
    assert_eq!(
        titles(&outs[1]),
        vec![(1, "Section 1.2".into(), 1), (1, "Chapter 2".into(), 3)]
    );
    // No bookmark points at page 10.
    assert!(titles(&outs[2]).is_empty());
    for out in &outs {
        let doc = lopdf::Document::load_mem(out).unwrap();
        assert_eq!(
            doc.get_pages().len(),
            inspect(out, None).unwrap().page_count as usize
        );
    }
}

#[test]
fn bookmarks_are_dropped_unless_asked_for() {
    let src = with_outline();
    let outs = run_with(&src, &[(1..=10).collect()], ExtractOptions::default());
    assert!(titles(&outs[0]).is_empty());
}
