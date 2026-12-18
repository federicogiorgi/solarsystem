import type { ColorMode, DiscoveryStatus, DynClassGroup, TnoData } from './types';

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  shape?: 'diamond' | 'ring' | 'circle';
  filterable?: boolean;
}

export const STATUS_COLORS: Record<DiscoveryStatus, string> = {
  l2_new: '#fbbf24',       // Radiant gold — new L2 confirmed FMG discoveries
  l2_prev: '#fb923c',      // Warm coral — Giorgi 2026 L2 discoveries
  l1: '#38bdf8',           // Electric cyan — L1 verified candidates
  known: '#818cf8',        // Cool periwinkle — MPC designated TNOs
  other_search: '#c084fc', // Soft violet — other survey candidate lists
  itf_unmatched: '#5eead4',// Muted sea-teal — ITF / unconfirmed links
};

export const STATUS_LABELS: Record<DiscoveryStatus, string> = {
  l2_new: 'New L2 Confirmed (FMG)',
  l2_prev: 'Giorgi 2026 L2 (FMG)',
  l1: 'L1 Candidates (FMG)',
  known: 'Known MPC TNOs',
  other_search: 'Other Search Lists',
  itf_unmatched: 'ITF / Unmatched Links',
};

export const DYN_COLORS: Record<DynClassGroup, string> = {
  'Cold Classical': '#38bdf8',
  'Hot Classical': '#fb923c',
  Resonant: '#fbbf24',
  Detached: '#f472b6',
  Scattering: '#a78bfa',
  Unconstrained: '#f87171',
  Unclassified: '#64748b',
};

export const DATASET_COLORS: Record<string, string> = {
  NSC: '#f59e0b', // NOIRLab Source Catalog DR2 (DECam / Bok / Mosaic3)
  HSC: '#38bdf8', // Subaru HSC-SSP PDR3 Wide
  DCP: '#f43f5e', // DECaPS2 Galactic plane
};

export const DATASET_LABELS: Record<string, string> = {
  NSC: 'NSC DR2 (DECam / Bok / Mosaic3)',
  HSC: 'HSC-SSP PDR3 Wide (Subaru)',
  DCP: 'DECaPS2 (Galactic Plane)',
};

function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgb01ToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function lerpStops(t: number, stops: Array<[number, [number, number, number]]>): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const f = (clamped - t0) / Math.max(1e-6, t1 - t0);
      return [
        c0[0] + (c1[0] - c0[0]) * f,
        c0[1] + (c1[1] - c0[1]) * f,
        c0[2] + (c1[2] - c0[2]) * f,
      ];
    }
  }
  return stops[stops.length - 1][1];
}

// Perceptual magma/solar-flare ramp for H_V (bright/large objects = warm white/gold, faint = deep indigo)
const H_STOPS: Array<[number, [number, number, number]]> = [
  [0.0, [1.0, 0.96, 0.78]],   // H <= 3 (brightest / dwarf-scale)
  [0.25, [0.99, 0.75, 0.24]], // H ~ 5
  [0.52, [0.94, 0.38, 0.42]], // H ~ 6.8
  [0.78, [0.58, 0.34, 0.85]], // H ~ 8.5
  [1.0, [0.27, 0.44, 0.76]],  // H >= 10
];

// Surface color (g - r) ramp: neutral/blue icy -> moderately red -> ultra-red tholins
const GR_STOPS: Array<[number, [number, number, number]]> = [
  [0.0, [0.46, 0.78, 0.98]],  // g-r <= 0.45 (neutral/blue)
  [0.35, [0.88, 0.86, 0.75]], // g-r ~ 0.65 (solar-ish / warm grey)
  [0.7, [0.97, 0.57, 0.28]],  // g-r ~ 0.85 (red)
  [1.0, [0.93, 0.25, 0.27]],  // g-r >= 1.05 (ultra-red)
];

const UNMEASURED_RGB: [number, number, number] = [0.28, 0.33, 0.43];

export function getTnoColorRgb(tno: TnoData, mode: ColorMode): [number, number, number] {
  switch (mode) {
    case 'status':
      return hexToRgb01(STATUS_COLORS[tno.st] ?? '#94a3b8');
    case 'dynClass':
      return hexToRgb01(DYN_COLORS[tno.dg] ?? '#64748b');
    case 'dataset':
      return hexToRgb01(DATASET_COLORS[tno.ds] ?? '#94a3b8');
    case 'H': {
      const h = tno.H ?? 8.0;
      // Map H in [3.0, 10.0] -> [0, 1]
      const t = (h - 3.0) / 7.0;
      return lerpStops(t, H_STOPS);
    }
    case 'colorGR': {
      if (tno.gr === undefined) return UNMEASURED_RGB;
      const t = (tno.gr - 0.42) / 0.68;
      return lerpStops(t, GR_STOPS);
    }
  }
}

export function getTnoColorHex(tno: TnoData, mode: ColorMode): string {
  const [r, g, b] = getTnoColorRgb(tno, mode);
  return rgb01ToHex(r, g, b);
}

export function getLegendItems(mode: ColorMode): LegendItem[] {
  switch (mode) {
    case 'status':
      return [
        { key: 'l2_new', label: STATUS_LABELS.l2_new, color: STATUS_COLORS.l2_new, shape: 'diamond', filterable: true },
        { key: 'l2_prev', label: STATUS_LABELS.l2_prev, color: STATUS_COLORS.l2_prev, shape: 'diamond', filterable: true },
        { key: 'l1', label: STATUS_LABELS.l1, color: STATUS_COLORS.l1, shape: 'ring', filterable: true },
        { key: 'known', label: STATUS_LABELS.known, color: STATUS_COLORS.known, shape: 'circle', filterable: true },
        { key: 'other_search', label: STATUS_LABELS.other_search, color: STATUS_COLORS.other_search, shape: 'circle', filterable: true },
        { key: 'itf_unmatched', label: STATUS_LABELS.itf_unmatched, color: STATUS_COLORS.itf_unmatched, shape: 'circle', filterable: true },
      ];
    case 'dynClass':
      return (Object.keys(DYN_COLORS) as DynClassGroup[]).map((k) => ({
        key: k,
        label: k,
        color: DYN_COLORS[k],
        shape: 'circle',
        filterable: true,
      }));
    case 'dataset':
      return ['NSC', 'HSC', 'DCP'].map((k) => ({
        key: k,
        label: DATASET_LABELS[k],
        color: DATASET_COLORS[k],
        shape: 'circle',
        filterable: true,
      }));
    case 'H':
      return [
        { key: 'h_bright', label: 'H ≤ 4.5 (Dwarf-scale, >400 km)', color: '#fef3c7' },
        { key: 'h_mid1', label: 'H ≈ 6.0 (Large TNO, ~200–300 km)', color: '#fbbf24' },
        { key: 'h_mid2', label: 'H ≈ 7.5 (Mid TNO, ~100–160 km)', color: '#f0606b' },
        { key: 'h_faint', label: 'H ≥ 9.0 (Small TNO, <80 km)', color: '#4c70c2' },
      ];
    case 'colorGR':
      return [
        { key: 'gr_blue', label: 'g − r < 0.55 (Neutral / Icy)', color: '#75c7fa' },
        { key: 'gr_med', label: 'g − r ≈ 0.70 (Moderately Red)', color: '#e0dbbf' },
        { key: 'gr_red', label: 'g − r ≈ 0.88 (Red)', color: '#f79147' },
        { key: 'gr_ured', label: 'g − r > 1.00 (Ultra-Red)', color: '#ed4045' },
        { key: 'gr_none', label: 'No color photometry', color: '#475569' },
      ];
  }
}
