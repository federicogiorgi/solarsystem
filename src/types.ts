// Evidence level and identification of a catalogue object, in the terms of the paper:
// l2_n / l2_t / l2_o are the 126 objects confirmed in independent archives (L2), by report
// class (N: reported nowhere before; T: first orbit of reported isolated tracklets;
// O: also in a candidate list of another search); paper1 are the candidates of Giorgi (2026).
export type DiscoveryStatus =
  | 'l2_n'
  | 'l2_t'
  | 'l2_o'
  | 'paper1'
  | 'l1'
  | 'known'
  | 'other_search'
  | 'itf_unmatched';

export type DynClassGroup =
  | 'Cold Classical'
  | 'Hot Classical'
  | 'Resonant'
  | 'Detached'
  | 'Scattering'
  | 'Unconstrained'
  | 'Unclassified';

export type ColorMode = 'status' | 'dynClass' | 'dataset' | 'H' | 'colorGR';
export type ScaleMode = 'linear' | 'compressed';
export type PlotMode = 'ae' | 'ai' | 'aq' | 'aH';

export interface SunData {
  id: string;
  name: string;
  radiusKm: number;
  spectralType: string;
  description: string;
}

export interface PlanetRingData {
  inner: number;
  outer: number;
  color: string;
  opacity: number;
}

export interface PlanetData {
  id: string;
  name: string;
  type: 'terrestrial' | 'gas_giant' | 'ice_giant';
  color: string;
  orbitColor: string;
  radiusKm: number;
  massEarth: number;
  periodYr: number;
  axialTiltDeg: number;
  poleRaDeg?: number;
  poleDecDeg?: number;
  moons: number;
  rings?: PlanetRingData;
  a: number;
  aDot: number;
  e: number;
  eDot: number;
  i: number;
  iDot: number;
  L: number;
  LDot: number;
  wBar: number;
  wBarDot: number;
  node: number;
  nodeDot: number;
  b?: number;
  c?: number;
  s?: number;
  f?: number;
  description: string;
}

export interface PlanetsPayload {
  epochMjd: number;
  reference: string;
  sun: SunData;
  planets: PlanetData[];
}

export interface SatelliteData {
  id: string;
  name: string;
  designation: string;
  planetId: string;
  group: string;
  rounded: boolean;
  retrograde: boolean;
  radiusKm: number;
  discovered: number | null;
  discoverer: string;
  color: string;
  orbitColor: string;
  description: string;
  aKm: number;
  e: number;
  i: number;
  node: number;
  argp: number;
  M0: number;
  periodDays: number;
  inclEqDeg: number;
}

export interface SatellitesPayload {
  epochMjd: number;
  reference: string;
  satellites: SatelliteData[];
}

export interface DwarfData {
  id: string;
  name: string;
  designation: string;
  iau: boolean;
  dynClass: string;
  diameterKm: number;
  moons: number;
  discovered: number;
  H: number | null;
  color: string;
  orbitColor: string;
  oblate?: boolean;
  catalogueMatch?: string | null;
  description: string;
  a: number;
  e: number;
  i: number;
  node: number;
  argp: number;
  M0: number;
  q: number;
  Q: number;
  periodYr: number;
  jplEpochJd: number;
}

export interface DwarfsPayload {
  epochMjd: number;
  reference: string;
  dwarfs: DwarfData[];
}

export interface TnoData {
  id: string;
  lbl: string;
  st: DiscoveryStatus;
  ds: 'NSC' | 'HSC' | 'DCP' | string;
  cat: string;
  dg: DynClassGroup;
  ok: boolean;
  a: number;
  e: number;
  i: number;
  om: number;
  w: number;
  M0: number;
  q: number;
  Q: number;
  fmg?: string;
  mpc?: string;
  ev?: string;
  dyn?: string;
  dynNote?: string;
  rc?: string;
  reg?: string;
  dsAll?: string[];
  regAll?: string[];
  altIds?: string[];
  aliases?: string[];
  osId?: string;
  itf?: string;
  ob?: string;
  H?: number;
  He?: number;
  mr?: number;
  ae?: number;
  ee?: number;
  ie?: number;
  qe?: number;
  nd?: number;
  nn?: number;
  ns?: number;
  arc?: number;
  rms?: number;
  gr?: number;
  ri?: number;
  rz?: number;
  D?: number;
  D16?: number;
  D84?: number;
  arch?: string;
  p400?: number;
  dw?: string;
  // Model estimate of the total rare-earth mass in kg: median, 16th and 84th percentile
  reeM?: [number, number, number];
  reeB?: string;
  comp?: SurfaceComposition;
  note?: string;
}

// Counts of the catalogue as the paper gives them (abstract, Tables 2 and 3).
export interface PaperCounts {
  entries: number;
  distinctObjects: number;
  entriesWithoutOrbit: number;
  designated: number;
  otherLists: number;
  tracklets: number;
  unmatched: number;
  paper1Candidates: number;
  l2: number;
  l2New: number;
  l2Tracklets: number;
  l2OtherLists: number;
  l1: number;
}

export interface TnoCatalogueMeta {
  catalogueVersion: string;
  frozenDate: string;
  epochMjd: number;
  totalEntries: number;
  distinctWithOrbits: number;
  auditFailedCount: number;
  statusCounts: Record<string, number>;
  paper: PaperCounts;
  ree: { pContains: number; ppm: number; ppm16: number; ppm84: number };
  compElements?: string[];
  source: string;
}

export interface TnosPayload {
  meta: TnoCatalogueMeta;
  tnos: TnoData[];
}

export type SelectableBody =
  | { kind: 'sun'; data: SunData }
  | { kind: 'planet'; data: PlanetData }
  | { kind: 'satellite'; data: SatelliteData }
  | { kind: 'dwarf'; data: DwarfData }
  | { kind: 'tno'; data: TnoData; index: number };

export interface FilterState {
  colorMode: ColorMode;
  includeAuditFailed: boolean;
  hiddenStatuses: Set<string>;
  hiddenDynClasses: Set<string>;
  hiddenDatasets: Set<string>;
  aMin: number;
  aMax: number;
  qMin: number;
  qMax: number;
  iMin: number;
  iMax: number;
  hMax: number;
  retrogradeOnly: boolean;
}

export interface LayerState {
  planets: boolean;
  planetOrbits: boolean;
  satellites: boolean;
  dwarfs: boolean;
  dwarfOrbits: boolean;
  tnos: boolean;
  l2Orbits: boolean;
  grid: boolean;
  labels: boolean;
}

// Each triple is mean, 16th and 84th percentile, in per cent by mass
export interface SurfaceComposition {
  basis: 'colour' | 'dynamical_class';
  types: [number, number, number]; // probability of the Bowl, Double-dip and Cliff types
  mix: [number, number, number][]; // silicates, organics, ices
  el: [number, number, number][]; // order of TnoCatalogueMeta.compElements
  colours?: string[];
  odd?: number;
}
