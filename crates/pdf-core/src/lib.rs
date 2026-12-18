//! `pdf-core`: all PDF logic for PDF Manager.
//!
//! Works on bytes (`&[u8]`), never on paths, so the same code runs on
//! desktop and on Android (where files arrive as content URIs).
