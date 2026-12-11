import { useEffect, useState } from 'react';
import { previewShapeMask } from '../../services/desktop/shapeMask';
import type { ClipMask, Properties, RenderPlan } from '../../types';

export function useDraftMask(
  plan: RenderPlan | null,
  clipId: string | undefined,
  draft: Properties | null,
) {
  const [result, setResult] = useState<{ clipId: string; mask: ClipMask }>();
  const clip =
    draft?.shapeMask && !draft.mask ? plan?.clips.find((rc) => rc.clip.id === clipId) : undefined;
  useEffect(() => {
    if (!clip || !plan || !draft) {
      setResult(undefined);
      return;
    }
    let current = true;
    void previewShapeMask(draft, [clip.width, clip.height], [plan.width, plan.height])
      .then((mask) => {
        if (current) setResult({ clipId: clip.clip.id, mask });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [clip, draft, plan]);
  if (!clip) return;
  return result?.clipId === clip.clip.id ? result.mask : clip.clip.props.mask;
}
