//! Running jobs and their cancel tokens.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use pdf_core::CancelToken;

#[derive(Default)]
pub struct Jobs {
    next: AtomicU32,
    running: Mutex<HashMap<u32, CancelToken>>,
}

/// Removes the job from the registry when dropped.
pub struct JobGuard<'a> {
    jobs: &'a Jobs,
    pub id: u32,
    pub token: CancelToken,
}

impl Jobs {
    pub fn start(&self) -> JobGuard<'_> {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let token = CancelToken::new();
        self.running
            .lock()
            .expect("jobs lock")
            .insert(id, token.clone());
        JobGuard {
            jobs: self,
            id,
            token,
        }
    }

    pub fn cancel(&self, id: u32) -> bool {
        match self.running.lock().expect("jobs lock").get(&id) {
            Some(t) => {
                t.cancel();
                true
            }
            None => false,
        }
    }
}

impl Drop for JobGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut m) = self.jobs.running.lock() {
            m.remove(&self.id);
        }
    }
}
