//! Whether a file's drive reads scattered positions cheaply.
use std::{collections::HashMap, path::Path, sync::Mutex};

/// True when the drive holding `path` reports no seek penalty, as SSDs do.
/// Spinning disks, and USB or network drives that do not answer, count as
/// seeking drives, where parallel readers of one file slow each other down.
pub fn solid_state(path: &Path) -> bool {
    static KNOWN: Mutex<Option<HashMap<String, bool>>> = Mutex::new(None);
    let Some(volume) = volume(path) else {
        return false;
    };
    let known = |cache: &mut Option<HashMap<String, bool>>| {
        cache.get_or_insert_with(HashMap::new).get(&volume).copied()
    };
    if let Some(answer) = known(&mut KNOWN.lock().unwrap()) {
        return answer;
    }
    let answer = no_seek_penalty(&volume).unwrap_or(false);
    KNOWN
        .lock()
        .unwrap()
        .get_or_insert_with(HashMap::new)
        .insert(volume, answer);
    answer
}

/// The drive letter of a local path, such as `G:`.
#[cfg(windows)]
fn volume(path: &Path) -> Option<String> {
    let path = super::clean_path(path);
    let text = path.to_str()?;
    let letter = text.chars().next().filter(char::is_ascii_alphabetic)?;
    (text.get(1..2) == Some(":")).then(|| format!("{}:", letter.to_ascii_uppercase()))
}
#[cfg(not(windows))]
fn volume(_path: &Path) -> Option<String> {
    Some(String::new())
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    extern "system" {
        pub fn CreateFileW(
            name: *const u16,
            access: u32,
            share: u32,
            security: *mut c_void,
            disposition: u32,
            flags: u32,
            template: *mut c_void,
        ) -> *mut c_void;
        pub fn DeviceIoControl(
            device: *mut c_void,
            code: u32,
            input: *const c_void,
            input_size: u32,
            output: *mut c_void,
            output_size: u32,
            returned: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        pub fn CloseHandle(handle: *mut c_void) -> i32;
    }
    /// DEVICE_SEEK_PENALTY_DESCRIPTOR.
    #[repr(C)]
    #[derive(Default)]
    pub struct SeekPenalty {
        pub version: u32,
        pub size: u32,
        pub incurs_seek_penalty: u8,
    }
}

/// Asks the storage driver for the drive's seek penalty; `None` when the
/// drive does not report one.
#[cfg(windows)]
fn no_seek_penalty(volume: &str) -> Option<bool> {
    use std::ptr::null_mut;
    use windows::*;
    const SHARE_READ_WRITE: u32 = 3;
    const OPEN_EXISTING: u32 = 3;
    const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
    // STORAGE_PROPERTY_QUERY for StorageDeviceSeekPenaltyProperty, standard query.
    const QUERY: [u32; 3] = [7, 0, 0];
    let name: Vec<u16> = format!(r"\\.\{volume}")
        .encode_utf16()
        .chain(Some(0))
        .collect();
    // Opening with no access rights is enough for this query and needs no elevation.
    let device = unsafe {
        CreateFileW(
            name.as_ptr(),
            0,
            SHARE_READ_WRITE,
            null_mut(),
            OPEN_EXISTING,
            0,
            null_mut(),
        )
    };
    if device as isize == -1 {
        return None;
    }
    let mut answer = SeekPenalty::default();
    let mut returned = 0u32;
    let ok = unsafe {
        DeviceIoControl(
            device,
            IOCTL_STORAGE_QUERY_PROPERTY,
            QUERY.as_ptr().cast(),
            std::mem::size_of_val(&QUERY) as u32,
            (&mut answer as *mut SeekPenalty).cast(),
            std::mem::size_of::<SeekPenalty>() as u32,
            &mut returned,
            null_mut(),
        )
    };
    unsafe { CloseHandle(device) };
    let complete = returned as usize > std::mem::offset_of!(SeekPenalty, incurs_seek_penalty);
    (ok != 0 && complete).then_some(answer.incurs_seek_penalty == 0)
}
#[cfg(not(windows))]
fn no_seek_penalty(_volume: &str) -> Option<bool> {
    Some(true)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn reads_drive_letters_and_skips_other_paths() {
        assert_eq!(volume(Path::new(r"g:\clips\a.mp4")).as_deref(), Some("G:"));
        assert_eq!(volume(Path::new(r"\\?\C:\a.mp4")).as_deref(), Some("C:"));
        assert_eq!(volume(Path::new(r"\\server\share\a.mp4")), None);
        assert!(!solid_state(Path::new(r"\\server\share\a.mp4")));
    }
}
