use pdf_core::{RangeErrorKind, parse_ranges};
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    /// Arbitrary input never panics, and every resolved page is within the document.
    #[test]
    fn never_panics_and_stays_in_bounds(input in "\\PC{0,40}", total in 0u32..500) {
        if let Ok(list) = parse_ranges(&input, total) {
            for p in list.all_pages() {
                prop_assert!(p >= 1 && p <= total);
            }
            prop_assert!(!list.items.is_empty());
            for item in &list.items {
                prop_assert!(!item.pages.is_empty());
            }
        }
    }

    /// Input built from the grammar's own alphabet exercises the parser more deeply.
    #[test]
    fn grammar_alphabet_never_panics(input in "[0-9 ,\\-\n]{0,30}|(end|odd|even|[0-9]{1,3}|-| |,){0,10}", total in 1u32..200) {
        let _ = parse_ranges(&input, total);
    }

    /// `a-b` gives exactly the inclusive range (or its reverse).
    #[test]
    fn simple_range_is_exact(total in 1u32..1000, a in 1u32..1000, b in 1u32..1000) {
        let input = format!("{a}-{b}");
        let r = parse_ranges(&input, total);
        if a > total || b > total {
            let e = r.unwrap_err();
            let is_oob = matches!(e.error, RangeErrorKind::OutOfBounds { .. });
            prop_assert!(is_oob);
        } else {
            let list = r.unwrap();
            let expected: Vec<u32> = if a <= b { (a..=b).collect() } else { (b..=a).rev().collect() };
            prop_assert_eq!(&list.items[0].pages, &expected);
            prop_assert_eq!(list.items[0].reversed, a > b);
        }
    }

    /// A list of single pages round-trips, with error offsets inside the input.
    #[test]
    fn page_lists_round_trip(pages in proptest::collection::vec(1u32..60, 1..15), total in 1u32..60) {
        let input = pages.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(", ");
        match parse_ranges(&input, total) {
            Ok(list) => prop_assert_eq!(list.all_pages(), pages),
            Err(e) => {
                prop_assert!(pages.iter().any(|&p| p > total));
                prop_assert!(e.start < e.end && e.end <= input.len());
                prop_assert_eq!(&input[e.start..e.end], e.token.as_str());
            }
        }
    }

    /// `end-k` is the k-th page from the end.
    #[test]
    fn end_offset(total in 1u32..500, k in 0u32..500) {
        let r = parse_ranges(&format!("end-{k}"), total);
        if k < total {
            prop_assert_eq!(r.unwrap().items[0].pages.clone(), vec![total - k]);
        } else {
            let is_err = matches!(r.unwrap_err().error, RangeErrorKind::EndOffsetTooLarge { .. });
            prop_assert!(is_err);
        }
    }
}
