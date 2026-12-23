import './styles.css';
import {
  MJD_J2000,
  MJD_TODAY,
  mjdToDateString,
  mjdToYear,
  yearToMjd,
} from './astronomy';
import {
  DATASET_COLORS,
  DYN_COLORS,
  REPORT_CLASS_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_SHORT_LABELS,
  getLegendItems,
  getTnoColorHex,
  isConfirmedStatus,
  isL2Status,
} from './colors';
import { OrbitalDiagram } from './diagram';
import { SolarSystemScene } from './scene';
import type {
  ColorMode,
  DwarfData,
  DwarfsPayload,
  FilterState,
  LayerState,
  PlanetData,
  PlanetsPayload,
  PlotMode,
  SatelliteData,
  SatellitesPayload,
  ScaleMode,
  SelectableBody,
  SunData,
  TnoData,
  TnosPayload,
  SurfaceComposition,
} from './types';

declare const __DATA_VERSION__: string;

function esc(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

const REE_SIZE_BASIS: Record<string, string> = {
  table_s1_size: 'the catalogue diameter',
  measured_size: 'the published diameter',
  population_albedo: 'a diameter assumed from H and typical albedos',
};

const ELEMENT_NAMES: Record<string, string> = {
  O: 'Oxygen', C: 'Carbon', Fe: 'Iron', Si: 'Silicon', Mg: 'Magnesium', H: 'Hydrogen', S: 'Sulfur',
  Ni: 'Nickel', N: 'Nitrogen', Ca: 'Calcium', Al: 'Aluminum',
};

const range = ([v, lo, hi]: [number, number, number], digits: number): string =>
  `~${v.toFixed(digits)}% <span class="kv-err">(${lo.toFixed(digits)}–${hi.toFixed(digits)})</span>`;

// Surface composition estimated from the colours (new objects and Paper I candidates)
function compositionHtml(c: SurfaceComposition, elements: string[]): string {
  const [bowl, dip, cliff] = c.types.map((p) => Math.round(p * 100));
  const other = 100 - c.el.reduce((sum, r) => sum + r[0], 0);
  const colours = c.colours?.map((x) => x.replace('-', ' − ')).join(', ');
  const basis =
    c.basis === 'colour'
      ? `Estimated from the measured colors (${esc(colours)}), which give the probability of each surface type seen by JWST; the make-up of each type comes from known TNOs.${c.odd ? ' The colors of this object fit neither TNO color family well, so its estimate is less reliable.' : ''}`
      : 'No measured color: average surface of its orbital class, so not specific to this object.';
  return `
        <div class="insp-block">
          <div class="insp-block-title">Surface Composition (${c.basis === 'colour' ? 'Estimated from Color' : 'No Color Measured'})</div>
          <table class="kv-table">
            <tr><td>Surface Type</td><td>${bowl}% water/dust-rich<br>${dip}% CO<sub>2</sub>-rich<br>${cliff}% organic-rich</td></tr>
            <tr><td>Silicates (Rock)</td><td>${range(c.mix[0], 0)}</td></tr>
            <tr><td>Organics</td><td>${range(c.mix[1], 0)}</td></tr>
            <tr><td>Ices (Water, Methanol)</td><td>${range(c.mix[2], 0)}</td></tr>
            ${c.el.map((r, i) => `<tr><td>${ELEMENT_NAMES[elements[i]]} (${esc(elements[i])})</td><td>${range(r, 1)}</td></tr>`).join('')}
            <tr><td>All other elements</td><td>~${other.toFixed(1)}%</td></tr>
          </table>
          <div class="insp-note">${basis} Surface only, by weight, with 68% ranges. An estimate, not a spectrum; CO<sub>2</sub> itself is not included in the percentages.</div>
        </div>`;
}

function fmtKg(v: number): string {
  const p = Math.floor(Math.log10(v));
  return `${(v / 10 ** p).toFixed(1)} × 10<sup>${p}</sup>`;
}

function fmtWithErr(v: number | undefined, err: number | undefined, digits = 3, unit = ''): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  const main = v.toFixed(digits);
  if (err === undefined || !Number.isFinite(err)) return `${main}${unit}`;
  const errStr = err < 0.001 ? err.toExponential(1) : err.toFixed(digits);
  return `${main} <span class="kv-err">± ${errStr}</span>${unit}`;
}

function grToSwatchColor(gr: number): string {
  // Approximate visual TNO tint from g-r index (0.45 neutral-blue -> 1.1 ultra-red)
  const t = Math.max(0, Math.min(1, (gr - 0.42) / 0.68));
  const r = Math.round(160 + t * 88);
  const g = Math.round(195 - t * 115);
  const b = Math.round(230 - t * 170);
  return `rgb(${r},${g},${b})`;
}

async function bootstrap(): Promise<void> {
  const [planetsRes, satellitesRes, dwarfsRes, tnosRes] = await Promise.all([
    fetch(`./data/planets.json?v=${__DATA_VERSION__}`),
    fetch(`./data/satellites.json?v=${__DATA_VERSION__}`),
    fetch(`./data/dwarfs.json?v=${__DATA_VERSION__}`),
    fetch(`./data/tnos.json?v=${__DATA_VERSION__}`),
  ]);
  if (!planetsRes.ok || !satellitesRes.ok || !dwarfsRes.ok || !tnosRes.ok) {
    throw new Error('Failed to load solar system catalogue data.');
  }

  const planetsPayload: PlanetsPayload = await planetsRes.json();
  const satellitesPayload: SatellitesPayload = await satellitesRes.json();
  const dwarfsPayload: DwarfsPayload = await dwarfsRes.json();
  const tnosPayload: TnosPayload = await tnosRes.json();

  const sunData: SunData = planetsPayload.sun;
  const planets: PlanetData[] = planetsPayload.planets;
  const satellites: SatelliteData[] = satellitesPayload.satellites;
  const dwarfs: DwarfData[] = dwarfsPayload.dwarfs;
  const tnos: TnoData[] = tnosPayload.tnos;
  const meta = tnosPayload.meta;

  const planetById = new Map(planets.map((p) => [p.id, p]));
  const satellitesByPlanet = new Map<string, SatelliteData[]>();
  for (const s of satellites) {
    const list = satellitesByPlanet.get(s.planetId) ?? [];
    list.push(s);
    satellitesByPlanet.set(s.planetId, list);
  }

  const tnoIndexById = new Map<string, number>();
  const tnoIndexByFmg = new Map<string, number>();
  tnos.forEach((t, idx) => {
    tnoIndexById.set(t.id, idx);
    if (t.fmg) tnoIndexByFmg.set(t.fmg, idx);
    if (t.altIds) {
      t.altIds.forEach((aid) => tnoIndexById.set(aid, idx));
    }
  });

  // Update subtitle & audit count
  const subtitleEl = document.getElementById('header-subtitle')!;
  const pc = meta.paper;
  subtitleEl.textContent = `${pc.distinctObjects.toLocaleString()} TNOs · ${pc.l2} L2 (${pc.l2New} New) · ${pc.l1} L1 · 15 Dwarf + 8 Planets`;

  // About box: numbers of the catalogue as in the paper, and what is drawn
  const setText = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('about-n-objects', pc.distinctObjects.toLocaleString());
  setText('about-n-entries', pc.entries.toLocaleString());
  setText('about-n-drawn', meta.distinctWithOrbits.toLocaleString());
  setText('about-n-no-orbit', String(pc.entriesWithoutOrbit));
  setText('about-n-l2', String(pc.l2));
  setText('about-n-l2-new', String(pc.l2New));
  setText('about-n-l2-t', String(pc.l2Tracklets));
  setText('about-n-l2-o', String(pc.l2OtherLists));
  setText('about-n-l1', String(pc.l1));
  setText('about-n-designated', pc.designated.toLocaleString());
  setText('about-n-paper1', String(pc.paper1Candidates));
  const nConfirmedOrbits = tnos.filter((t) => isConfirmedStatus(t.st)).length;
  setText('l2-orbits-count', `(${pc.l2} + ${nConfirmedOrbits - pc.l2} of Paper I)`);
  setText('satellites-count', `(${satellites.length})`);
  const auditCountEl = document.getElementById('audit-count-tag');
  if (auditCountEl) auditCountEl.textContent = `(${meta.auditFailedCount})`;

  // State
  const filterState: FilterState = {
    colorMode: 'status',
    includeAuditFailed: false,
    hiddenStatuses: new Set<string>(),
    hiddenDynClasses: new Set<string>(),
    hiddenDatasets: new Set<string>(),
    aMin: 0,
    aMax: 1500,
    qMin: 0,
    qMax: 80,
    iMin: 0,
    iMax: 180,
    hMax: 10.5,
    retrogradeOnly: false,
  };

  const layerState: LayerState = {
    planets: true,
    planetOrbits: true,
    satellites: false,
    dwarfs: true,
    dwarfOrbits: true,
    tnos: true,
    l2Orbits: false,
    grid: true,
    labels: true,
  };

  // DOM References
  const canvasContainer = document.getElementById('canvas-container')!;
  const labelsLayer = document.getElementById('labels-layer')!;
  const tooltipEl = document.getElementById('hover-tooltip')!;
  const leftPanel = document.getElementById('left-panel')!;
  const rightPanel = document.getElementById('right-panel')!;
  const diagramPanel = document.getElementById('diagram-panel')!;
  const diagramCanvas = document.getElementById('diagram-canvas') as HTMLCanvasElement;
  const inspTitle = document.getElementById('insp-title')!;
  const inspSubtitle = document.getElementById('insp-subtitle')!;
  const inspBadges = document.getElementById('insp-badges')!;
  const inspBody = document.getElementById('insp-body')!;
  const dateDisplay = document.getElementById('date-display')!;
  const mjdDisplay = document.getElementById('mjd-display')!;
  const timeScrubber = document.getElementById('time-scrubber') as HTMLInputElement;

  let currentSelection: SelectableBody | null = null;
  let scene!: SolarSystemScene;
  let diagram!: OrbitalDiagram;

  const chkSatellites = document.getElementById('chk-satellites') as HTMLInputElement;
  const chkAllLayers = document.getElementById('chk-all-layers') as HTMLInputElement;
  const wrapAllLayers = document.getElementById('wrap-all-layers')!;
  const layerToggleDefs: Array<[string, keyof LayerState]> = [
    ['chk-planets', 'planets'],
    ['chk-planet-orbits', 'planetOrbits'],
    ['chk-satellites', 'satellites'],
    ['chk-dwarfs', 'dwarfs'],
    ['chk-dwarf-orbits', 'dwarfOrbits'],
    ['chk-tnos', 'tnos'],
    ['chk-l2-orbits', 'l2Orbits'],
    ['chk-grid', 'grid'],
    ['chk-labels', 'labels'],
  ];

  const syncAllLayersToggle = () => {
    const onCount = layerToggleDefs.reduce((n, [, key]) => n + (layerState[key] ? 1 : 0), 0);
    const allOn = onCount === layerToggleDefs.length;
    const allOff = onCount === 0;
    chkAllLayers.checked = !allOff;
    chkAllLayers.indeterminate = !allOn && !allOff;
    wrapAllLayers.title = allOff ? 'Turn all layers & overlays on' : 'Turn all layers & overlays off';
  };

  const ensureSatellitesVisible = () => {
    if (!layerState.satellites) {
      layerState.satellites = true;
      chkSatellites.checked = true;
      scene.applyLayerVisibility();
      syncAllLayersToggle();
    }
  };

  // Tooltip helper
  const showTooltip = (body: SelectableBody | null, clientX: number, clientY: number) => {
    if (!body) {
      tooltipEl.classList.add('hidden');
      return;
    }
    let title = '';
    let sub = '';
    if (body.kind === 'sun') {
      title = 'Sun (G2V)';
      sub = 'Center of the Solar System';
    } else if (body.kind === 'planet') {
      title = body.data.name;
      sub = `Major Planet · a = ${body.data.a.toFixed(2)} AU · P = ${body.data.periodYr.toFixed(1)} yr`;
    } else if (body.kind === 'satellite') {
      const s = body.data;
      const pStr = s.periodDays < 1 ? `${(s.periodDays * 24).toFixed(1)} hr` : s.periodDays < 10 ? `${s.periodDays.toFixed(2)} d` : `${s.periodDays.toFixed(1)} d`;
      title = s.name;
      sub = `${s.designation} · ${s.group} · a = ${Math.round(s.aKm).toLocaleString()} km · P = ${pStr}`;
    } else if (body.kind === 'dwarf') {
      title = body.data.name;
      sub = `${body.data.iau ? 'IAU Dwarf Planet' : 'Dwarf Candidate'} · a = ${body.data.a.toFixed(1)} AU · i = ${body.data.i.toFixed(1)}°`;
    } else {
      const t = body.data;
      title = t.lbl;
      const stLbl = isConfirmedStatus(t.st) || t.st === 'l1' ? STATUS_SHORT_LABELS[t.st] : t.ds;
      sub = `${stLbl} · a=${t.a.toFixed(1)} AU · e=${t.e.toFixed(2)} · i=${t.i.toFixed(1)}°${t.H !== undefined ? ` · H=${t.H.toFixed(1)}` : ''}`;
    }
    tooltipEl.innerHTML = `<div class="tooltip-title">${esc(title)}</div><div class="tooltip-sub">${esc(sub)}</div>`;
    tooltipEl.classList.remove('hidden');

    const pad = 14;
    const tw = tooltipEl.offsetWidth || 200;
    const th = tooltipEl.offsetHeight || 46;
    const x = clientX + pad + tw > window.innerWidth ? clientX - tw - pad : clientX + pad;
    const y = clientY + pad + th > window.innerHeight ? clientY - th - pad : clientY + pad;
    tooltipEl.style.left = `${Math.max(8, x)}px`;
    tooltipEl.style.top = `${Math.max(8, y)}px`;
  };

  // Telemetry readout updater for Inspector + Time Dock
  const updateTimeReadout = (mjd: number) => {
    dateDisplay.textContent = mjdToDateString(mjd);
    mjdDisplay.textContent = `MJD ${Math.round(mjd)}`;
    const yr = mjdToYear(mjd);
    if (yr >= 1950 && yr <= 2150) {
      timeScrubber.value = yr.toFixed(2);
    }
    if (currentSelection) {
      updateInspectorLiveTelemetry(currentSelection, mjd);
    }
  };

  const updateInspectorLiveTelemetry = (body: SelectableBody, mjd: number) => {
    const elDate = document.getElementById('tele-date');
    if (elDate) elDate.textContent = mjdToDateString(mjd);

    if (body.kind === 'satellite') {
      const st = scene.getSatelliteState(body.data.id);
      const elR = document.getElementById('tele-r');
      const elV = document.getElementById('tele-v');
      const elRp = document.getElementById('tele-rp');
      const elNu = document.getElementById('tele-nu');
      if (!st || !elR || !elV || !elRp || !elNu) return;
      elR.textContent = `${Math.round(st.rKm).toLocaleString()} km`;
      elV.textContent = `${st.speedKmS.toFixed(2)} km/s`;
      elRp.textContent = `${st.rPlanetRadii.toFixed(1)} Rₚ`;
      elNu.textContent = `${st.nuDeg.toFixed(1)}°`;
      return;
    }

    const state = scene.getBodyState(body);
    const elR = document.getElementById('tele-r');
    const elV = document.getElementById('tele-v');
    const elLon = document.getElementById('tele-lon');
    const elLat = document.getElementById('tele-lat');
    if (!state || !elR || !elV || !elLon || !elLat) return;
    elR.textContent = `${state.r.toFixed(3)} AU`;
    elV.textContent = `${state.speedKmS.toFixed(2)} km/s`;
    elLon.textContent = `${state.lonDeg.toFixed(1)}°`;
    elLat.textContent = `${state.latDeg >= 0 ? '+' : ''}${state.latDeg.toFixed(1)}°`;
  };

  // Render Right Inspector Drawer
  const renderInspector = (body: SelectableBody | null) => {
    currentSelection = body;
    diagram?.setSelectedBody(body);

    if (!body) {
      rightPanel.classList.add('collapsed');
      diagramPanel.classList.remove('shift-left');
      return;
    }

    rightPanel.classList.remove('collapsed');
    diagramPanel.classList.add('shift-left');

    const pinned = scene.isPinned(body);
    const tracking = scene.isTracking();

    const actionButtonsHtml =
      body.kind === 'sun'
        ? `<div class="insp-actions" style="grid-template-columns:1fr;"><button class="action-btn" id="act-focus">Focus Camera</button></div>`
        : `<div class="insp-actions">
             <button class="action-btn" id="act-focus">Focus</button>
             <button class="action-btn ${tracking ? 'active' : ''}" id="act-track">${tracking ? 'Tracking' : 'Track'}</button>
             <button class="action-btn ${pinned ? 'active' : ''}" id="act-pin">${pinned ? 'Unpin Orbit' : 'Pin Orbit'}</button>
           </div>`;

    if (body.kind === 'sun') {
      inspBadges.innerHTML = `<span class="badge badge-gold">Star · ${esc(body.data.spectralType)}</span>`;
      inspTitle.textContent = body.data.name;
      inspSubtitle.textContent = 'Solar System Barycenter Reference';
      inspBody.innerHTML = `
        ${actionButtonsHtml}
        <p class="insp-desc">${esc(body.data.description)}</p>
        <div class="insp-block">
          <div class="insp-block-title">Physical Properties</div>
          <table class="kv-table">
            <tr><td>Mean Radius</td><td>${body.data.radiusKm.toLocaleString()} km</td></tr>
            <tr><td>Spectral Type</td><td>${esc(body.data.spectralType)}</td></tr>
            <tr><td>Mass</td><td>1.000 M<sub>☉</sub> (332,946 M<sub>⊕</sub>)</td></tr>
          </table>
        </div>`;
    } else if (body.kind === 'planet') {
      const p = body.data;
      const st = scene.getBodyState(body);
      const q = p.a * (1 - p.e);
      const Q = p.a * (1 + p.e);
      const typeLbl = p.type === 'terrestrial' ? 'Terrestrial Planet' : p.type === 'gas_giant' ? 'Gas Giant' : 'Ice Giant';
      inspBadges.innerHTML = `<span class="badge badge-cyan">Major Planet</span><span class="badge badge-slate">${typeLbl}</span>`;
      inspTitle.textContent = p.name;
      inspSubtitle.textContent = `a = ${p.a.toFixed(3)} AU · Period = ${p.periodYr.toFixed(2)} yr`;
      inspBody.innerHTML = `
        ${actionButtonsHtml}
        <p class="insp-desc">${esc(p.description)}</p>
        <div class="insp-block">
          <div class="insp-block-title">Live Telemetry (<span id="tele-date">${esc(mjdToDateString(scene.getCurrentMjd()))}</span>)</div>
          <div class="telemetry-grid">
            <div class="tele-card"><span class="tele-k">Heliocentric r</span><span class="tele-v" id="tele-r">${fmtNum(st?.r, 3, ' AU')}</span></div>
            <div class="tele-card"><span class="tele-k">Orbital Speed</span><span class="tele-v" id="tele-v">${fmtNum(st?.speedKmS, 2, ' km/s')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lon</span><span class="tele-v" id="tele-lon">${fmtNum(st?.lonDeg, 1, '°')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lat</span><span class="tele-v" id="tele-lat">${st ? (st.latDeg >= 0 ? '+' : '') + st.latDeg.toFixed(1) + '°' : '—'}</span></div>
          </div>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">J2000 Orbital Elements</div>
          <table class="kv-table">
            <tr><td>Semimajor axis (a)</td><td>${p.a.toFixed(4)} AU</td></tr>
            <tr><td>Eccentricity (e)</td><td>${p.e.toFixed(5)}</td></tr>
            <tr><td>Inclination (i)</td><td>${p.i.toFixed(3)}°</td></tr>
            <tr><td>Perihelion (q)</td><td>${q.toFixed(3)} AU</td></tr>
            <tr><td>Aphelion (Q)</td><td>${Q.toFixed(3)} AU</td></tr>
            <tr><td>Orbital Period</td><td>${p.periodYr.toFixed(2)} yr</td></tr>
          </table>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Physical Properties</div>
          <table class="kv-table">
            <tr><td>Mean Radius</td><td>${p.radiusKm.toLocaleString()} km</td></tr>
            <tr><td>Mass</td><td>${p.massEarth} M<sub>⊕</sub></td></tr>
            <tr><td>Axial Tilt</td><td>${p.axialTiltDeg}°</td></tr>
            <tr><td>Known Moons</td><td>${p.moons}</td></tr>
          </table>
        </div>
        ${(() => {
          const pSats = satellitesByPlanet.get(p.id);
          if (!pSats?.length) return '';
          return `
            <div class="insp-block">
              <div class="section-head" style="margin-bottom:6px;">
                <div class="insp-block-title" style="margin-bottom:0;">Satellites Overlay (${pSats.length})</div>
                ${!layerState.satellites ? `<button class="mini-btn" id="btn-enable-sats">Show Layer</button>` : ''}
              </div>
              <div class="sat-pill-grid">
                ${pSats
                  .map(
                    (s) =>
                      `<button class="sat-pill" data-sat-id="${esc(s.id)}"><span class="pill-dot" style="background:${esc(s.color)}"></span><span>${esc(s.name)}</span></button>`
                  )
                  .join('')}
              </div>
            </div>`;
        })()}`;

      document.getElementById('btn-enable-sats')?.addEventListener('click', () => {
        ensureSatellitesVisible();
        renderInspector(body);
      });
      inspBody.querySelectorAll<HTMLButtonElement>('.sat-pill[data-sat-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sat = satellites.find((s) => s.id === btn.dataset.satId);
          if (!sat) return;
          ensureSatellitesVisible();
          scene.selectBody({ kind: 'satellite', data: sat }, true);
        });
      });
    } else if (body.kind === 'satellite') {
      const s = body.data;
      const parent = planetById.get(s.planetId);
      const st = scene.getSatelliteState(s.id);
      const qKm = s.aKm * (1 - s.e);
      const QKm = s.aKm * (1 + s.e);
      const aRp = parent ? s.aKm / parent.radiusKm : null;
      const periodStr =
        s.periodDays < 1
          ? `${(s.periodDays * 24).toFixed(2)} hr (${s.periodDays.toFixed(4)} d)`
          : `${s.periodDays >= 100 ? s.periodDays.toFixed(1) : s.periodDays.toFixed(3)} d`;

      inspBadges.innerHTML = `
        <span class="badge badge-cyan">Natural Satellite</span>
        <span class="badge badge-slate">${esc(s.group)}</span>
        ${s.retrograde ? `<span class="badge badge-pink">Retrograde</span>` : ''}`;
      inspTitle.textContent = s.name;
      inspSubtitle.textContent = `${s.designation}${parent ? ` · Orbits ${parent.name}` : ''}${s.discovered ? ` · Discovered ${s.discovered}` : ''}`;
      inspBody.innerHTML = `
        ${actionButtonsHtml}
        ${parent ? `<div class="insp-crosslink"><span>Orbits major planet <strong>${esc(parent.name)}</strong></span><button class="mini-btn active" id="btn-jump-parent">View Planet</button></div>` : ''}
        <p class="insp-desc">${esc(s.description)}</p>
        <div class="insp-block">
          <div class="insp-block-title">Live Telemetry (<span id="tele-date">${esc(mjdToDateString(scene.getCurrentMjd()))}</span>)</div>
          <div class="telemetry-grid">
            <div class="tele-card"><span class="tele-k">Planet-centric r</span><span class="tele-v" id="tele-r">${st ? Math.round(st.rKm).toLocaleString() + ' km' : '—'}</span></div>
            <div class="tele-card"><span class="tele-k">Orbital Speed</span><span class="tele-v" id="tele-v">${fmtNum(st?.speedKmS, 2, ' km/s')}</span></div>
            <div class="tele-card"><span class="tele-k">Distance (R<sub>p</sub>)</span><span class="tele-v" id="tele-rp">${st ? st.rPlanetRadii.toFixed(1) + ' Rₚ' : '—'}</span></div>
            <div class="tele-card"><span class="tele-k">True Anomaly</span><span class="tele-v" id="tele-nu">${fmtNum(st?.nuDeg, 1, '°')}</span></div>
          </div>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Planet-Centric Orbital Elements (J2000)</div>
          <table class="kv-table">
            <tr><td>Semimajor axis (a)</td><td>${Math.round(s.aKm).toLocaleString()} km${aRp !== null ? ` <span class="kv-err">(${aRp.toFixed(1)} Rₚ)</span>` : ''}</td></tr>
            <tr><td>Eccentricity (e)</td><td>${s.e.toFixed(5)}</td></tr>
            <tr><td>Incl. to Equator</td><td>${s.inclEqDeg.toFixed(2)}°</td></tr>
            <tr><td>Ecliptic Incl. (i)</td><td>${s.i.toFixed(2)}°</td></tr>
            <tr><td>Periapsis (q)</td><td>${Math.round(qKm).toLocaleString()} km</td></tr>
            <tr><td>Apoapsis (Q)</td><td>${Math.round(QKm).toLocaleString()} km</td></tr>
            <tr><td>Sidereal Period</td><td>${periodStr}</td></tr>
            <tr><td>Orbit Direction</td><td>${s.retrograde ? 'Retrograde' : 'Prograde'}</td></tr>
          </table>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Physical &amp; Discovery Properties</div>
          <table class="kv-table">
            <tr><td>Mean Radius</td><td>${s.radiusKm >= 100 ? Math.round(s.radiusKm).toLocaleString() : s.radiusKm.toFixed(1)} km</td></tr>
            <tr><td>Mean Diameter</td><td>${s.radiusKm * 2 >= 100 ? Math.round(s.radiusKm * 2).toLocaleString() : (s.radiusKm * 2).toFixed(1)} km</td></tr>
            <tr><td>Equilibrium Shape</td><td>${s.rounded ? 'Rounded (Hydrostatic)' : 'Irregular'}</td></tr>
            <tr><td>Discovery</td><td>${s.discovered ? `${s.discovered} · ${esc(s.discoverer)}` : esc(s.discoverer)}</td></tr>
          </table>
        </div>
        <div class="insp-block">
          <div class="insp-note">Displayed on a compressed planet-centric visual scale so satellite orbits stay clear of the parent planet and rings while preserving true 3D orbital planes, eccentricity, and sidereal periods.</div>
        </div>`;

      if (parent) {
        document.getElementById('btn-jump-parent')?.addEventListener('click', () => {
          scene.selectBody({ kind: 'planet', data: parent }, true);
        });
      }
    } else if (body.kind === 'dwarf') {
      const d = body.data;
      const st = scene.getBodyState(body);
      const catMatchIdx = d.catalogueMatch ? tnoIndexById.get(d.catalogueMatch) : undefined;
      inspBadges.innerHTML = `
        <span class="badge ${d.iau ? 'badge-gold' : 'badge-cyan'}">${d.iau ? 'IAU Dwarf Planet' : 'Dwarf Candidate'}</span>
        <span class="badge badge-indigo">${esc(d.dynClass)}</span>
        ${d.catalogueMatch ? `<span class="badge badge-coral">In Catalogue: ${esc(d.catalogueMatch)}</span>` : ''}`;
      inspTitle.textContent = d.name;
      inspSubtitle.textContent = `${d.designation} · Discovered ${d.discovered}`;
      inspBody.innerHTML = `
        ${actionButtonsHtml}
        ${catMatchIdx !== undefined ? `<div class="insp-crosslink"><span>Recovered in survey as <strong>${esc(d.catalogueMatch)}</strong></span><button class="mini-btn active" id="btn-jump-cat">View Record</button></div>` : ''}
        <p class="insp-desc">${esc(d.description)}</p>
        <div class="insp-block">
          <div class="insp-block-title">Live Telemetry (<span id="tele-date">${esc(mjdToDateString(scene.getCurrentMjd()))}</span>)</div>
          <div class="telemetry-grid">
            <div class="tele-card"><span class="tele-k">Distance r</span><span class="tele-v" id="tele-r">${fmtNum(st?.r, 3, ' AU')}</span></div>
            <div class="tele-card"><span class="tele-k">Orbital Speed</span><span class="tele-v" id="tele-v">${fmtNum(st?.speedKmS, 2, ' km/s')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lon</span><span class="tele-v" id="tele-lon">${fmtNum(st?.lonDeg, 1, '°')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lat</span><span class="tele-v" id="tele-lat">${st ? (st.latDeg >= 0 ? '+' : '') + st.latDeg.toFixed(1) + '°' : '—'}</span></div>
          </div>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">JPL SBDB Orbital Elements (J2000)</div>
          <table class="kv-table">
            <tr><td>Semimajor axis (a)</td><td>${d.a.toFixed(3)} AU</td></tr>
            <tr><td>Eccentricity (e)</td><td>${d.e.toFixed(5)}</td></tr>
            <tr><td>Inclination (i)</td><td>${d.i.toFixed(3)}°</td></tr>
            <tr><td>Perihelion (q)</td><td>${d.q.toFixed(2)} AU</td></tr>
            <tr><td>Aphelion (Q)</td><td>${d.Q.toFixed(2)} AU</td></tr>
            <tr><td>Asc. Node (Ω)</td><td>${d.node.toFixed(2)}°</td></tr>
            <tr><td>Arg. Perihelion (ω)</td><td>${d.argp.toFixed(2)}°</td></tr>
            <tr><td>Orbital Period</td><td>${d.periodYr.toLocaleString()} yr</td></tr>
          </table>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Physical Properties</div>
          <table class="kv-table">
            <tr><td>Est. Diameter</td><td>~${d.diameterKm.toLocaleString()} km</td></tr>
            <tr><td>Abs. Magnitude (H)</td><td>${d.H !== null ? d.H.toFixed(2) : '—'}</td></tr>
            <tr><td>Known Moons</td><td>${d.moons}</td></tr>
            <tr><td>Discovery Year</td><td>${d.discovered}</td></tr>
          </table>
          <div class="ext-links">
            <a class="ext-link" href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(d.name.replace(' (DeeDee)', ''))}" target="_blank" rel="noopener">JPL SBDB ↗</a>
          </div>
        </div>`;

      if (catMatchIdx !== undefined) {
        document.getElementById('btn-jump-cat')?.addEventListener('click', () => {
          scene.selectBody({ kind: 'tno', data: tnos[catMatchIdx], index: catMatchIdx }, false);
        });
      }
    } else {
      // Catalogue TNO
      const t = body.data;
      const st = scene.getBodyState(body);
      const periodYr = Math.pow(t.a, 1.5);
      const statusBadgeCls =
        t.st === 'l2_n'
          ? 'badge-gold'
          : t.st === 'l2_t'
            ? 'badge-lime'
            : t.st === 'l2_o'
              ? 'badge-pink'
              : t.st === 'paper1'
                ? 'badge-coral'
                : t.st === 'l1'
                  ? 'badge-cyan'
                  : 'badge-indigo';
      const statusBadgeLbl = STATUS_LABELS[t.st] ?? t.st;
      const dwarfObj = t.dw ? dwarfs.find((d) => d.id === t.dw) : undefined;

      inspBadges.innerHTML = `
        <span class="badge ${statusBadgeCls}">${esc(statusBadgeLbl)}</span>
        ${t.dyn ? `<span class="badge badge-indigo">${esc(t.dyn)}${t.dynNote ? '†' : ''}</span>` : ''}
        <span class="badge badge-slate">${esc(t.dsAll ? t.dsAll.join(' + ') : t.ds)}</span>
        ${!t.ok ? `<span class="badge badge-rose">Failed Audit Rule 1</span>` : ''}`;

      inspTitle.textContent = t.lbl;
      const subParts = [t.id];
      if (t.fmg && !t.lbl.includes(t.fmg)) subParts.push(t.fmg);
      if (t.mpc && !t.lbl.includes(t.mpc)) subParts.push(t.mpc);
      if (t.aliases?.length) subParts.push(t.aliases.filter((a) => !t.lbl.includes(a)).slice(0, 2).join(' · '));
      if (t.altIds?.length) subParts.push(`also ${t.altIds.join(', ')}`);
      inspSubtitle.textContent = subParts.filter(Boolean).join(' · ');

      const grSwatch =
        t.gr !== undefined
          ? `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${grToSwatchColor(t.gr)};margin-right:6px;vertical-align:middle;border:1px solid rgba(255,255,255,0.35);"></span>`
          : '';

      const mpcLookupName = t.mpc ? t.mpc.replace(/^\(\d+\)\s*/, '').replace(/\s*\(.*\)$/, '') : '';

      inspBody.innerHTML = `
        ${actionButtonsHtml}
        ${dwarfObj ? `<div class="insp-crosslink"><span>Matches featured dwarf planet <strong>${esc(dwarfObj.name)}</strong></span><button class="mini-btn active" id="btn-jump-dwarf">View Dwarf</button></div>` : ''}
        <div class="insp-block">
          <div class="insp-block-title">Live Telemetry (<span id="tele-date">${esc(mjdToDateString(scene.getCurrentMjd()))}</span>)</div>
          <div class="telemetry-grid">
            <div class="tele-card"><span class="tele-k">Barycentric r</span><span class="tele-v" id="tele-r">${fmtNum(st?.r, 3, ' AU')}</span></div>
            <div class="tele-card"><span class="tele-k">Orbital Speed</span><span class="tele-v" id="tele-v">${fmtNum(st?.speedKmS, 2, ' km/s')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lon</span><span class="tele-v" id="tele-lon">${fmtNum(st?.lonDeg, 1, '°')}</span></div>
            <div class="tele-card"><span class="tele-k">Ecliptic Lat</span><span class="tele-v" id="tele-lat">${st ? (st.latDeg >= 0 ? '+' : '') + st.latDeg.toFixed(1) + '°' : '—'}</span></div>
          </div>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Barycentric Orbital Elements (J2000)</div>
          <table class="kv-table">
            <tr><td>Semimajor axis (a)</td><td>${fmtWithErr(t.a, t.ae, t.ae !== undefined && t.ae >= 10 ? 0 : t.a >= 200 ? 1 : 3, ' AU')}</td></tr>
            <tr><td>Eccentricity (e)</td><td>${fmtWithErr(t.e, t.ee, 4)}</td></tr>
            <tr><td>Inclination (i)</td><td>${fmtWithErr(t.i, t.ie, 3, '°')}</td></tr>
            <tr><td>Perihelion (q)</td><td>${fmtWithErr(t.q, t.qe, 2, ' AU')}</td></tr>
            <tr><td>Aphelion (Q)</td><td>${t.Q.toFixed(1)} AU</td></tr>
            <tr><td>Asc. Node (Ω)</td><td>${t.om.toFixed(2)}°</td></tr>
            <tr><td>Arg. Perihelion (ω)</td><td>${t.w.toFixed(2)}°</td></tr>
            <tr><td>Orbital Period</td><td>${periodYr >= 1000 ? Math.round(periodYr).toLocaleString() : periodYr.toFixed(1)} yr</td></tr>
          </table>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Photometry &amp; Physical Size</div>
          <table class="kv-table">
            <tr><td>Abs. Mag (H<sub>V</sub>)</td><td>${fmtWithErr(t.H, t.He, 2)}</td></tr>
            ${t.mr !== undefined ? `<tr><td>Est. Apparent r</td><td>${t.mr.toFixed(2)} mag</td></tr>` : ''}
            ${t.D !== undefined ? `<tr><td>Median Diameter</td><td>${t.D.toFixed(0)} km ${t.D16 !== undefined && t.D84 !== undefined ? `<span class="kv-err">(${t.D16.toFixed(0)}–${t.D84.toFixed(0)})</span>` : ''}</td></tr>` : ''}
            ${t.p400 !== undefined ? `<tr><td>P(D ≥ 400 km)</td><td>${(t.p400 * 100).toFixed(1)}%</td></tr>` : ''}
            ${t.gr !== undefined ? `<tr><td>g − r Color</td><td>${grSwatch}${t.gr.toFixed(3)} mag</td></tr>` : ''}
            ${t.ri !== undefined ? `<tr><td>r − i Color</td><td>${t.ri.toFixed(3)} mag</td></tr>` : ''}
            ${t.rz !== undefined ? `<tr><td>r − z Color</td><td>${t.rz.toFixed(3)} mag</td></tr>` : ''}
          </table>
        </div>
        ${t.comp && meta.compElements ? compositionHtml(t.comp, meta.compElements) : ''}
        <div class="insp-block">
          <div class="insp-block-title">Rare-Earth Content (Model Estimate)</div>
          <table class="kv-table">
            <tr><td>P(contains rare earths)</td><td>≈${(meta.ree.pContains * 100).toFixed(0)}%</td></tr>
            <tr><td>Expected Concentration</td><td>~${meta.ree.ppm.toFixed(1)} ppm <span class="kv-err">(${meta.ree.ppm16.toFixed(1)}–${meta.ree.ppm84.toFixed(1)})</span></td></tr>
            <tr><td>Expected Total Mass</td><td>${t.reeM ? `~${fmtKg(t.reeM[0])} kg <span class="kv-err">(${fmtKg(t.reeM[1])}–${fmtKg(t.reeM[2])})</span>` : 'no size available'}</td></tr>
          </table>
          <div class="insp-note">Not measured. Assumes rock of meteorite-like (CI chondrite) composition in every object, so the probability and the concentration are the same for all.${t.reeB ? ` Mass from ${REE_SIZE_BASIS[t.reeB] ?? t.reeB}.` : ''}</div>
        </div>
        <div class="insp-block">
          <div class="insp-block-title">Survey &amp; Provenance</div>
          <table class="kv-table">
            <tr><td>Catalogue ID</td><td>${esc(t.id)}</td></tr>
            ${t.fmg ? `<tr><td>FMG Name</td><td>${esc(t.fmg)}</td></tr>` : ''}
            ${t.aliases?.length ? `<tr><td>Paper I / Aliases</td><td>${esc(t.aliases.join(', '))}</td></tr>` : ''}
            ${t.ev ? `<tr><td>Evidence Level</td><td>${esc(t.ev)}${t.ev === 'L2' ? ' · confirmed in independent archives' : t.ev === 'L1' ? ' · verified on the survey images' : t.ev === 'L0' ? ' · named, not counted' : ''}</td></tr>` : ''}
            ${t.rc ? `<tr><td>Report Class</td><td>${esc(REPORT_CLASS_LABELS[t.rc] ?? t.rc.replace(/_/g, ' '))}</td></tr>` : ''}
            ${t.dyn ? `<tr><td>Dynamical Class</td><td>${esc(t.dyn)}${t.dynNote ? '†' : ''}</td></tr>` : ''}
            <tr><td>Region</td><td>${esc(t.reg ?? '—')}</td></tr>
            <tr><td>Orbit Basis</td><td>${esc((t.ob ?? 'linking_only').replace(/_/g, ' '))}</td></tr>
            ${t.nd !== undefined ? `<tr><td>Detections / Nights</td><td>${t.nd}${t.nn !== undefined ? ` / ${t.nn}n` : ''}${t.ns !== undefined ? ` (${t.ns} opp)` : ''}</td></tr>` : ''}
            ${t.arc !== undefined ? `<tr><td>Observational Arc</td><td>${t.arc.toFixed(2)} yr</td></tr>` : ''}
            ${t.rms !== undefined ? `<tr><td>Astrometric RMS</td><td>${t.rms.toFixed(3)}"</td></tr>` : ''}
            ${t.arch ? `<tr><td>Indep. Archives</td><td>${esc(t.arch)}</td></tr>` : ''}
            ${t.osId ? `<tr><td>Other Search ID</td><td>${esc(t.osId)}</td></tr>` : ''}
            ${t.itf ? `<tr><td>MPC ITF Tracklet</td><td>${esc(t.itf)}</td></tr>` : ''}
          </table>
          ${mpcLookupName ? `<div class="ext-links">
            <a class="ext-link" href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(mpcLookupName)}" target="_blank" rel="noopener">JPL SBDB ↗</a>
            <a class="ext-link" href="https://minorplanetcenter.net/db_search/show_object?object_id=${encodeURIComponent(mpcLookupName)}" target="_blank" rel="noopener">MPC DB ↗</a>
          </div>` : ''}
        </div>
        ${t.dynNote ? `<div class="insp-block"><div class="insp-block-title">Dynamical Class</div><div class="insp-note">† ${esc(t.dynNote)}</div></div>` : ''}
        ${t.note ? `<div class="insp-block"><div class="insp-block-title">Catalogue Note</div><div class="insp-note">${esc(t.note)}</div></div>` : ''}`;

      if (dwarfObj) {
        document.getElementById('btn-jump-dwarf')?.addEventListener('click', () => {
          scene.selectBody({ kind: 'dwarf', data: dwarfObj }, false);
        });
      }
    }

    // Action button bindings
    document.getElementById('act-focus')?.addEventListener('click', () => scene.focusBody(body));
    document.getElementById('act-track')?.addEventListener('click', (e) => {
      const next = !scene.isTracking();
      scene.setTracking(next);
      const btn = e.currentTarget as HTMLButtonElement;
      btn.classList.toggle('active', next);
      btn.textContent = next ? 'Tracking' : 'Track';
      if (next) scene.focusBody(body);
    });
    document.getElementById('act-pin')?.addEventListener('click', (e) => {
      const nowPinned = scene.togglePinOrbit(body);
      const btn = e.currentTarget as HTMLButtonElement;
      btn.classList.toggle('active', nowPinned);
      btn.textContent = nowPinned ? 'Unpin Orbit' : 'Pin Orbit';
      renderPinnedList();
    });
  };

  // Initialize 3D Scene
  scene = new SolarSystemScene(
    canvasContainer,
    labelsLayer,
    sunData,
    planets,
    satellites,
    satellitesPayload.epochMjd,
    dwarfs,
    tnos,
    filterState,
    layerState,
    {
      onSelect: (body) => renderInspector(body),
      onHover: (body, cx, cy) => {
        showTooltip(body, cx, cy);
        diagram?.setHoveredBody(body);
      },
      onTelemetryTick: (mjd) => updateTimeReadout(mjd),
    }
  );

  // Initialize Linked 2D Orbital Diagram
  diagram = new OrbitalDiagram(
    diagramCanvas,
    dwarfs,
    tnos,
    scene.getVisibleTnoMask(),
    {
      onSelect: (body) => {
        scene.selectBody(body, false);
      },
      onHover: (body, cx, cy) => {
        showTooltip(body, cx, cy);
        scene.setExternalHover(body);
      },
    }
  );

  // Sync filters & legend
  const legendListEl = document.getElementById('legend-list')!;
  const filterSummaryEl = document.getElementById('filter-summary')!;

  const countByBucket = () => {
    const counts: Record<string, number> = {};
    for (const t of tnos) {
      if (!t.ok && !filterState.includeAuditFailed) continue;
      if (filterState.colorMode === 'status') {
        counts[t.st] = (counts[t.st] ?? 0) + 1;
      } else if (filterState.colorMode === 'dynClass') {
        counts[t.dg] = (counts[t.dg] ?? 0) + 1;
      } else if (filterState.colorMode === 'dataset') {
        counts[t.ds] = (counts[t.ds] ?? 0) + 1;
      }
    }
    return counts;
  };

  const renderLegend = () => {
    const items = getLegendItems(filterState.colorMode);
    const counts = countByBucket();
    const hiddenSet =
      filterState.colorMode === 'status'
        ? filterState.hiddenStatuses
        : filterState.colorMode === 'dynClass'
          ? filterState.hiddenDynClasses
          : filterState.colorMode === 'dataset'
            ? filterState.hiddenDatasets
            : null;

    legendListEl.innerHTML = items
      .map((item) => {
        const isMuted = hiddenSet ? hiddenSet.has(item.key) : false;
        const cnt = item.filterable ? counts[item.key] ?? 0 : null;
        const swatchCls = item.shape === 'diamond' ? 'diamond' : item.shape === 'ring' ? 'ring' : '';
        const swatchStyle = item.shape === 'ring' ? `color:${item.color};` : `background:${item.color};`;
        return `
          <div class="legend-item ${item.filterable ? 'clickable' : ''} ${isMuted ? 'muted' : ''}" data-key="${esc(item.key)}">
            <span class="legend-left">
              <span class="legend-swatch ${swatchCls}" style="${swatchStyle}"></span>
              <span>${esc(item.label)}</span>
            </span>
            ${cnt !== null ? `<span class="legend-count">${cnt.toLocaleString()}</span>` : ''}
          </div>`;
      })
      .join('');

    if (hiddenSet) {
      legendListEl.querySelectorAll<HTMLElement>('.legend-item.clickable').forEach((el) => {
        el.addEventListener('click', () => {
          const key = el.dataset.key!;
          if (hiddenSet.has(key)) hiddenSet.delete(key);
          else hiddenSet.add(key);
          syncFilters();
        });
      });
    }
  };

  const syncFilters = () => {
    const { visible, totalEligible } = scene.applyFiltersAndColors();
    diagram.setColorMode(filterState.colorMode);
    diagram.setVisibleMask(scene.getVisibleTnoMask());
    filterSummaryEl.textContent = `Showing ${visible.toLocaleString()} / ${totalEligible.toLocaleString()} TNOs`;
    renderLegend();
  };

  const renderPinnedList = () => {
    const pins = scene.getPinnedList();
    const sec = document.getElementById('pinned-section')!;
    const list = document.getElementById('pinned-list')!;
    sec.style.display = pins.length > 0 ? 'block' : 'none';
    list.innerHTML = pins
      .map(
        (p) => `
        <div class="pinned-row">
          <button class="pinned-row-btn" data-pin-focus="${esc(p.key)}">
            <span class="search-dot" style="background:${esc(p.color)}"></span>
            <span>${esc(p.label)}</span>
          </button>
          <button class="link-btn" data-pin-remove="${esc(p.key)}">×</button>
        </div>`
      )
      .join('');

    pins.forEach((p) => {
      list.querySelector(`[data-pin-focus="${CSS.escape(p.key)}"]`)?.addEventListener('click', () => {
        scene.selectBody(p.body, true);
      });
      list.querySelector(`[data-pin-remove="${CSS.escape(p.key)}"]`)?.addEventListener('click', () => {
        scene.togglePinOrbit(p.body);
        renderPinnedList();
        if (currentSelection && SolarSystemScene.getBodyKey(currentSelection) === p.key) {
          renderInspector(currentSelection);
        }
      });
    });
  };

  document.getElementById('btn-clear-pins')?.addEventListener('click', () => {
    scene.clearPins();
    renderPinnedList();
    if (currentSelection) renderInspector(currentSelection);
  });

  // Featured Highlights Grid
  const highlightsGrid = document.getElementById('highlights-grid')!;
  const featuredSpecs: Array<{ label: string; color: string; resolve: () => SelectableBody | null }> = [
    {
      label: 'FMG1089 · 1426 AU',
      color: STATUS_COLORS.l2_n,
      resolve: () => {
        const idx = tnoIndexByFmg.get('FMG1089');
        return idx !== undefined ? { kind: 'tno', data: tnos[idx], index: idx } : null;
      },
    },
    {
      label: 'FMG1070 · 763 AU',
      color: STATUS_COLORS.l2_n,
      resolve: () => {
        const idx = tnoIndexByFmg.get('FMG1070');
        return idx !== undefined ? { kind: 'tno', data: tnos[idx], index: idx } : null;
      },
    },
    {
      label: 'FMG1028 · 179 km',
      color: STATUS_COLORS.l2_n,
      resolve: () => {
        const idx = tnoIndexByFmg.get('FMG1028');
        return idx !== undefined ? { kind: 'tno', data: tnos[idx], index: idx } : null;
      },
    },
    {
      label: 'Enyo · FMG0001',
      color: STATUS_COLORS.paper1,
      resolve: () => {
        const idx = tnoIndexByFmg.get('FMG0001');
        return idx !== undefined ? { kind: 'tno', data: tnos[idx], index: idx } : null;
      },
    },
    { label: 'Pluto', color: '#f59e0b', resolve: () => ({ kind: 'dwarf', data: dwarfs.find((d) => d.id === 'pluto')! }) },
    { label: 'Eris', color: '#e2e8f0', resolve: () => ({ kind: 'dwarf', data: dwarfs.find((d) => d.id === 'eris')! }) },
    { label: 'Sedna', color: '#ef4444', resolve: () => ({ kind: 'dwarf', data: dwarfs.find((d) => d.id === 'sedna')! }) },
    { label: 'Haumea', color: '#38bdf8', resolve: () => ({ kind: 'dwarf', data: dwarfs.find((d) => d.id === 'haumea')! }) },
    { label: 'Gonggong', color: '#f87171', resolve: () => ({ kind: 'dwarf', data: dwarfs.find((d) => d.id === 'gonggong')! }) },
    { label: 'Saturn', color: '#eab308', resolve: () => ({ kind: 'planet', data: planets.find((p) => p.id === 'saturn')! }) },
    { label: 'Neptune', color: '#3b82f6', resolve: () => ({ kind: 'planet', data: planets.find((p) => p.id === 'neptune')! }) },
  ];

  featuredSpecs.forEach((spec) => {
    const btn = document.createElement('button');
    btn.className = 'highlight-pill';
    btn.innerHTML = `<span class="pill-dot" style="background:${spec.color}"></span><span>${esc(spec.label)}</span>`;
    btn.addEventListener('click', () => {
      const b = spec.resolve();
      if (b) scene.selectBody(b, true);
    });
    highlightsGrid.appendChild(btn);
  });

  // Color Mode Selector
  document.querySelectorAll<HTMLButtonElement>('#color-mode-selector .mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#color-mode-selector .mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filterState.colorMode = btn.dataset.mode as ColorMode;
      syncFilters();
    });
  });

  // Layer Toggles
  const layerCheckboxes = layerToggleDefs.map(([id, key]) => {
    const el = document.getElementById(id) as HTMLInputElement;
    el.addEventListener('change', () => {
      layerState[key] = el.checked;
      scene.applyLayerVisibility();
      if (key === 'dwarfs') diagram.setShowDwarfs(el.checked);
      if (key === 'satellites' && currentSelection?.kind === 'planet') {
        renderInspector(currentSelection);
      }
      diagram.setVisibleMask(scene.getVisibleTnoMask());
      syncAllLayersToggle();
    });
    return { el, key };
  });

  chkAllLayers.addEventListener('change', () => {
    const anyOn = layerToggleDefs.some(([, key]) => layerState[key]);
    const next = !anyOn;
    for (const { el, key } of layerCheckboxes) {
      layerState[key] = next;
      el.checked = next;
    }
    scene.applyLayerVisibility();
    diagram.setShowDwarfs(layerState.dwarfs);
    if (currentSelection?.kind === 'planet') {
      renderInspector(currentSelection);
    }
    diagram.setVisibleMask(scene.getVisibleTnoMask());
    syncAllLayersToggle();
  });
  syncAllLayersToggle();

  // Include failed-audit toggle (OFF by default)
  const chkAudit = document.getElementById('chk-audit-failed') as HTMLInputElement;
  chkAudit.addEventListener('change', () => {
    filterState.includeAuditFailed = chkAudit.checked;
    syncFilters();
  });

  // Orbital Range Sliders
  const rngAMin = document.getElementById('rng-a-min') as HTMLInputElement;
  const rngAMax = document.getElementById('rng-a-max') as HTMLInputElement;
  const rngQMin = document.getElementById('rng-q-min') as HTMLInputElement;
  const rngQMax = document.getElementById('rng-q-max') as HTMLInputElement;
  const rngIMin = document.getElementById('rng-i-min') as HTMLInputElement;
  const rngIMax = document.getElementById('rng-i-max') as HTMLInputElement;
  const rngHMax = document.getElementById('rng-h-max') as HTMLInputElement;
  const chkRetro = document.getElementById('chk-retrograde') as HTMLInputElement;

  const valARange = document.getElementById('val-a-range')!;
  const valQRange = document.getElementById('val-q-range')!;
  const valIRange = document.getElementById('val-i-range')!;
  const valHMax = document.getElementById('val-h-max')!;

  const updateSliders = () => {
    let aMin = Number(rngAMin.value);
    let aMax = Number(rngAMax.value);
    if (aMin > aMax) [aMin, aMax] = [aMax, aMin];

    let qMin = Number(rngQMin.value);
    let qMax = Number(rngQMax.value);
    if (qMin > qMax) [qMin, qMax] = [qMax, qMin];

    let iMin = Number(rngIMin.value);
    let iMax = Number(rngIMax.value);
    if (iMin > iMax) [iMin, iMax] = [iMax, iMin];

    filterState.aMin = aMin;
    filterState.aMax = aMax;
    filterState.qMin = qMin;
    filterState.qMax = qMax;
    filterState.iMin = iMin;
    filterState.iMax = iMax;
    filterState.hMax = Number(rngHMax.value);
    filterState.retrogradeOnly = chkRetro.checked;

    valARange.textContent = `${aMin} – ${aMax}`;
    valQRange.textContent = `${qMin} – ${qMax}`;
    valIRange.textContent = `${iMin}° – ${iMax}°`;
    valHMax.textContent = `≤ ${filterState.hMax.toFixed(1)}`;
    syncFilters();
  };

  [rngAMin, rngAMax, rngQMin, rngQMax, rngIMin, rngIMax, rngHMax, chkRetro].forEach((el) =>
    el.addEventListener('input', updateSliders)
  );

  document.getElementById('btn-reset-filters')?.addEventListener('click', () => {
    rngAMin.value = '0';
    rngAMax.value = '1500';
    rngQMin.value = '0';
    rngQMax.value = '80';
    rngIMin.value = '0';
    rngIMax.value = '180';
    rngHMax.value = '10.5';
    chkRetro.checked = false;
    filterState.hiddenStatuses.clear();
    filterState.hiddenDynClasses.clear();
    filterState.hiddenDatasets.clear();
    updateSliders();
  });

  // Scale Toggle (Linear AU vs Log View)
  const setScale = (mode: ScaleMode) => {
    scene.setScaleMode(mode);
    document.querySelectorAll<HTMLButtonElement>('#scale-toggle .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.scale === mode);
    });
  };
  document.querySelectorAll<HTMLButtonElement>('#scale-toggle .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setScale(btn.dataset.scale as ScaleMode));
  });

  // Camera Presets
  document.querySelectorAll<HTMLButtonElement>('.camera-presets .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      scene.applyCameraPreset(btn.dataset.preset as 'outer' | 'inner' | 'extreme' | 'top' | 'edge');
    });
  });

  // Panel Toggles
  const btnToggleLeft = document.getElementById('btn-toggle-left')!;
  btnToggleLeft.addEventListener('click', () => {
    const collapsed = leftPanel.classList.toggle('collapsed');
    btnToggleLeft.classList.toggle('active', !collapsed);
  });

  const btnToggleDiagram = document.getElementById('btn-toggle-diagram')!;
  btnToggleDiagram.addEventListener('click', () => {
    const hidden = diagramPanel.classList.toggle('hidden');
    btnToggleDiagram.classList.toggle('active', !hidden);
    if (!hidden) setTimeout(() => diagram.resize(), 240);
  });

  document.getElementById('btn-close-inspector')?.addEventListener('click', () => {
    scene.selectBody(null);
  });

  // 2D Diagram Controls
  document.querySelectorAll<HTMLButtonElement>('#diagram-axis-tabs .dtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#diagram-axis-tabs .dtab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      diagram.setPlotMode(btn.dataset.plot as PlotMode);
    });
  });

  const btnDiagZoom = document.getElementById('btn-diagram-zoom')!;
  btnDiagZoom.addEventListener('click', () => {
    const next = !diagram.isFullLogX();
    diagram.setFullLogX(next);
    btnDiagZoom.classList.toggle('active', next);
    btnDiagZoom.textContent = next ? 'Full Log' : 'Kuiper Zoom';
  });

  const btnDiagSize = document.getElementById('btn-diagram-size')!;
  btnDiagSize.addEventListener('click', () => {
    const exp = diagramPanel.classList.toggle('expanded');
    btnDiagSize.textContent = exp ? 'Compact' : 'Expand';
    setTimeout(() => diagram.resize(), 230);
  });

  // Time Controls
  const btnPlay = document.getElementById('btn-play')!;
  const iconPlay = document.getElementById('icon-play')!;
  const iconPause = document.getElementById('icon-pause')!;
  const btnReverse = document.getElementById('btn-reverse')!;
  const speedSelect = document.getElementById('speed-select') as HTMLSelectElement;

  const setPlayUI = (playing: boolean) => {
    scene.setPlaying(playing);
    iconPlay.style.display = playing ? 'none' : 'block';
    iconPause.style.display = playing ? 'block' : 'none';
    updateTimeReadout(scene.getCurrentMjd());
  };

  btnPlay.addEventListener('click', () => setPlayUI(!scene.getPlaying()));

  let timeDir: 1 | -1 = 1;
  btnReverse.addEventListener('click', () => {
    timeDir = timeDir === 1 ? -1 : 1;
    scene.setTimeDirection(timeDir);
    btnReverse.classList.toggle('active', timeDir === -1);
  });

  speedSelect.addEventListener('change', () => {
    scene.setSpeedDaysPerSec(Number(speedSelect.value));
  });

  timeScrubber.addEventListener('input', () => {
    const mjd = yearToMjd(Number(timeScrubber.value));
    scene.updateAllPositions(mjd);
    updateTimeReadout(mjd);
  });

  document.getElementById('btn-today')?.addEventListener('click', () => {
    scene.updateAllPositions(MJD_TODAY);
    updateTimeReadout(MJD_TODAY);
  });

  document.getElementById('btn-j2000')?.addEventListener('click', () => {
    scene.updateAllPositions(MJD_J2000);
    updateTimeReadout(MJD_J2000);
  });

  // Omni-Search
  interface SearchEntry {
    searchText: string;
    exactTerms: string[];
    name: string;
    meta: string;
    color: string;
    diamond?: boolean;
    rank: number;
    body: SelectableBody;
  }

  const searchIndex: SearchEntry[] = [
    {
      searchText: 'sun star sol g2v',
      exactTerms: ['sun', 'sol'],
      name: 'Sun',
      meta: 'Star · Center',
      color: '#fbbf24',
      rank: 0,
      body: { kind: 'sun', data: sunData },
    },
    ...planets.map((p): SearchEntry => ({
      searchText: `${p.name} ${p.type} planet`.toLowerCase(),
      exactTerms: [p.name.toLowerCase()],
      name: p.name,
      meta: `Planet · ${p.a.toFixed(2)} AU`,
      color: p.orbitColor,
      rank: 1,
      body: { kind: 'planet', data: p },
    })),
    ...satellites.map((s): SearchEntry => {
      const pName = planetById.get(s.planetId)?.name ?? s.planetId;
      return {
        searchText: `${s.name} ${s.designation} ${pName} ${s.group} moon satellite`.toLowerCase(),
        exactTerms: [s.name.toLowerCase(), s.designation.toLowerCase(), s.id.toLowerCase()],
        name: s.name,
        meta: `${s.designation} · ${pName} Moon · ${Math.round(s.aKm).toLocaleString()} km`,
        color: s.color,
        rank: 1.5,
        body: { kind: 'satellite', data: s },
      };
    }),
    ...dwarfs.map((d): SearchEntry => ({
      searchText: `${d.name} ${d.designation} ${d.dynClass} ${d.catalogueMatch ?? ''} dwarf`.toLowerCase(),
      exactTerms: [d.name.toLowerCase(), d.id.toLowerCase(), ...(d.catalogueMatch ? [d.catalogueMatch.toLowerCase()] : [])],
      name: d.name,
      meta: `${d.iau ? 'IAU Dwarf' : 'Dwarf Cand.'} · ${d.a.toFixed(1)} AU`,
      color: d.orbitColor,
      rank: 2,
      body: { kind: 'dwarf', data: d },
    })),
    ...tnos.map((t, index): SearchEntry => {
      const aliasList = t.aliases ?? [];
      const paperId = aliasList.find((a) => a.startsWith('decam_') || a.startsWith('north_'));
      const aliasNote = paperId ? ` · ${paperId}` : aliasList.length ? ` · ${aliasList[0]}` : '';
      return {
        searchText: `${t.lbl} ${t.id} ${t.fmg ?? ''} ${t.mpc ?? ''} ${aliasList.join(' ')} ${t.altIds?.join(' ') ?? ''} ${t.dyn ?? ''} ${t.ds} ${t.osId ?? ''} ${t.itf ?? ''}`.toLowerCase(),
        exactTerms: [
          t.lbl.toLowerCase(),
          t.id.toLowerCase(),
          ...(t.fmg ? [t.fmg.toLowerCase()] : []),
          ...(t.mpc ? [t.mpc.toLowerCase()] : []),
          ...aliasList.map((a) => a.toLowerCase()),
          ...(t.altIds ?? []).map((a) => a.toLowerCase()),
        ],
        name: t.lbl,
        meta: `${t.id}${aliasNote} · a=${t.a.toFixed(1)} AU`,
        color: getTnoColorHex(t, 'status'),
        diamond: isConfirmedStatus(t.st),
        rank: t.st === 'l2_n' ? 3 : isL2Status(t.st) ? 3.5 : t.st === 'paper1' ? 4 : t.st === 'l1' ? 5 : 6,
        body: { kind: 'tno', data: t, index },
      };
    }),
  ];

  const searchInput = document.getElementById('search-input') as HTMLInputElement;
  const searchDropdown = document.getElementById('search-results')!;
  let searchMatches: SearchEntry[] = [];
  let activeSearchIdx = 0;

  const chooseSearchEntry = (entry: SearchEntry) => {
    if (entry.body.kind === 'satellite') {
      ensureSatellitesVisible();
    }
    if (entry.body.kind === 'tno' && !entry.body.data.ok && !filterState.includeAuditFailed) {
      filterState.includeAuditFailed = true;
      chkAudit.checked = true;
      syncFilters();
    }
    scene.selectBody(entry.body, true);
    searchDropdown.classList.add('hidden');
    searchInput.blur();
  };

  const renderSearchDropdown = () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      searchDropdown.classList.add('hidden');
      searchMatches = [];
      return;
    }
    const tokens = q.split(/\s+/);
    const hits = searchIndex.filter((e) => tokens.every((tok) => e.searchText.includes(tok)));
    hits.sort((a, b) => {
      const aExact = a.exactTerms.some((term) => term === q) ? 0 : a.exactTerms.some((term) => term.startsWith(q)) ? 1 : 2;
      const bExact = b.exactTerms.some((term) => term === q) ? 0 : b.exactTerms.some((term) => term.startsWith(q)) ? 1 : 2;
      return aExact - bExact || a.rank - b.rank;
    });
    searchMatches = hits.slice(0, 18);
    activeSearchIdx = 0;

    if (searchMatches.length === 0) {
      searchDropdown.innerHTML = `<div class="search-item"><span class="search-meta">No matching bodies found</span></div>`;
      searchDropdown.classList.remove('hidden');
      return;
    }

    searchDropdown.innerHTML = searchMatches
      .map(
        (m, idx) => `
        <div class="search-item ${idx === 0 ? 'active' : ''}" data-idx="${idx}">
          <div class="search-item-main">
            <span class="search-dot ${m.diamond ? 'diamond' : ''}" style="background:${m.color}"></span>
            <span class="search-name">${esc(m.name)}</span>
          </div>
          <span class="search-meta">${esc(m.meta)}</span>
        </div>`
      )
      .join('');
    searchDropdown.classList.remove('hidden');

    searchDropdown.querySelectorAll<HTMLElement>('.search-item[data-idx]').forEach((el) => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        chooseSearchEntry(searchMatches[Number(el.dataset.idx)]);
      });
    });
  };

  searchInput.addEventListener('input', renderSearchDropdown);
  searchInput.addEventListener('focus', renderSearchDropdown);
  searchInput.addEventListener('blur', () => {
    setTimeout(() => searchDropdown.classList.add('hidden'), 140);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && searchMatches.length) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx + 1) % searchMatches.length;
      searchDropdown.querySelectorAll('.search-item').forEach((el, i) => el.classList.toggle('active', i === activeSearchIdx));
    } else if (e.key === 'ArrowUp' && searchMatches.length) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx - 1 + searchMatches.length) % searchMatches.length;
      searchDropdown.querySelectorAll('.search-item').forEach((el, i) => el.classList.toggle('active', i === activeSearchIdx));
    } else if (e.key === 'Enter' && searchMatches.length) {
      e.preventDefault();
      chooseSearchEntry(searchMatches[activeSearchIdx]);
    } else if (e.key === 'Escape') {
      searchDropdown.classList.add('hidden');
      searchInput.blur();
    }
  });

  // Info Modal
  const infoModal = document.getElementById('info-modal')!;
  document.getElementById('btn-info')?.addEventListener('click', () => infoModal.classList.remove('hidden'));
  document.getElementById('btn-close-modal')?.addEventListener('click', () => infoModal.classList.add('hidden'));
  infoModal.addEventListener('click', (e) => {
    if (e.target === infoModal) infoModal.classList.add('hidden');
  });

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === '/') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (e.key === ' ') {
      e.preventDefault();
      setPlayUI(!scene.getPlaying());
    } else if (e.key === 'l' || e.key === 'L') {
      setScale(scene.getScaleMode() === 'linear' ? 'compressed' : 'linear');
    } else if (e.key === 'd' || e.key === 'D') {
      btnToggleDiagram.click();
    } else if (e.key === 'c' || e.key === 'C') {
      btnToggleLeft.click();
    } else if (e.key === 'Escape') {
      if (!infoModal.classList.contains('hidden')) {
        infoModal.classList.add('hidden');
      } else {
        scene.selectBody(null);
      }
    }
  });

  // Suppress unused import check for color maps referenced dynamically
  void DYN_COLORS;
  void DATASET_COLORS;

  // Initial sync & hide loading overlay
  updateTimeReadout(MJD_TODAY);
  syncFilters();

  const loadingEl = document.getElementById('loading-screen')!;
  loadingEl.classList.add('fade-out');
  setTimeout(() => loadingEl.remove(), 450);
}

bootstrap().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-text');
  if (el) el.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
});
