//! API keys for cloud transcription and the AI assistant, kept in Windows Credential
//! Manager. Keys are never written to settings, projects or logs, and never sent to
//! the interface.

/// Credential Manager namespace for transcription keys, by service id.
pub(crate) const SPEECH: &str = "Shrapwill speech";

fn entry(namespace: &str, account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(namespace, account)
        .map_err(|_| "Windows Credential Manager is unavailable.".into())
}

pub(super) fn read(service: &str) -> Result<Option<String>, String> {
    read_in(SPEECH, service)
}

pub(crate) fn read_in(namespace: &str, account: &str) -> Result<Option<String>, String> {
    match entry(namespace, account)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => {
            Err("The saved API key could not be read from Windows Credential Manager.".into())
        }
    }
}

pub(super) fn exists(service: &str) -> bool {
    exists_in(SPEECH, service)
}

pub(crate) fn exists_in(namespace: &str, account: &str) -> bool {
    matches!(read_in(namespace, account), Ok(Some(_)))
}

pub(super) fn save(service: &str, key: &str) -> Result<(), String> {
    save_in(SPEECH, service, key)
}

pub(crate) fn save_in(namespace: &str, account: &str, key: &str) -> Result<(), String> {
    entry(namespace, account)?
        .set_password(key)
        .map_err(|_| "The API key could not be saved to Windows Credential Manager.".into())
}

pub(super) fn remove(service: &str) -> Result<(), String> {
    remove_in(SPEECH, service)
}

pub(crate) fn remove_in(namespace: &str, account: &str) -> Result<(), String> {
    match entry(namespace, account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("The API key could not be removed from Windows Credential Manager.".into()),
    }
}

/// Checks a pasted key's shape before it is saved.
pub(crate) fn clean(key: &str) -> Result<&str, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("Paste an API key first.".into());
    }
    if key.len() > 512 || key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(
            "That doesn't look like an API key. Check that it was copied completely.".into(),
        );
    }
    Ok(key)
}

/// Removes a key from text that might be shown, such as a service's error message.
pub(crate) fn redact(text: &str, key: &str) -> String {
    if key.len() < 6 {
        return text.into();
    }
    text.replace(key, "[API key]")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pasted_keys_are_trimmed_and_checked() {
        assert_eq!(clean("  sk-abc123\n").unwrap(), "sk-abc123");
        assert!(clean("").is_err());
        assert!(clean("two words").is_err());
    }

    #[test]
    fn keys_are_removed_from_messages() {
        assert_eq!(
            redact("Invalid key sk-secret99", "sk-secret99"),
            "Invalid key [API key]"
        );
    }
}
