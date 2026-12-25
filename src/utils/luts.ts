import { LutId } from '../types/studio';

export interface LutDefinition {
  id: LutId;
  name: string;
  subtitle: string;
  swatch: [string, string, string];
  cssFilter: string;
  overlayTint: string;
  overlayBlend: GlobalCompositeOperation;
  vignetteStrength: number;
}

export const LUT_PRESETS: Record<LutId, LutDefinition> = {
  original: {
    id: 'original',
    name: 'Rec.709 Clean',
    subtitle: 'Natural camera color',
    swatch: ['#94A3B8', '#E2E8F0', '#334155'],
    cssFilter: 'contrast(1.03) saturate(1.04)',
    overlayTint: 'rgba(0,0,0,0)',
    overlayBlend: 'source-over',
    vignetteStrength: 0.18,
  },
  'teal-orange': {
    id: 'teal-orange',
    name: 'Teal & Amber',
    subtitle: 'Blockbuster cinema split-tone',
    swatch: ['#0F766E', '#F59E0B', '#0F172A'],
    cssFilter: 'contrast(1.16) saturate(1.18) brightness(0.97)',
    overlayTint: 'rgba(13, 148, 136, 0.16)',
    overlayBlend: 'soft-light',
    vignetteStrength: 0.38,
  },
  'kodak-2383': {
    id: 'kodak-2383',
    name: 'Kodak 2383 Print',
    subtitle: 'Rich analog film shadows',
    swatch: ['#B45309', '#FDE68A', '#1C1917'],
    cssFilter: 'contrast(1.2) saturate(1.12) sepia(0.18) brightness(0.98)',
    overlayTint: 'rgba(217, 119, 6, 0.12)',
    overlayBlend: 'overlay',
    vignetteStrength: 0.42,
  },
  'neon-noir': {
    id: 'neon-noir',
    name: 'Neon Noir',
    subtitle: 'Midnight electric contrast',
    swatch: ['#1D4ED8', '#06B6D4', '#090D16'],
    cssFilter: 'contrast(1.24) saturate(1.28) hue-rotate(-8deg) brightness(0.94)',
    overlayTint: 'rgba(37, 99, 235, 0.18)',
    overlayBlend: 'screen',
    vignetteStrength: 0.48,
  },
  'warm-vhs': {
    id: 'warm-vhs',
    name: 'Warm VHS 94',
    subtitle: 'Faded tape highlight roll-off',
    swatch: ['#D97706', '#FCA5A5', '#451A03'],
    cssFilter: 'contrast(0.96) saturate(1.15) sepia(0.26) brightness(1.03)',
    overlayTint: 'rgba(245, 158, 11, 0.14)',
    overlayBlend: 'soft-light',
    vignetteStrength: 0.35,
  },
  'bleach-bypass': {
    id: 'bleach-bypass',
    name: 'Bleach Bypass',
    subtitle: 'Gritty silver-halide edge',
    swatch: ['#64748B', '#E5E7EB', '#111827'],
    cssFilter: 'contrast(1.34) saturate(0.58) brightness(0.96)',
    overlayTint: 'rgba(15, 23, 42, 0.18)',
    overlayBlend: 'multiply',
    vignetteStrength: 0.45,
  },
};

export const LUT_LIST = Object.values(LUT_PRESETS);
