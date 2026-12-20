import type { PlanetData, SatelliteData } from './types';

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const EPS_J2000_RAD = 23.43929111111111 * DEG2RAD;
export const MJD_J2000 = 51544.5; // 2000-01-01 12:00 TDB (JD 2451545.0)
export const MJD_TODAY = 61392.0; // 2026-12-18 00:00 UTC

// Gaussian gravitational constant squared (AU^3 / day^2)
const K_GAUSS = 0.01720209895;
export const MU_HELIO = K_GAUSS * K_GAUSS;
export const MU_BARY = MU_HELIO * 1.001342;
const AU_KM = 149597870.7;
const SEC_PER_DAY = 86400;

export interface OrbitalState {
  /** Three.js scene coordinates in AU (X = Vernal Equinox, Y = Ecliptic North, Z = -Ecliptic Y) */
  x: number;
  y: number;
  z: number;
  /** Heliocentric / barycentric distance in AU */
  r: number;
  /** Orbital speed in km/s */
  speedKmS: number;
  /** True anomaly in degrees [0, 360) */
  nuDeg: number;
  /** Ecliptic longitude in degrees [0, 360) */
  lonDeg: number;
  /** Ecliptic latitude in degrees [-90, 90] */
  latDeg: number;
}

/** Precomputed perifocal basis vectors in Three.js coordinates for fast per-frame TNO evaluation */
export interface OrbitCache {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  /** Mean motion in radians per day */
  nRadDay: number;
  /** Mean anomaly at J2000 in radians */
  M0Rad: number;
  /** Semimajor axis (AU) */
  a: number;
  /** Eccentricity */
  e: number;
  /** a * sqrt(1 - e^2) */
  bSemi: number;
}

/** Solve Kepler's equation E - e*sin(E) = M for eccentric anomaly E (radians) */
export function solveKepler(M: number, e: number): number {
  // Normalize M to [-PI, PI]
  let m = M % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI;
  if (m < -Math.PI) m += 2 * Math.PI;

  // Smart initial guess (handles very high eccentricities e -> 0.998 cleanly)
  let E = e < 0.8 ? m + e * Math.sin(m) : m < 0 ? -Math.PI : Math.PI;
  if (e >= 0.8) {
    E = m + 0.85 * e * (m >= 0 ? 1 : -1);
  }

  for (let iter = 0; iter < 12; iter++) {
    const sE = Math.sin(E);
    const cE = Math.cos(E);
    const f = E - e * sE - m;
    const fp = 1 - e * cE;
    // Halley's method step for cubic convergence even near e = 0.99
    const fpp = e * sE;
    const dE = f / (fp - (0.5 * f * fpp) / fp);
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  return E;
}

/** Build fast reusable perifocal cache in Three.js Y-up coordinates */
export function buildOrbitCache(
  a: number,
  e: number,
  iDeg: number,
  nodeDeg: number,
  argpDeg: number,
  M0Deg: number,
  barycentric = true
): OrbitCache {
  const inc = iDeg * DEG2RAD;
  const om = nodeDeg * DEG2RAD;
  const w = argpDeg * DEG2RAD;
  const cO = Math.cos(om);
  const sO = Math.sin(om);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);
  const cw = Math.cos(w);
  const sw = Math.sin(w);

  // Ecliptic J2000 basis vectors P and Q
  const pEclX = cO * cw - sO * sw * ci;
  const pEclY = sO * cw + cO * sw * ci;
  const pEclZ = sw * si;

  const qEclX = -cO * sw - sO * cw * ci;
  const qEclY = -sO * sw + cO * cw * ci;
  const qEclZ = cw * si;

  const mu = barycentric ? MU_BARY : MU_HELIO;
  return {
    // Map Ecliptic (X, Y, Z) -> Three.js (X, Z, -Y)
    px: pEclX,
    py: pEclZ,
    pz: -pEclY,
    qx: qEclX,
    qy: qEclZ,
    qz: -qEclY,
    nRadDay: Math.sqrt(mu / (a * a * a)),
    M0Rad: M0Deg * DEG2RAD,
    a,
    e,
    bSemi: a * Math.sqrt(Math.max(0, 1 - e * e)),
  };
}

/** Fast position-only evaluation into pre-allocated [x, y, z] buffer (linear AU, Three.js coords) */
export function evaluateCachePosition(
  cache: OrbitCache,
  dtDays: number,
  out: [number, number, number]
): void {
  const M = cache.M0Rad + cache.nRadDay * dtDays;
  const E = solveKepler(M, cache.e);
  const xOrb = cache.a * (Math.cos(E) - cache.e);
  const yOrb = cache.bSemi * Math.sin(E);
  out[0] = xOrb * cache.px + yOrb * cache.qx;
  out[1] = xOrb * cache.py + yOrb * cache.qy;
  out[2] = xOrb * cache.pz + yOrb * cache.qz;
}

/** Full kinematic state from an OrbitCache */
export function evaluateCacheState(cache: OrbitCache, dtDays: number, barycentric = true): OrbitalState {
  const M = cache.M0Rad + cache.nRadDay * dtDays;
  const E = solveKepler(M, cache.e);
  const cE = Math.cos(E);
  const sE = Math.sin(E);
  const xOrb = cache.a * (cE - cache.e);
  const yOrb = cache.bSemi * sE;

  const x = xOrb * cache.px + yOrb * cache.qx;
  const y = xOrb * cache.py + yOrb * cache.qy;
  const z = xOrb * cache.pz + yOrb * cache.qz;
  const r = Math.hypot(x, y, z);

  const mu = barycentric ? MU_BARY : MU_HELIO;
  // Vis-viva equation (AU/day -> km/s)
  const vAuDay = Math.sqrt(Math.max(0, mu * (2 / Math.max(r, 1e-6) - 1 / cache.a)));
  const speedKmS = (vAuDay * AU_KM) / SEC_PER_DAY;

  const nu = Math.atan2(yOrb, xOrb);
  const nuDeg = ((nu * RAD2DEG) % 360 + 360) % 360;

  // Back to ecliptic (eclX = x, eclY = -z, eclZ = y)
  const lonDeg = ((Math.atan2(-z, x) * RAD2DEG) % 360 + 360) % 360;
  const latDeg = Math.asin(Math.max(-1, Math.min(1, y / Math.max(r, 1e-9)))) * RAD2DEG;

  return { x, y, z, r, speedKmS, nuDeg, lonDeg, latDeg };
}

/** High-precision planet state using Standish (1992) / JPL SSD Table 1 secular elements */
export function evaluatePlanetState(p: PlanetData, mjd: number): OrbitalState {
  const T = (mjd - MJD_J2000) / 36525.0;
  const a = p.a + p.aDot * T;
  const e = p.e + p.eDot * T;
  const inc = (p.i + p.iDot * T) * DEG2RAD;
  const node = (p.node + p.nodeDot * T) * DEG2RAD;
  const wBar = (p.wBar + p.wBarDot * T) * DEG2RAD;
  const w = wBar - node;

  let Ldeg = p.L + p.LDot * T;
  let Mdeg = Ldeg - (p.wBar + p.wBarDot * T);
  if (p.b !== undefined && p.c !== undefined && p.s !== undefined && p.f !== undefined) {
    const fT = p.f * T * DEG2RAD;
    Mdeg += p.b * T * T + p.c * Math.cos(fT) + p.s * Math.sin(fT);
  }

  const E = solveKepler(Mdeg * DEG2RAD, e);
  const xOrb = a * (Math.cos(E) - e);
  const yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);

  const cO = Math.cos(node);
  const sO = Math.sin(node);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);
  const cw = Math.cos(w);
  const sw = Math.sin(w);

  const eclX = (cO * cw - sO * sw * ci) * xOrb + (-cO * sw - sO * cw * ci) * yOrb;
  const eclY = (sO * cw + cO * sw * ci) * xOrb + (-sO * sw + cO * cw * ci) * yOrb;
  const eclZ = sw * si * xOrb + cw * si * yOrb;

  const x = eclX;
  const y = eclZ;
  const z = -eclY;
  const r = Math.hypot(x, y, z);

  const vAuDay = Math.sqrt(Math.max(0, MU_HELIO * (2 / Math.max(r, 1e-6) - 1 / a)));
  const speedKmS = (vAuDay * AU_KM) / SEC_PER_DAY;
  const nuDeg = ((Math.atan2(yOrb, xOrb) * RAD2DEG) % 360 + 360) % 360;
  const lonDeg = ((Math.atan2(eclY, eclX) * RAD2DEG) % 360 + 360) % 360;
  const latDeg = Math.asin(Math.max(-1, Math.min(1, eclZ / Math.max(r, 1e-9)))) * RAD2DEG;

  return { x, y, z, r, speedKmS, nuDeg, lonDeg, latDeg };
}

/**
 * Smooth monotonic radial mapping from physical AU to visual scene units.
 *   blend = 0 -> Linear AU (1 unit = 1 AU)
 *   blend = 1 -> Compressed Log View: R(r) = 24 * ln(1 + r / 1.4)
 *     Mercury (0.39 AU) -> 5.9, Earth (1 AU) -> 12.9, Jupiter (5.2 AU) -> 37.2,
 *     Neptune (30.1 AU) -> 74.7, Kuiper Belt (45 AU) -> 84.0, Sedna (500 AU) -> 141.1,
 *     FMG1089 aphelion (2800 AU) -> 182.5.
 */
export function mapRadius(rAu: number, compressedBlend: number): number {
  if (compressedBlend <= 0.0001 || rAu <= 1e-9) return rAu;
  const rLog = 24.0 * Math.log(1.0 + rAu / 1.4);
  if (compressedBlend >= 0.9999) return rLog;
  return rAu + (rLog - rAu) * compressedBlend;
}

/** Map a linear AU Three.js vector into scaled scene space */
export function mapVector3(
  x: number,
  y: number,
  z: number,
  compressedBlend: number,
  out: [number, number, number]
): void {
  if (compressedBlend <= 0.0001) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return;
  }
  const r = Math.hypot(x, y, z);
  if (r < 1e-9) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return;
  }
  const scale = mapRadius(r, compressedBlend) / r;
  out[0] = x * scale;
  out[1] = y * scale;
  out[2] = z * scale;
}

/** Sample closed orbit curve vertices (Float32Array of length (segments+1)*3) */
export function sampleOrbitPositions(
  cache: OrbitCache,
  segments: number,
  compressedBlend: number,
  target?: Float32Array
): Float32Array {
  const arr = target ?? new Float32Array((segments + 1) * 3);
  const tmp: [number, number, number] = [0, 0, 0];
  for (let k = 0; k <= segments; k++) {
    const E = (k / segments) * 2 * Math.PI;
    const xOrb = cache.a * (Math.cos(E) - cache.e);
    const yOrb = cache.bSemi * Math.sin(E);
    const lx = xOrb * cache.px + yOrb * cache.qx;
    const ly = xOrb * cache.py + yOrb * cache.qy;
    const lz = xOrb * cache.pz + yOrb * cache.qz;
    mapVector3(lx, ly, lz, compressedBlend, tmp);
    const idx = k * 3;
    arr[idx] = tmp[0];
    arr[idx + 1] = tmp[1];
    arr[idx + 2] = tmp[2];
  }
  return arr;
}

/** Convert J2000 ICRF equatorial (RA, Dec in deg) to a unit vector in Three.js Y-up Ecliptic coordinates */
export function equatorialToEclipticThree(raDeg: number, decDeg: number): [number, number, number] {
  const ra = raDeg * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const xe = Math.cos(dec) * Math.cos(ra);
  const ye = Math.cos(dec) * Math.sin(ra);
  const ze = Math.sin(dec);
  const c = Math.cos(EPS_J2000_RAD);
  const s = Math.sin(EPS_J2000_RAD);
  const eclX = xe;
  const eclY = ye * c + ze * s;
  const eclZ = -ye * s + ze * c;
  // Map Ecliptic (X, Y, Z) -> Three.js (X, Z, -Y)
  return [eclX, eclZ, -eclY];
}

export interface SatelliteOrbitCache {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  /** Mean motion in radians per day */
  nRadDay: number;
  /** Mean anomaly at epochMjd in radians */
  M0Rad: number;
  /** Semimajor axis in km */
  aKm: number;
  /** Eccentricity */
  e: number;
  /** aKm * sqrt(1 - e^2) */
  bSemiKm: number;
  /** Epoch MJD of M0 */
  epochMjd: number;
  /** Effective planet GM in km^3 / s^2 consistent with (aKm, periodDays) */
  gmEffKm3S2: number;
}

export interface SatelliteState {
  /** Planet-centric Three.js vector in km (Y = Ecliptic North) */
  xKm: number;
  yKm: number;
  zKm: number;
  /** Planet-centric distance in km */
  rKm: number;
  /** Planet-centric distance in parent planet radii */
  rPlanetRadii: number;
  /** Planet-centric orbital speed in km/s */
  speedKmS: number;
  /** True anomaly in degrees [0, 360) */
  nuDeg: number;
}

/** Build reusable J2000 Ecliptic perifocal cache for a planetary natural satellite */
export function buildSatelliteOrbitCache(sat: SatelliteData, epochMjd: number): SatelliteOrbitCache {
  const inc = sat.i * DEG2RAD;
  const om = sat.node * DEG2RAD;
  const w = sat.argp * DEG2RAD;
  const cO = Math.cos(om);
  const sO = Math.sin(om);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);
  const cw = Math.cos(w);
  const sw = Math.sin(w);

  const pEclX = cO * cw - sO * sw * ci;
  const pEclY = sO * cw + cO * sw * ci;
  const pEclZ = sw * si;

  const qEclX = -cO * sw - sO * cw * ci;
  const qEclY = -sO * sw + cO * cw * ci;
  const qEclZ = cw * si;

  const nRadDay = (2 * Math.PI) / sat.periodDays;
  const nRadSec = nRadDay / SEC_PER_DAY;
  const gmEffKm3S2 = nRadSec * nRadSec * sat.aKm * sat.aKm * sat.aKm;

  return {
    px: pEclX,
    py: pEclZ,
    pz: -pEclY,
    qx: qEclX,
    qy: qEclZ,
    qz: -qEclY,
    nRadDay,
    M0Rad: sat.M0 * DEG2RAD,
    aKm: sat.aKm,
    e: sat.e,
    bSemiKm: sat.aKm * Math.sqrt(Math.max(0, 1 - sat.e * sat.e)),
    epochMjd,
    gmEffKm3S2,
  };
}

/** Evaluate planet-centric kinematic state of a natural satellite at mjd */
export function evaluateSatelliteState(
  cache: SatelliteOrbitCache,
  mjd: number,
  parentRadiusKm: number
): SatelliteState {
  const dtDays = mjd - cache.epochMjd;
  const M = cache.M0Rad + cache.nRadDay * dtDays;
  const E = solveKepler(M, cache.e);
  const xOrb = cache.aKm * (Math.cos(E) - cache.e);
  const yOrb = cache.bSemiKm * Math.sin(E);

  const xKm = xOrb * cache.px + yOrb * cache.qx;
  const yKm = xOrb * cache.py + yOrb * cache.qy;
  const zKm = xOrb * cache.pz + yOrb * cache.qz;
  const rKm = Math.hypot(xKm, yKm, zKm);
  const speedKmS = Math.sqrt(Math.max(0, cache.gmEffKm3S2 * (2 / Math.max(rKm, 1) - 1 / cache.aKm)));
  const nuDeg = ((Math.atan2(yOrb, xOrb) * RAD2DEG) % 360 + 360) % 360;

  return {
    xKm,
    yKm,
    zKm,
    rKm,
    rPlanetRadii: rKm / Math.max(1, parentRadiusKm),
    speedKmS,
    nuDeg,
  };
}

/** Convert Julian-year decimal (e.g., 2026.96) to MJD */
export function yearToMjd(year: number): number {
  return MJD_J2000 + (year - 2000.0) * 365.25;
}

/** Convert MJD to Julian-year decimal */
export function mjdToYear(mjd: number): number {
  return 2000.0 + (mjd - MJD_J2000) / 365.25;
}

/** Format MJD as YYYY-MM-DD UTC */
export function mjdToDateString(mjd: number): string {
  // Unix epoch 1970-01-01 is MJD 40587.0
  const ms = (mjd - 40587.0) * 86400000;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
