//! Deterministic PDF fixtures built with lopdf.
//!
//! Shared by the integration tests and by `examples/gen_fixtures.rs`, which writes
//! them to `tests/fixtures/generated/`. Every page shows its own number so a
//! rendered output can be checked by eye.
#![allow(dead_code)]

use lopdf::{Bookmark, Document, Object, ObjectId, Stream, dictionary};

pub const A4: (f64, f64) = (595.0, 842.0);
pub const A3: (f64, f64) = (842.0, 1191.0);
pub const LETTER: (f64, f64) = (612.0, 792.0);

#[derive(Debug, Clone)]
pub struct PageSpec {
    pub width: f64,
    pub height: f64,
    pub rotate: Option<i64>,
    pub crop: Option<[f64; 4]>,
    /// Add a link annotation.
    pub annotated: bool,
}

impl PageSpec {
    pub fn new((width, height): (f64, f64)) -> Self {
        Self {
            width,
            height,
            rotate: None,
            crop: None,
            annotated: false,
        }
    }
    pub fn landscape(mut self) -> Self {
        std::mem::swap(&mut self.width, &mut self.height);
        self
    }
    pub fn rotate(mut self, r: i64) -> Self {
        self.rotate = Some(r);
        self
    }
    pub fn crop(mut self, c: [f64; 4]) -> Self {
        self.crop = Some(c);
        self
    }
    pub fn annotated(mut self) -> Self {
        self.annotated = true;
        self
    }
}

#[derive(Debug, Clone, Default)]
pub struct Fixture {
    pub pages: Vec<PageSpec>,
    /// (title, 0-based page index, parent outline index into this vec)
    pub outline: Vec<(String, usize, Option<usize>)>,
    /// Put MediaBox and Rotate on the /Pages node instead of each page.
    pub inherit: Option<((f64, f64), i64)>,
    pub form: bool,
    /// (owner password, user password)
    pub encrypt: Option<(String, String)>,
    pub title: Option<String>,
}

impl Fixture {
    pub fn pages(pages: impl IntoIterator<Item = PageSpec>) -> Self {
        Self {
            pages: pages.into_iter().collect(),
            ..Default::default()
        }
    }

    pub fn uniform(n: usize, size: (f64, f64)) -> Self {
        Self::pages((0..n).map(|_| PageSpec::new(size)))
    }

    pub fn bookmark(mut self, title: &str, page: usize, parent: Option<usize>) -> Self {
        self.outline.push((title.into(), page, parent));
        self
    }

    pub fn build_doc(&self) -> Document {
        let mut doc = Document::with_version("1.7");
        doc.trailer.set(
            "ID",
            Object::Array(vec![
                Object::string_literal(b"pdf-manager-fixt".to_vec()),
                Object::string_literal(b"pdf-manager-fixt".to_vec()),
            ]),
        );
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica",
        });

        let mut kids = Vec::new();
        let mut page_ids: Vec<ObjectId> = Vec::new();
        for (i, p) in self.pages.iter().enumerate() {
            let n = i + 1;
            let (w, h) = (p.width, p.height);
            let content = format!(
                "q 2 w 10 10 {iw} {ih} re S Q\nBT /F1 {fs} Tf {x} {y} Td (Page {n}) Tj ET\nBT /F1 12 Tf 20 20 Td ({w}x{h}) Tj ET\n",
                iw = w - 20.0,
                ih = h - 20.0,
                fs = (w.min(h) / 8.0).round(),
                x = (w / 6.0).round(),
                y = (h / 2.0).round(),
            );
            let contents = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
            let mut page = dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "Resources" => dictionary! { "Font" => dictionary! { "F1" => font_id } },
                "Contents" => contents,
            };
            if self.inherit.is_none() {
                page.set("MediaBox", rect([0.0, 0.0, w, h]));
            }
            if let Some(r) = p.rotate {
                page.set("Rotate", r);
            }
            if let Some(c) = p.crop {
                page.set("CropBox", rect(c));
            }
            if p.annotated {
                let annot = doc.add_object(dictionary! {
                    "Type" => "Annot", "Subtype" => "Link",
                    "Rect" => rect([20.0, 20.0, 120.0, 40.0]),
                    "Border" => vec![0.into(), 0.into(), 0.into()],
                    "A" => dictionary! { "S" => "URI", "URI" => Object::string_literal("https://example.invalid") },
                });
                page.set("Annots", vec![annot.into()]);
            }
            let id = doc.add_object(page);
            page_ids.push(id);
            kids.push(Object::Reference(id));
        }

        let mut pages = dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => self.pages.len() as i64,
        };
        if let Some(((w, h), r)) = self.inherit {
            pages.set("MediaBox", rect([0.0, 0.0, w, h]));
            pages.set("Rotate", r);
        }
        doc.objects.insert(pages_id, Object::Dictionary(pages));

        let mut catalog = dictionary! { "Type" => "Catalog", "Pages" => pages_id };

        if self.form && !page_ids.is_empty() {
            let field = doc.add_object(dictionary! {
                "Type" => "Annot", "Subtype" => "Widget", "FT" => "Tx",
                "T" => Object::string_literal("name"),
                "Rect" => rect([50.0, 700.0, 250.0, 720.0]),
                "P" => page_ids[0],
            });
            let first = doc.get_dictionary_mut(page_ids[0]).unwrap();
            first.set("Annots", vec![field.into()]);
            catalog.set("AcroForm", dictionary! { "Fields" => vec![field.into()] });
        }

        let catalog_id = doc.add_object(catalog);
        doc.trailer.set("Root", catalog_id);

        if let Some(t) = &self.title {
            let info = doc.add_object(dictionary! {
                "Title" => Object::string_literal(t.as_str()),
                "Author" => Object::string_literal("pdf-manager tests"),
            });
            doc.trailer.set("Info", info);
        }

        if !self.outline.is_empty() {
            let mut ids: Vec<u32> = Vec::new();
            for (title, page, parent) in &self.outline {
                let parent = parent.map(|p| ids[p]);
                let b = Bookmark::new(title.clone(), [0.0, 0.0, 0.0], 0, page_ids[*page]);
                ids.push(doc.add_bookmark(b, parent));
            }
            if let Some(outline_id) = doc.build_outline() {
                doc.get_dictionary_mut(catalog_id)
                    .unwrap()
                    .set("Outlines", outline_id);
            }
        }

        if let Some((owner, user)) = &self.encrypt {
            let state = lopdf::EncryptionState::try_from(lopdf::EncryptionVersion::V2 {
                document: &doc,
                owner_password: owner,
                user_password: user,
                key_length: 128,
                permissions: lopdf::Permissions::all(),
            })
            .unwrap();
            doc.encrypt(&state).unwrap();
        }
        doc
    }

    pub fn build(&self) -> Vec<u8> {
        let mut doc = self.build_doc();
        let mut out = Vec::new();
        doc.save_to(&mut out).unwrap();
        out
    }
}

fn rect(r: [f64; 4]) -> Object {
    Object::Array(r.iter().map(|&v| Object::Real(v)).collect())
}

// ---- Named fixtures -------------------------------------------------------

pub fn one_page() -> Vec<u8> {
    Fixture::uniform(1, A4).build()
}

pub fn many_pages(n: usize) -> Vec<u8> {
    Fixture::uniform(n, A4).build()
}

/// Portrait, landscape, different sizes, /Rotate and a CropBox.
pub fn mixed() -> Vec<u8> {
    Fixture::pages([
        PageSpec::new(A4),
        PageSpec::new(A4).landscape(),
        PageSpec::new(LETTER),
        PageSpec::new(A3),
        PageSpec::new(A4).rotate(90),
        PageSpec::new(A4).landscape().rotate(270),
        PageSpec::new(A4).crop([50.0, 50.0, 545.0, 400.0]),
        PageSpec::new(A4).rotate(-90),
    ])
    .build()
}

/// 10 pages with a two-level outline.
pub fn with_outline() -> Vec<u8> {
    Fixture::uniform(10, A4)
        .bookmark("Chapter 1", 0, None)
        .bookmark("Section 1.1", 1, Some(0))
        .bookmark("Section 1.2", 3, Some(0))
        .bookmark("Chapter 2", 5, None)
        .bookmark("Chapter 3", 8, None)
        .build()
}

/// A form field on page 1 and a link annotation on page 2.
pub fn with_form_and_annotations() -> Vec<u8> {
    let mut f = Fixture::pages([
        PageSpec::new(A4),
        PageSpec::new(A4).annotated(),
        PageSpec::new(A4),
    ]);
    f.form = true;
    f.title = Some("Form fixture".into());
    f.build()
}

/// MediaBox and Rotate inherited from the /Pages node.
pub fn inherited_attributes() -> Vec<u8> {
    let mut f = Fixture::uniform(3, A4);
    f.inherit = Some((LETTER, 90));
    f.build()
}

pub fn encrypted(user_password: &str) -> Vec<u8> {
    let mut f = Fixture::uniform(2, A4);
    f.encrypt = Some(("owner-secret".into(), user_password.into()));
    f.build()
}

/// Valid PDF with every xref offset shifted, as after a bad edit or transfer.
pub fn broken_xref() -> Vec<u8> {
    let mut bytes = Fixture::uniform(3, A4).build();
    let pos = find(&bytes, b"startxref").expect("startxref");
    // Replace the startxref value with an offset into the middle of nowhere.
    let tail = format!("startxref\n{}\n%%EOF\n", bytes.len() / 3);
    bytes.truncate(pos);
    bytes.extend_from_slice(tail.as_bytes());
    bytes
}

/// The first half of a valid file (interrupted download).
pub fn truncated() -> Vec<u8> {
    let bytes = Fixture::uniform(3, A4).build();
    bytes[..bytes.len() / 2].to_vec()
}

pub fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).rposition(|w| w == needle)
}

/// All named fixtures with their file names.
pub fn all() -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("one-page.pdf", one_page()),
        ("300-pages.pdf", many_pages(300)),
        ("mixed-sizes-rotation.pdf", mixed()),
        ("outline.pdf", with_outline()),
        ("form-annotations.pdf", with_form_and_annotations()),
        ("inherited-attributes.pdf", inherited_attributes()),
        ("encrypted-empty-password.pdf", encrypted("")),
        ("encrypted-password-secret.pdf", encrypted("secret")),
        ("broken-xref.pdf", broken_xref()),
        ("truncated.pdf", truncated()),
    ]
}
