//! Writes the deterministic test fixtures to `tests/fixtures/generated/`.
//!
//! cargo run -p pdf-core --example gen_fixtures

#[path = "../tests/common/mod.rs"]
mod common;

fn main() -> std::io::Result<()> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/generated");
    std::fs::create_dir_all(&dir)?;
    for (name, bytes) in common::all() {
        std::fs::write(dir.join(name), &bytes)?;
        println!("{name}: {} bytes", bytes.len());
    }
    Ok(())
}
