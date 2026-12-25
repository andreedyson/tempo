use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::model::Data;

/// One JSON file in Application Support, replaced atomically on every change.
pub struct Store {
    path: PathBuf,
    pub data: Data,
    /// Set when the saved file couldn't be read and was put aside.
    pub problem: Option<String>,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let path = dir.join("tempo.json");
        let (data, problem) = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<Data>(&bytes) {
                Ok(mut data) => {
                    // An older Tempo can't read the new format, so keep the old file too.
                    if data.version < 2 {
                        fs::write(dir.join("tempo-v1-backup.json"), &bytes).map_err(|e| e.to_string())?;
                        data.version = 2;
                    }
                    (data, None)
                }
                Err(_) => {
                    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
                    let aside = dir.join(format!("tempo-unreadable-{stamp}.json"));
                    fs::rename(&path, &aside).map_err(|e| e.to_string())?;
                    let msg = format!("Your saved payments couldn't be read. The file was kept at {}.", aside.display());
                    (Data::default(), Some(msg))
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (Data::default(), None),
            // Never start empty over data that exists but can't be opened right now.
            Err(e) => return Err(format!("Can't open {}: {e}", path.display())),
        };
        Ok(Self { path, data, problem })
    }

    /// Apply a change and save it. If either fails, nothing changes.
    pub fn change<T>(&mut self, f: impl FnOnce(&mut Data) -> Result<T, String>) -> Result<T, String> {
        let mut next = self.data.clone();
        let out = f(&mut next)?;
        if next != self.data {
            self.save(&next).map_err(|e| format!("Couldn't save: {e}"))?;
            self.data = next;
        }
        Ok(out)
    }

    fn save(&self, data: &Data) -> std::io::Result<()> {
        let tmp = self.path.with_extension("json.tmp");
        let mut file = File::create(&tmp)?;
        file.write_all(&serde_json::to_vec_pretty(data)?)?;
        file.sync_all()?;
        fs::rename(&tmp, &self.path)
    }
}
