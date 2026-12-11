// How each keyable property is named, coloured and shown in the keyframe
// views. Stored values keep the core's units; `factor` converts them for display.
import type { KeyedProperty } from '../../types';

export interface KeyedPropertyInfo {
  label: string;
  /** Lane and curve colour, so a property is recognisable across the timeline and inspector. */
  color: string;
  unit: string;
  /** Stored value × factor = shown value. */
  factor: number;
}

export const keyedPropertyInfo: Record<KeyedProperty, KeyedPropertyInfo> = {
  scale: { label: 'Scale', color: '#ff9b45', unit: '%', factor: 100 },
  scaleY: { label: 'Height', color: '#ffb871', unit: '%', factor: 100 },
  x: { label: 'Position X', color: '#5aa9ff', unit: '', factor: 1 },
  y: { label: 'Position Y', color: '#4fd1a5', unit: '', factor: 1 },
  anchorX: { label: 'Anchor X', color: '#63c7e8', unit: '', factor: 1 },
  anchorY: { label: 'Anchor Y', color: '#7fdccb', unit: '', factor: 1 },
  rotation: { label: 'Rotation', color: '#c58bff', unit: '°', factor: 1 },
  motionBlur: { label: 'Shutter Angle', color: '#90c4ec', unit: '°', factor: 360 },
  shutterPhase: { label: 'Shutter Phase', color: '#89d0cf', unit: '°', factor: 1 },
  shutterSamples: { label: 'Samples', color: '#b3a9e0', unit: '', factor: 1 },
  cornerRadius: { label: 'Corner radius', color: '#f28bbf', unit: '%', factor: 100 },
  opacity: { label: 'Opacity', color: '#f0d264', unit: '%', factor: 100 },
  effectSpeed: { label: 'Speed', color: '#d296ef', unit: '', factor: 1 },
  effectPower: { label: 'Strength', color: '#d296ef', unit: '', factor: 1 },
  effectGradual: { label: 'Gradual', color: '#d296ef', unit: '', factor: 1 },
  effectStrength: { label: 'Effect strength', color: '#d296ef', unit: '%', factor: 100 },
  gainDb: { label: 'Volume', color: '#55d0c8', unit: ' dB', factor: 1 },
};

/** A stored value as the keyframe views show it, rounded for labels. */
export function shownValue(property: KeyedProperty, value: number) {
  const info = keyedPropertyInfo[property];
  const shown = value * info.factor;
  return `${Math.round(shown * 10) / 10}${info.unit}`;
}
