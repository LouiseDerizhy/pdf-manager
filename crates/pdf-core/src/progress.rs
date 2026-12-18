//! Progress reporting and cooperative cancellation.
//!
//! Long operations take a `&dyn ProgressSink` and check the sink's
//! cancellation token once per page.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use crate::error::{PdfError, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Units of work finished (usually pages).
    pub done: u64,
    pub total: u64,
    /// Short machine-readable stage name, e.g. `"load"`, `"split"`, `"write"`.
    pub stage: &'static str,
    /// Index of the output currently being produced, if any.
    pub output: Option<usize>,
}

/// Receives progress updates. Implementations must be cheap: they are called per page.
pub trait ProgressSink: Send + Sync {
    fn report(&self, progress: Progress);

    /// Token checked by long operations; return a shared one to allow cancelling.
    fn cancel_token(&self) -> Option<&CancelToken> {
        None
    }

    /// Returns `Err(Cancelled)` if the user cancelled.
    fn check(&self) -> Result<()> {
        match self.cancel_token() {
            Some(t) if t.is_cancelled() => Err(PdfError::Cancelled),
            _ => Ok(()),
        }
    }
}

/// A sink that ignores progress and can never be cancelled.
#[derive(Debug, Default, Clone, Copy)]
pub struct NoProgress;

impl ProgressSink for NoProgress {
    fn report(&self, _: Progress) {}
}

/// Shared, clonable cancellation flag.
#[derive(Debug, Default, Clone)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

/// Adapter: a closure plus an optional cancel token.
pub struct FnSink<F: Fn(Progress) + Send + Sync> {
    f: F,
    token: Option<CancelToken>,
}

impl<F: Fn(Progress) + Send + Sync> FnSink<F> {
    pub fn new(f: F, token: Option<CancelToken>) -> Self {
        Self { f, token }
    }
}

impl<F: Fn(Progress) + Send + Sync> ProgressSink for FnSink<F> {
    fn report(&self, progress: Progress) {
        (self.f)(progress)
    }
    fn cancel_token(&self) -> Option<&CancelToken> {
        self.token.as_ref()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn cancel_is_shared_between_clones() {
        let t = CancelToken::new();
        let t2 = t.clone();
        assert!(!t2.is_cancelled());
        t.cancel();
        assert!(t2.is_cancelled());
    }

    #[test]
    fn sink_reports_and_checks_cancel() {
        let seen = Mutex::new(Vec::new());
        let token = CancelToken::new();
        let sink = FnSink::new(
            |p: Progress| seen.lock().unwrap().push(p.done),
            Some(token.clone()),
        );
        sink.report(Progress {
            done: 1,
            total: 2,
            stage: "split",
            output: None,
        });
        assert_eq!(sink.check(), Ok(()));
        token.cancel();
        assert_eq!(sink.check(), Err(PdfError::Cancelled));
        assert_eq!(*seen.lock().unwrap(), vec![1]);
        assert_eq!(NoProgress.check(), Ok(()));
    }
}
