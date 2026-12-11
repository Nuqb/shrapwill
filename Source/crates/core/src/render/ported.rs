pub(super) fn shader(kind: &str) -> Option<crate::transition_sources::Recipe> {
    crate::transition_sources::source(kind)
        .filter(|entry| crate::transition_sources::runnable(entry))
}
