/** What Ctrl + mouse wheel zoom keeps in place on the timeline. */
export type ZoomAnchor = 'playhead' | 'pointer';
export const zoomAnchorStorageKey = 'shrapwill-timeline-zoom-anchor-v1';

export function readZoomAnchor(): ZoomAnchor {
  try {
    return localStorage.getItem(zoomAnchorStorageKey) === 'pointer' ? 'pointer' : 'playhead';
  } catch {
    return 'playhead';
  }
}

export function saveZoomAnchor(anchor: ZoomAnchor) {
  localStorage.setItem(zoomAnchorStorageKey, anchor);
}
