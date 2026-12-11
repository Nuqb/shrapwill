import { describe, expect, it } from 'vitest';
import { defaults, videoDefaults } from '../../types';
import { curveNewKey, propertiesAt, writePropertiesAt } from './keyframes';

const cursor = { at: 2, tolerance: 0.02 };

describe('auto start keyframes', () => {
  it('animates an unkeyed property from the clip start when switched on', () => {
    const next = writePropertiesAt(
      defaults,
      defaults,
      { ...defaults, scale: 1.5 },
      {
        ...cursor,
        autoStart: true,
      },
    );
    expect(next.scale).toBe(defaults.scale);
    expect(next.keyframes?.scale).toEqual([
      { at: 0, value: defaults.scale, ease: 'ease' },
      { at: 2, value: 1.5 },
    ]);
    expect(next.keyframes?.x).toBeUndefined();
  });

  it('keeps plain edits when off or at the clip start', () => {
    const edit = { ...defaults, scale: 1.5 };
    expect(writePropertiesAt(defaults, defaults, edit, cursor)).toEqual({
      ...edit,
      keyframes: undefined,
    });
    const atStart = writePropertiesAt(defaults, defaults, edit, {
      at: 0,
      tolerance: 0.02,
      autoStart: true,
    });
    expect(atStart.keyframes).toBeUndefined();
    expect(atStart.scale).toBe(1.5);
  });
});

it('edits shutter curves independently and evaluates a bounded integer sample count', () => {
  const original = {
    ...defaults,
    video: {
      ...videoDefaults,
      motionBlurEnabled: true,
      motionBlur: 0.5,
      shutterPhase: -90,
      shutterSamples: 8,
    },
  };
  const edit = {
    ...original,
    video: { ...original.video, motionBlur: 1, shutterPhase: -180, shutterSamples: 17 },
  };
  const keyed = writePropertiesAt(original, original, edit, { ...cursor, autoStart: true });
  expect(keyed.video).toEqual(original.video);
  const middle = propertiesAt(keyed, 1);
  expect(middle.video).toMatchObject({ motionBlur: 0.75, shutterPhase: -135, shutterSamples: 13 });
  const revised = writePropertiesAt(
    keyed,
    middle,
    { ...middle, video: { ...middle.video!, shutterSamples: 6 } },
    { ...cursor, at: 1 },
  );
  expect(propertiesAt(revised, 1).video?.shutterSamples).toBe(6);
  expect(revised.keyframes?.motionBlur).toEqual(keyed.keyframes?.motionBlur);
  expect(revised.video).toEqual(original.video);
});

describe('curve for new keyframes', () => {
  it('starts auto start changes with the chosen curve', () => {
    const next = writePropertiesAt(
      defaults,
      defaults,
      { ...defaults, scale: 1.5 },
      { ...cursor, autoStart: true, curve: 'glide' },
    );
    expect(next.keyframes?.scale?.[0].ease).toBe('glide');
  });

  it('gives a new key and the key before it the curve, keeping curves already chosen', () => {
    const keys = {
      scale: [
        { at: 0, value: 1 },
        { at: 1, value: 2, ease: 'bounceOut' as const },
        { at: 2, value: 3 },
      ],
    };
    expect(curveNewKey(keys, 'scale', 2, 'glide').scale!.map((key) => key.ease)).toEqual([
      undefined,
      'bounceOut',
      'glide',
    ]);
    expect(curveNewKey(keys, 'scale', 1, 'glide').scale![0].ease).toBe('glide');
    expect(curveNewKey(keys, 'scale', 1, '')).toBe(keys);
  });
});
