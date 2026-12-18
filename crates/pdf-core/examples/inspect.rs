//! Print page count and page sizes of PDF files: cargo run -p pdf-core --example inspect -- a.pdf b.pdf

fn main() {
    for path in std::env::args().skip(1) {
        let bytes = std::fs::read(&path).expect("read");
        match pdf_core::inspect(&bytes, None) {
            Ok(i) => {
                let pages: Vec<String> = i
                    .pages
                    .iter()
                    .map(|p| format!("{}x{}r{}", p.width, p.height, p.rotate))
                    .collect();
                println!("{path}: {} pages [{}]", i.page_count, pages.join(", "));
                for e in &i.outline {
                    println!("  {}{} -> p{}", "  ".repeat(e.level - 1), e.title, e.page);
                }
            }
            Err(e) => println!("{path}: ERROR {e}"),
        }
    }
}
