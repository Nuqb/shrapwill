import { describe, expect, it } from 'vitest';
import presets from './features/library/catalog/animation-presets.json';
import {
  keyframeAnimationCategories,
  motionAnimationCategories,
} from './features/preview/animationCategories';

const names = (scene: string) => presets.filter((p) => p.scene === scene).map((p) => p.name);

describe('animationCategories', () => {
  it('groups every motion preset into a category', () => {
    for (const scene of ['animation_scene_in', 'animation_scene_out'] as const) {
      const items = names(scene);
      const groups = motionAnimationCategories(items);
      expect(groups.flatMap((group) => group.names).sort()).toEqual([...items].sort());
    }
  });

  it('orders motion categories predictably', () => {
    expect(motionAnimationCategories(names('animation_scene_in')).map((group) => group.name)).toEqual([
      'Fade',
      'Zoom',
      'Bounce',
      'Rotate',
      'Move',
      'Stretch',
    ]);
  });

  it('groups every keyframe preset', () => {
    const items = names('keyframe');
    expect(keyframeAnimationCategories(items).flatMap((group) => group.names).sort()).toEqual(
      [...items].sort(),
    );
  });
});
