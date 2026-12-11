const imported = /^[a-z]+_(.+_[0-9a-f]{8}|(?:lut|text)_[0-9a-f]{16})$/;

/**
 * Imported assets are named by a prefix and a content hash. Older versions and the local
 * content library use another prefix for the same asset; this returns today's form.
 */
export const currentIdentifier = (id: string) => id.replace(imported, 'fx_$1');
