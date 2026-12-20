import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  MJD_J2000,
  MJD_TODAY,
  buildOrbitCache,
  buildSatelliteOrbitCache,
  equatorialToEclipticThree,
  evaluateCachePosition,
  evaluateCacheState,
  evaluatePlanetState,
  evaluateSatelliteState,
  mapRadius,
  mapVector3,
  sampleOrbitPositions,
  type OrbitCache,
  type OrbitalState,
  type SatelliteOrbitCache,
  type SatelliteState,
} from './astronomy';
import { getTnoColorHex, getTnoColorRgb, isConfirmedStatus } from './colors';
import { createGlowTexture, createPlanetTexture, createRingTexture } from './textures';
import type {
  DwarfData,
  FilterState,
  LayerState,
  PlanetData,
  SatelliteData,
  ScaleMode,
  SelectableBody,
  SunData,
  TnoData,
} from './types';

interface PlanetNode {
  data: PlanetData;
  group: THREE.Group;
  mesh: THREE.Mesh;
  orbitLine: THREE.Line;
  orbitCache: OrbitCache;
  linearPos: THREE.Vector3;
  scaledPos: THREE.Vector3;
  state: OrbitalState;
  relRadius: number;
}

interface DwarfNode {
  data: DwarfData;
  group: THREE.Group;
  mesh: THREE.Mesh;
  halo: THREE.Sprite;
  orbitLine: THREE.Line;
  orbitCache: OrbitCache;
  linearPos: THREE.Vector3;
  scaledPos: THREE.Vector3;
  state: OrbitalState;
  relRadius: number;
}

interface SatelliteNode {
  data: SatelliteData;
  parentPlanet: PlanetNode;
  system: PlanetSatelliteSystem;
  group: THREE.Group;
  mesh: THREE.Mesh;
  halo: THREE.Sprite;
  orbitLine: THREE.Line;
  orbitCache: SatelliteOrbitCache;
  state: SatelliteState;
  localOffset: THREE.Vector3;
  worldPos: THREE.Vector3;
  relSize: number;
}

interface PlanetSatelliteSystem {
  planet: PlanetNode;
  rootGroup: THREE.Group;
  satellites: SatelliteNode[];
  uFloor: number;
  uMax: number;
  rStart: number;
  rOuter: number;
  lastRStart: number;
  lastROuter: number;
  visibleInView: boolean;
}

interface PinnedOrbitEntry {
  key: string;
  label: string;
  color: string;
  body: SelectableBody;
  cache: OrbitCache | null;
  satelliteNode: SatelliteNode | null;
  line: THREE.Line;
}

interface CameraAnim {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

export interface SceneCallbacks {
  onSelect: (body: SelectableBody | null) => void;
  onHover: (body: SelectableBody | null, clientX: number, clientY: number) => void;
  onTelemetryTick: (mjd: number) => void;
}

const TNO_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aShape;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uScaleBoost;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vShape = aShape;
    if (aAlpha <= 0.01) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float dist = max(1.0, -mvPos.z);
    // Gentle perspective falloff clamped so distant TNOs stay crisp & clickable
    float size = aSize * uScaleBoost * (150.0 / pow(dist, 0.52));
    gl_PointSize = clamp(size, aSize * 1.15, aSize * 5.2) * uPixelRatio;
  }
`;

const TNO_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r = length(uv);
    if (r > 1.0) discard;

    float alpha = 0.0;
    vec3 col = vColor;

    if (vShape > 0.5 && vShape < 1.5) {
      // L2 confirmed object: luminous 4-point diamond + bright white core
      float d = abs(uv.x) + abs(uv.y);
      float core = smoothstep(0.62, 0.14, d);
      float glow = exp(-r * r * 3.8) * 0.65;
      alpha = clamp(core + glow, 0.0, 1.0);
      col = mix(vColor, vec3(1.0, 0.98, 0.90), smoothstep(0.38, 0.05, d) * 0.72);
    } else if (vShape >= 1.5) {
      // L1 candidate: bright core with subtle crisp ring
      float core = smoothstep(0.46, 0.14, r);
      float ring = smoothstep(0.14, 0.0, abs(r - 0.68)) * 0.62;
      float glow = exp(-r * r * 4.5) * 0.35;
      alpha = clamp(core + ring + glow, 0.0, 1.0);
      col = mix(vColor, vec3(0.92, 0.98, 1.0), core * 0.45);
    } else {
      // Known / other TNO: crisp astronomical point with soft halo
      float core = smoothstep(0.54, 0.14, r);
      float halo = exp(-r * r * 5.2) * 0.42;
      alpha = clamp(core + halo, 0.0, 1.0);
      col = mix(vColor, vec3(1.0), core * 0.25);
    }

    gl_FragColor = vec4(col, alpha * vAlpha);
  }
`;

const SUN_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  void main() {
    vec3 p = normalize(vPos) * 4.5 + vec3(uTime * 0.12, uTime * 0.08, -uTime * 0.1);
    float n = noise(p) * 0.55 + noise(p * 2.2 - uTime * 0.15) * 0.3 + noise(p * 4.8) * 0.15;
    float fresnel = pow(1.0 - max(0.0, dot(vNormal, vec3(0.0, 0.0, 1.0))), 1.7);
    vec3 coreCol = vec3(1.0, 0.96, 0.80);
    vec3 midCol = vec3(1.0, 0.68, 0.18);
    vec3 edgeCol = vec3(0.95, 0.32, 0.05);
    vec3 col = mix(midCol, coreCol, smoothstep(0.32, 0.78, n));
    col = mix(col, edgeCol, fresnel * 0.72);
    gl_FragColor = vec4(col * 1.15, 1.0);
  }
`;

const GRID_RINGS_AU = [1, 5, 10, 20, 30, 40, 50, 100, 250, 500, 1000];
const LABELED_RINGS_AU = new Set([10, 30, 50, 100, 250, 500, 1000]);
const EARTH_RADIUS_KM = 6371.0;

/** Unified relative visual radius shared across all major & dwarf planets (Earth = 1.0, disk area ∝ physical radius) */
function computeRelativeBodyRadius(radiusKm: number): number {
  return Math.sqrt(Math.max(1, radiusKm) / EARTH_RADIUS_KM);
}

// Visual outer radius budget [Linear AU, Compressed Log] per planet so satellite systems stay inside neighboring orbits
const PLANET_SAT_BUDGET: Record<string, [number, number]> = {
  earth: [0.22, 1.9],
  mars: [0.34, 2.6],
  jupiter: [2.85, 6.2],
  saturn: [3.5, 6.4],
  uranus: [5.0, 6.2],
  neptune: [5.6, 6.6],
};

export class SolarSystemScene {
  private container: HTMLElement;
  private labelsLayer: HTMLElement;
  private callbacks: SceneCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private sunData: SunData;
  private sunGroup: THREE.Group;
  private sunMat: THREE.ShaderMaterial;
  private sunGlowInner: THREE.Sprite;
  private sunGlowOuter: THREE.Sprite;

  private planetNodes: PlanetNode[] = [];
  private dwarfNodes: DwarfNode[] = [];
  private satelliteSystems: PlanetSatelliteSystem[] = [];
  private satelliteNodeById = new Map<string, SatelliteNode>();

  private tnos: TnoData[] = [];
  private tnoCaches: OrbitCache[] = [];
  private tnoLinearPos: Float32Array;
  private tnoScaledPos: Float32Array;
  private tnoVisibleMask: Uint8Array;
  private tnoPoints: THREE.Points;
  private tnoGeom: THREE.BufferGeometry;
  private tnoMat: THREE.ShaderMaterial;

  // Groups for layer toggles
  private planetsGroup = new THREE.Group();
  private planetOrbitsGroup = new THREE.Group();
  private satellitesGroup = new THREE.Group();
  private dwarfsGroup = new THREE.Group();
  private dwarfOrbitsGroup = new THREE.Group();
  private gridGroup = new THREE.Group();
  private l2OrbitsLine: THREE.LineSegments | null = null;

  // Grid dynamic references
  private gridRings: Array<{ au: number; line: THREE.Line }> = [];
  private kuiperBeltMesh!: THREE.Mesh;

  // Selection, Hover, Pinned overlays
  private selectedBody: SelectableBody | null = null;
  private hoveredBody: SelectableBody | null = null;
  private trackingBody = false;

  private selectedOrbitLine: THREE.Line;
  private selectedDropLine: THREE.Line;
  private selectedReticle: THREE.Sprite;
  private periMarker: THREE.Mesh;
  private aphMarker: THREE.Mesh;
  private hoverOrbitLine: THREE.Line;
  private hoverReticle: THREE.Sprite;
  private pinnedOrbits = new Map<string, PinnedOrbitEntry>();
  private pinnedGroup = new THREE.Group();

  // Simulation state
  private currentMjd = MJD_TODAY;
  private isPlaying = false;
  private speedDaysPerSec = 365.25;
  private timeDir = 1;

  // Scale morphing state (0 = linear AU, 1 = compressed log)
  private targetScaleMode: ScaleMode = 'linear';
  private scaleBlend = 0;

  // Filters & layers
  private filterState: FilterState;
  private layerState: LayerState;

  // Camera animation
  private cameraAnim: CameraAnim | null = null;

  // Pointer interaction state
  private pointerDownPos = { x: 0, y: 0 };
  private isDragging = false;
  private lastHoverCheck = 0;

  // Label DOM elements cache
  private labelElements = new Map<string, HTMLDivElement>();
  private clock = new THREE.Clock();
  private rafId = 0;
  private lastTelemetryEmit = 0;

  // Reusable math temporaries
  private tmpVec3 = new THREE.Vector3();
  private tmpArr3: [number, number, number] = [0, 0, 0];

  constructor(
    container: HTMLElement,
    labelsLayer: HTMLElement,
    sunData: SunData,
    planets: PlanetData[],
    satellites: SatelliteData[],
    satellitesEpochMjd: number,
    dwarfs: DwarfData[],
    tnos: TnoData[],
    filterState: FilterState,
    layerState: LayerState,
    callbacks: SceneCallbacks
  ) {
    this.container = container;
    this.labelsLayer = labelsLayer;
    this.sunData = sunData;
    this.tnos = tnos;
    this.filterState = filterState;
    this.layerState = layerState;
    this.callbacks = callbacks;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#03060e');

    this.camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.04,
      25000
    );
    this.camera.position.set(62, 58, 92);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 1.05;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = 0.16;
    this.controls.maxDistance = 4200;
    this.controls.target.set(0, 0, 0);

    // Lighting
    const ambient = new THREE.AmbientLight('#9cb4e8', 0.42);
    this.scene.add(ambient);
    const sunLight = new THREE.PointLight('#fff6e0', 2.8, 0, 0);
    sunLight.position.set(0, 0, 0);
    this.scene.add(sunLight);

    // Build Starfield + Galactic Band
    this.buildStarfield();

    // Build Sun
    const sunBundle = this.buildSun();
    this.sunGroup = sunBundle.group;
    this.sunMat = sunBundle.mat;
    this.sunGlowInner = sunBundle.glowInner;
    this.sunGlowOuter = sunBundle.glowOuter;
    this.scene.add(this.sunGroup);

    // Build Ecliptic Reference Grid
    this.buildEclipticGrid();
    this.scene.add(this.gridGroup);

    // Build Planets
    this.scene.add(this.planetOrbitsGroup);
    this.scene.add(this.planetsGroup);
    this.buildPlanets(planets);

    // Build Major Planet Satellites (off by default via layerState.satellites)
    this.scene.add(this.satellitesGroup);
    this.buildSatellites(satellites, satellitesEpochMjd);

    // Build 15 Dwarf Planets
    this.scene.add(this.dwarfOrbitsGroup);
    this.scene.add(this.dwarfsGroup);
    this.buildDwarfs(dwarfs);

    // Build 2,128 Catalogue TNOs
    this.tnoLinearPos = new Float32Array(tnos.length * 3);
    this.tnoScaledPos = new Float32Array(tnos.length * 3);
    this.tnoVisibleMask = new Uint8Array(tnos.length);
    const tnoBundle = this.buildTnoCloud();
    this.tnoPoints = tnoBundle.points;
    this.tnoGeom = tnoBundle.geom;
    this.tnoMat = tnoBundle.mat;
    this.scene.add(this.tnoPoints);

    // Pinned Orbits Group
    this.scene.add(this.pinnedGroup);

    // Selection & Hover Visualizers
    this.selectedOrbitLine = this.createDynamicOrbitLine('#fbbf24', 0.95);
    this.selectedOrbitLine.visible = false;
    this.scene.add(this.selectedOrbitLine);

    this.hoverOrbitLine = this.createDynamicOrbitLine('#e2e8f0', 0.45);
    this.hoverOrbitLine.visible = false;
    this.scene.add(this.hoverOrbitLine);

    const dropGeom = new THREE.BufferGeometry();
    dropGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.selectedDropLine = new THREE.Line(
      dropGeom,
      new THREE.LineDashedMaterial({
        color: '#94a3b8',
        transparent: true,
        opacity: 0.55,
        dashSize: 0.9,
        gapSize: 0.6,
      })
    );
    this.selectedDropLine.visible = false;
    this.scene.add(this.selectedDropLine);

    const reticleTex = createGlowTexture('rgba(255,255,255,0)', 'rgba(251,191,36,0.9)', 'rgba(251,191,36,0.18)');
    this.selectedReticle = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: reticleTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.selectedReticle.visible = false;
    this.scene.add(this.selectedReticle);

    const hoverRetTex = createGlowTexture('rgba(255,255,255,0)', 'rgba(226,232,240,0.75)', 'rgba(148,163,184,0.12)');
    this.hoverReticle = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: hoverRetTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.hoverReticle.visible = false;
    this.scene.add(this.hoverReticle);

    const nodeGeom = new THREE.OctahedronGeometry(1, 0);
    this.periMarker = new THREE.Mesh(
      nodeGeom,
      new THREE.MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.9 })
    );
    this.periMarker.visible = false;
    this.scene.add(this.periMarker);

    this.aphMarker = new THREE.Mesh(
      nodeGeom,
      new THREE.MeshBasicMaterial({ color: '#f43f5e', transparent: true, opacity: 0.9 })
    );
    this.aphMarker.visible = false;
    this.scene.add(this.aphMarker);

    // Apply initial positions, filters, colors, and layers
    this.updateAllPositions(this.currentMjd);
    this.applyFiltersAndColors();
    this.applyLayerVisibility();

    // Events
    this.bindEvents();
    this.animate();
  }

  private buildStarfield(): void {
    const count = 4200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    // Deterministic pseudo-random starfield + Galactic plane concentration (inclined 60.2 deg)
    let seed = 421987;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const galTilt = THREE.MathUtils.degToRad(60.2);
    const galNode = THREE.MathUtils.degToRad(282.8);
    const rotMat = new THREE.Matrix4()
      .makeRotationY(galNode)
      .multiply(new THREE.Matrix4().makeRotationX(galTilt));
    const v = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const inBand = i < 1400;
      const radius = 9000 + rand() * 3000;
      if (inBand) {
        const lon = rand() * Math.PI * 2;
        // Gaussian-like spread around Galactic plane
        const lat = (rand() + rand() + rand() - 1.5) * 0.22;
        v.set(
          radius * Math.cos(lat) * Math.cos(lon),
          radius * Math.sin(lat),
          radius * Math.cos(lat) * Math.sin(lon)
        ).applyMatrix4(rotMat);
      } else {
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        v.set(radius * s * Math.cos(phi), radius * u, radius * s * Math.sin(phi));
      }
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = v.y;
      positions[i * 3 + 2] = v.z;

      // Realistic stellar spectral tints
      const t = rand();
      const brightness = inBand ? 0.22 + rand() * 0.38 : 0.28 + rand() * 0.65;
      if (t < 0.2) {
        // Blue-white B/A star
        colors[i * 3] = 0.72 * brightness;
        colors[i * 3 + 1] = 0.85 * brightness;
        colors[i * 3 + 2] = 1.0 * brightness;
      } else if (t < 0.75) {
        // White / F/G star
        colors[i * 3] = 0.95 * brightness;
        colors[i * 3 + 1] = 0.96 * brightness;
        colors[i * 3 + 2] = 1.0 * brightness;
      } else {
        // Warm K/M star
        colors[i * 3] = 1.0 * brightness;
        colors[i * 3 + 1] = 0.82 * brightness;
        colors[i * 3 + 2] = 0.64 * brightness;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.65,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const stars = new THREE.Points(geom, mat);
    stars.frustumCulled = false;
    this.scene.add(stars);
  }

  private buildSun() {
    const group = new THREE.Group();
    const geom = new THREE.SphereGeometry(1, 48, 32);
    const mat = new THREE.ShaderMaterial({
      vertexShader: SUN_VERTEX_SHADER,
      fragmentShader: SUN_FRAGMENT_SHADER,
      uniforms: { uTime: { value: 0 } },
    });
    const mesh = new THREE.Mesh(geom, mat);
    group.add(mesh);

    const innerTex = createGlowTexture('#ffffff', 'rgba(255,214,102,0.85)', 'rgba(251,146,60,0.22)');
    const glowInner = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: innerTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glowInner.scale.set(4.5, 4.5, 1);
    group.add(glowInner);

    const outerTex = createGlowTexture('rgba(255,210,120,0.45)', 'rgba(245,158,11,0.16)', 'rgba(180,83,9,0.03)');
    const glowOuter = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: outerTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glowOuter.scale.set(14, 14, 1);
    group.add(glowOuter);

    return { group, mat, glowInner, glowOuter };
  }

  private buildEclipticGrid(): void {
    const segs = 128;
    for (const au of GRID_RINGS_AU) {
      const pts = new Float32Array((segs + 1) * 3);
      for (let i = 0; i <= segs; i++) {
        const th = (i / segs) * Math.PI * 2;
        pts[i * 3] = Math.cos(th) * au;
        pts[i * 3 + 1] = 0;
        pts[i * 3 + 2] = Math.sin(th) * au;
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const isMajor = au === 30 || au === 50 || au === 100 || au === 500 || au === 1000;
      const mat = new THREE.LineBasicMaterial({
        color: au === 30 ? '#3b82f6' : au === 50 ? '#38bdf8' : '#334155',
        transparent: true,
        opacity: au === 30 ? 0.22 : isMajor ? 0.24 : 0.12,
        depthWrite: false,
      });
      const line = new THREE.Line(geom, mat);
      this.gridRings.push({ au, line });
      this.gridGroup.add(line);
    }

    // Subtle Classical Kuiper Belt shaded torus (40 - 48 AU)
    const kbGeom = new THREE.RingGeometry(40, 48, 128);
    kbGeom.rotateX(-Math.PI / 2);
    const kbMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.kuiperBeltMesh = new THREE.Mesh(kbGeom, kbMat);
    this.kuiperBeltMesh.position.y = -0.02;
    this.gridGroup.add(this.kuiperBeltMesh);

    // Cardinal ecliptic longitude axes (Vernal equinox +X, 90 deg -Z)
    const axisLen = 1000;
    const axPts = new Float32Array([
      -axisLen, 0, 0, axisLen, 0, 0,
      0, 0, -axisLen, 0, 0, axisLen,
    ]);
    const axGeom = new THREE.BufferGeometry();
    axGeom.setAttribute('position', new THREE.BufferAttribute(axPts, 3));
    const axLines = new THREE.LineSegments(
      axGeom,
      new THREE.LineBasicMaterial({
        color: '#334155',
        transparent: true,
        opacity: 0.15,
        depthWrite: false,
      })
    );
    this.gridGroup.add(axLines);
  }

  private updateEclipticGridScale(): void {
    const segs = 128;
    for (const item of this.gridRings) {
      const r = mapRadius(item.au, this.scaleBlend);
      const attr = item.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i <= segs; i++) {
        const th = (i / segs) * Math.PI * 2;
        arr[i * 3] = Math.cos(th) * r;
        arr[i * 3 + 2] = Math.sin(th) * r;
      }
      attr.needsUpdate = true;
    }

    // Rebuild Kuiper belt ring radii cleanly
    const rIn = mapRadius(40, this.scaleBlend);
    const rOut = mapRadius(48, this.scaleBlend);
    const newGeom = new THREE.RingGeometry(rIn, rOut, 128);
    newGeom.rotateX(-Math.PI / 2);
    this.kuiperBeltMesh.geometry.dispose();
    this.kuiperBeltMesh.geometry = newGeom;
  }

  private buildPlanets(planets: PlanetData[]): void {
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (const p of planets) {
      const group = new THREE.Group();
      const tiltGroup = new THREE.Group();
      if (p.poleRaDeg !== undefined && p.poleDecDeg !== undefined) {
        const [px, py, pz] = equatorialToEclipticThree(p.poleRaDeg, p.poleDecDeg);
        tiltGroup.quaternion.setFromUnitVectors(upAxis, new THREE.Vector3(px, py, pz).normalize());
      } else {
        tiltGroup.rotation.z = THREE.MathUtils.degToRad(p.axialTiltDeg);
      }
      group.add(tiltGroup);

      const relRadius = computeRelativeBodyRadius(p.radiusKm);
      const tex = createPlanetTexture(p.id, p.color);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(1, 36, 24),
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: p.type === 'terrestrial' ? 0.78 : 0.62,
          metalness: 0.04,
          emissive: new THREE.Color(p.color),
          emissiveIntensity: 0.24,
        })
      );
      tiltGroup.add(mesh);

      // Subtle atmospheric rim halo for Earth, Saturn, Uranus, Neptune
      if (p.id === 'earth' || p.type !== 'terrestrial') {
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: createGlowTexture(p.color, p.color, 'rgba(0,0,0,0)'),
            transparent: true,
            opacity: 0.34,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.scale.set(3.4, 3.4, 1);
        group.add(halo);
      }

      // Planetary rings (Saturn & Uranus) lying in the true J2000 equatorial plane
      if (p.rings) {
        const rGeom = new THREE.RingGeometry(p.rings.inner, p.rings.outer, 96);
        const pos = rGeom.attributes.position;
        const uv = rGeom.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const rad = Math.hypot(x, y);
          const u = (rad - p.rings.inner) / (p.rings.outer - p.rings.inner);
          uv.setXY(i, u, 0.5);
        }
        rGeom.rotateX(-Math.PI / 2);
        const ringMesh = new THREE.Mesh(
          rGeom,
          new THREE.MeshBasicMaterial({
            map: createRingTexture(p.id),
            transparent: true,
            opacity: p.rings.opacity,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        tiltGroup.add(ringMesh);
      }

      this.planetsGroup.add(group);

      // Orbit curve
      const wDeg = p.wBar - p.node;
      const cache = buildOrbitCache(p.a, p.e, p.i, p.node, wDeg, p.L - p.wBar, false);
      const pts = sampleOrbitPositions(cache, 180, 0);
      const oGeom = new THREE.BufferGeometry();
      oGeom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const oLine = new THREE.Line(
        oGeom,
        new THREE.LineBasicMaterial({
          color: p.orbitColor,
          transparent: true,
          opacity: p.id === 'neptune' ? 0.65 : p.type === 'terrestrial' ? 0.36 : 0.48,
          depthWrite: false,
        })
      );
      this.planetOrbitsGroup.add(oLine);

      const state = evaluatePlanetState(p, this.currentMjd);
      this.planetNodes.push({
        data: p,
        group,
        mesh,
        orbitLine: oLine,
        orbitCache: cache,
        linearPos: new THREE.Vector3(state.x, state.y, state.z),
        scaledPos: new THREE.Vector3(state.x, state.y, state.z),
        state,
        relRadius,
      });
    }
  }

  private buildSatellites(satellites: SatelliteData[], epochMjd: number): void {
    const planetById = new Map(this.planetNodes.map((p) => [p.data.id, p]));
    const byPlanet = new Map<string, SatelliteData[]>();
    for (const sat of satellites) {
      const list = byPlanet.get(sat.planetId) ?? [];
      list.push(sat);
      byPlanet.set(sat.planetId, list);
    }

    const haloTex = createGlowTexture('rgba(255,255,255,0.88)', 'rgba(255,255,255,0.38)', 'rgba(255,255,255,0)');
    const sphereGeom = new THREE.SphereGeometry(1, 22, 16);

    for (const [planetId, list] of byPlanet) {
      const parent = planetById.get(planetId);
      if (!parent) continue;

      const rootGroup = new THREE.Group();
      rootGroup.position.copy(parent.scaledPos);
      this.satellitesGroup.add(rootGroup);

      let uMin = Infinity;
      let uMax = 0;
      for (const sat of list) {
        const qRp = (sat.aKm * (1 - sat.e)) / parent.data.radiusKm;
        const QRp = (sat.aKm * (1 + sat.e)) / parent.data.radiusKm;
        uMin = Math.min(uMin, Math.log(1 + qRp / 2.0));
        uMax = Math.max(uMax, Math.log(1 + QRp / 2.0));
      }

      const sys: PlanetSatelliteSystem = {
        planet: parent,
        rootGroup,
        satellites: [],
        uFloor: Math.max(0, uMin - 0.14),
        uMax: Math.max(uMin + 0.25, uMax),
        rStart: parent.relRadius * 0.12,
        rOuter: parent.relRadius * 0.4,
        lastRStart: -1,
        lastROuter: -1,
        visibleInView: true,
      };

      for (const sat of list) {
        const group = new THREE.Group();
        const tex = createPlanetTexture(sat.id, sat.color);
        const mesh = new THREE.Mesh(
          sphereGeom,
          new THREE.MeshStandardMaterial({
            map: tex,
            roughness: sat.id === 'titan' ? 0.58 : sat.id === 'enceladus' || sat.id === 'europa' ? 0.48 : 0.78,
            metalness: 0.04,
            emissive: new THREE.Color(sat.color),
            emissiveIntensity: sat.rounded ? 0.34 : 0.28,
          })
        );
        if (!sat.rounded) {
          mesh.scale.set(1.22, 0.82, 0.94);
        }
        group.add(mesh);

        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: haloTex,
            color: new THREE.Color(sat.id === 'titan' ? '#f59e0b' : sat.orbitColor),
            transparent: true,
            opacity: sat.id === 'titan' ? 0.65 : sat.rounded ? 0.46 : 0.32,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.scale.set(sat.id === 'titan' ? 3.8 : 3.1, sat.id === 'titan' ? 3.8 : 3.1, 1);
        group.add(halo);
        rootGroup.add(group);

        const segs = 128;
        const oGeom = new THREE.BufferGeometry();
        oGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segs + 1) * 3), 3));
        const orbitLine = new THREE.Line(
          oGeom,
          new THREE.LineBasicMaterial({
            color: sat.orbitColor,
            transparent: true,
            opacity: sat.rounded ? 0.36 : 0.25,
            depthWrite: false,
          })
        );
        orbitLine.frustumCulled = false;
        rootGroup.add(orbitLine);

        const orbitCache = buildSatelliteOrbitCache(sat, epochMjd);
        const state = evaluateSatelliteState(orbitCache, this.currentMjd, parent.data.radiusKm);

        // Visual sphere radius as fraction of parent planet visual radius
        let relSize = 0.12;
        if (sat.id === 'moon') {
          relSize = 0.27;
        } else {
          const logR = Math.log10(Math.max(4, sat.radiusKm));
          const t = Math.max(0, Math.min(1, (logR - 0.8) / (3.45 - 0.8)));
          relSize = 0.068 + t * 0.135;
        }

        const node: SatelliteNode = {
          data: sat,
          parentPlanet: parent,
          system: sys,
          group,
          mesh,
          halo,
          orbitLine,
          orbitCache,
          state,
          localOffset: new THREE.Vector3(),
          worldPos: new THREE.Vector3(),
          relSize,
        };
        sys.satellites.push(node);
        this.satelliteNodeById.set(sat.id, node);
      }

      this.satelliteSystems.push(sys);
    }
  }

  /** Map a planet-centric physical vector (km, Three.js coords) into compressed visual offset from parent planet */
  private mapSatelliteLocalOffset(
    sys: PlanetSatelliteSystem,
    xKm: number,
    yKm: number,
    zKm: number,
    out: [number, number, number]
  ): void {
    const rKm = Math.hypot(xKm, yKm, zKm);
    if (rKm < 1e-6) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      return;
    }

    let rScene: number;
    if (sys.satellites.length === 1) {
      const sat = sys.satellites[0].data;
      const rMid = sys.rStart + (sys.rOuter - sys.rStart) * 0.85;
      rScene = Math.max(sys.rStart * 1.04, rMid * (rKm / sat.aKm));
    } else {
      const rRp = rKm / sys.planet.data.radiusKm;
      const u = Math.log(1 + rRp / 2.0);
      const span = Math.max(0.2, sys.uMax - sys.uFloor);
      const t = Math.max(0, (u - sys.uFloor) / span);
      rScene = sys.rStart + t * (sys.rOuter - sys.rStart);
    }

    const scale = rScene / rKm;
    out[0] = xKm * scale;
    out[1] = yKm * scale;
    out[2] = zKm * scale;
  }

  /** Sample a satellite's visual orbit curve (either in parent-local or world coordinates) */
  private sampleSatelliteOrbit(
    node: SatelliteNode,
    segments: number,
    worldSpace: boolean,
    target: Float32Array
  ): void {
    const cache = node.orbitCache;
    const sys = node.system;
    const ox = worldSpace ? node.parentPlanet.scaledPos.x : 0;
    const oy = worldSpace ? node.parentPlanet.scaledPos.y : 0;
    const oz = worldSpace ? node.parentPlanet.scaledPos.z : 0;
    const tmp = this.tmpArr3;

    for (let k = 0; k <= segments; k++) {
      const E = (k / segments) * 2 * Math.PI;
      const xOrb = cache.aKm * (Math.cos(E) - cache.e);
      const yOrb = cache.bSemiKm * Math.sin(E);
      const lx = xOrb * cache.px + yOrb * cache.qx;
      const ly = xOrb * cache.py + yOrb * cache.qy;
      const lz = xOrb * cache.pz + yOrb * cache.qz;
      this.mapSatelliteLocalOffset(sys, lx, ly, lz, tmp);
      const idx = k * 3;
      target[idx] = ox + tmp[0];
      target[idx + 1] = oy + tmp[1];
      target[idx + 2] = oz + tmp[2];
    }
  }

  private hasActiveSatelliteOverlay(): boolean {
    if (this.layerState.satellites) return true;
    if (this.selectedBody?.kind === 'satellite') return true;
    if (this.hoveredBody?.kind === 'satellite') return true;
    for (const entry of this.pinnedOrbits.values()) {
      if (entry.satelliteNode) return true;
    }
    return false;
  }

  /** Re-evaluate satellite Keplerian states and update their local/world positions */
  private updateSatellitePositions(mjd: number): void {
    if (!this.hasActiveSatelliteOverlay()) return;
    const tmp = this.tmpArr3;
    for (const sys of this.satelliteSystems) {
      sys.rootGroup.position.copy(sys.planet.scaledPos);
      const parentRadiusKm = sys.planet.data.radiusKm;
      for (const sat of sys.satellites) {
        sat.state = evaluateSatelliteState(sat.orbitCache, mjd, parentRadiusKm);
        this.mapSatelliteLocalOffset(sys, sat.state.xKm, sat.state.yKm, sat.state.zKm, tmp);
        sat.localOffset.set(tmp[0], tmp[1], tmp[2]);
        sat.group.position.copy(sat.localOffset);
        sat.worldPos.copy(sys.planet.scaledPos).add(sat.localOffset);
      }
    }
  }

  /** Recompute adaptive visual envelopes, moon scales, and orbit curves for all planet satellite systems */
  private updateSatelliteVisualLayout(forceOrbitRebuild = false): void {
    const showLayer = this.layerState.satellites;
    this.satellitesGroup.visible = showLayer;
    if (!this.hasActiveSatelliteOverlay()) return;

    const camPos = this.camera.position;
    const tmp = this.tmpArr3;
    let anyOrbitChanged = forceOrbitRebuild;

    for (const sys of this.satelliteSystems) {
      const p = sys.planet;
      sys.rootGroup.position.copy(p.scaledPos);

      const planetScale = p.group.scale.x;
      const ringMult = p.data.rings ? p.data.rings.outer : 1.0;
      const rClear = planetScale * ringMult;
      const [linBudget, logBudget] = PLANET_SAT_BUDGET[p.data.id] ?? [2.5, 5.0];
      const budget = linBudget + (logBudget - linBudget) * this.scaleBlend;

      const isTerrestrial = p.data.type === 'terrestrial';
      const isSelectedParent =
        this.selectedBody?.kind === 'satellite' && this.selectedBody.data.planetId === p.data.id;
      const hiddenFar = !isSelectedParent && isTerrestrial && this.scaleBlend < 0.25 && rClear > budget * 0.92;
      sys.visibleInView = !hiddenFar;
      sys.rootGroup.visible = showLayer && sys.visibleInView;

      const rStart = p.data.rings
        ? rClear * 1.13 + planetScale * 0.08
        : rClear * 1.24 + planetScale * 0.12;
      const spreadMult =
        p.data.id === 'earth' ? 2.4 :
        p.data.id === 'mars' ? 2.2 :
        p.data.id === 'jupiter' ? 7.2 :
        8.2;
      const rIdealOuter = rStart + planetScale * spreadMult;
      const rOuter = Math.max(rStart + planetScale * 0.58, Math.min(rIdealOuter, budget));

      sys.rStart = rStart;
      sys.rOuter = rOuter;

      const geomChanged =
        forceOrbitRebuild ||
        Math.abs(rStart - sys.lastRStart) > 1e-4 ||
        Math.abs(rOuter - sys.lastROuter) > 1e-4;

      if (geomChanged) {
        sys.lastRStart = rStart;
        sys.lastROuter = rOuter;
        anyOrbitChanged = true;
      }

      for (const sat of sys.satellites) {
        this.mapSatelliteLocalOffset(sys, sat.state.xKm, sat.state.yKm, sat.state.zKm, tmp);
        sat.localOffset.set(tmp[0], tmp[1], tmp[2]);
        sat.group.position.copy(sat.localOffset);
        sat.worldPos.copy(p.scaledPos).add(sat.localOffset);

        if (sys.rootGroup.visible) {
          const dist = camPos.distanceTo(sat.worldPos);
          const baseMoonR = planetScale * sat.relSize;
          const adaptiveMoonR = Math.max(baseMoonR * 0.65, Math.min(planetScale * 0.26, dist * 0.0024));
          const finalMoonR = Math.min(Math.max(baseMoonR, adaptiveMoonR), (rOuter - rStart) * 0.24);
          sat.group.scale.setScalar(Math.max(0.008, finalMoonR));
          sat.mesh.rotation.y += 0.007;

          if (geomChanged) {
            const attr = sat.orbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
            this.sampleSatelliteOrbit(sat, 128, false, attr.array as Float32Array);
            attr.needsUpdate = true;
          }
        }
      }
    }

    if (anyOrbitChanged) {
      if (this.selectedBody?.kind === 'satellite') {
        this.updateSelectionVisuals(true);
      }
      if (this.hoveredBody?.kind === 'satellite') {
        this.updateHoverOrbitVisual();
      }
      for (const entry of this.pinnedOrbits.values()) {
        if (entry.satelliteNode) {
          const attr = entry.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          this.sampleSatelliteOrbit(entry.satelliteNode, 256, true, attr.array as Float32Array);
          attr.needsUpdate = true;
        }
      }
    }
  }

  private buildDwarfs(dwarfs: DwarfData[]): void {
    const haloTex = createGlowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)');
    for (const d of dwarfs) {
      const group = new THREE.Group();
      const tex = createPlanetTexture(d.id, d.color);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(1, 24, 16),
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.72,
          metalness: 0.05,
          emissive: new THREE.Color(d.color),
          emissiveIntensity: 0.38,
        })
      );
      if (d.oblate) {
        mesh.scale.set(1.38, 0.72, 1.0);
      }
      group.add(mesh);

      // Luminous marker halo so all 15 dwarf planets stand out unmistakably from TNO field
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: haloTex,
          color: new THREE.Color(d.orbitColor),
          transparent: true,
          opacity: d.iau ? 0.78 : 0.56,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.scale.set(d.iau ? 4.4 : 3.6, d.iau ? 4.4 : 3.6, 1);
      group.add(halo);

      // Crisp orbital marker ring around IAU 5 dwarf planets
      if (d.iau) {
        const markerRing = new THREE.Mesh(
          new THREE.RingGeometry(1.55, 1.82, 32),
          new THREE.MeshBasicMaterial({
            color: d.orbitColor,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        markerRing.rotation.x = Math.PI / 2;
        group.add(markerRing);
      }

      this.dwarfsGroup.add(group);

      const cache = buildOrbitCache(d.a, d.e, d.i, d.node, d.argp, d.M0, d.id !== 'ceres');
      const pts = sampleOrbitPositions(cache, 220, 0);
      const oGeom = new THREE.BufferGeometry();
      oGeom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const oLine = new THREE.Line(
        oGeom,
        new THREE.LineBasicMaterial({
          color: d.orbitColor,
          transparent: true,
          opacity: d.iau ? 0.42 : 0.24,
          depthWrite: false,
        })
      );
      this.dwarfOrbitsGroup.add(oLine);

      const state = evaluateCacheState(cache, this.currentMjd - MJD_J2000, d.id !== 'ceres');
      this.dwarfNodes.push({
        data: d,
        group,
        mesh,
        halo,
        orbitLine: oLine,
        orbitCache: cache,
        linearPos: new THREE.Vector3(state.x, state.y, state.z),
        scaledPos: new THREE.Vector3(state.x, state.y, state.z),
        state,
        relRadius: computeRelativeBodyRadius(d.diameterKm * 0.5),
      });
    }
  }

  private buildTnoCloud() {
    const n = this.tnos.length;
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    const alphas = new Float32Array(n);
    const shapes = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const t = this.tnos[i];
      this.tnoCaches.push(buildOrbitCache(t.a, t.e, t.i, t.om, t.w, t.M0, true));

      // Size modulated by absolute magnitude H_V + evidence level
      const h = t.H ?? 7.6;
      const hFactor = Math.max(0.75, Math.min(1.65, 1.48 - (h - 4.0) * 0.11));
      if (isConfirmedStatus(t.st)) {
        sizes[i] = 4.6 * hFactor;
        shapes[i] = 1.0; // diamond
      } else if (t.st === 'l1') {
        sizes[i] = 3.5 * hFactor;
        shapes[i] = 2.0; // ringed
      } else {
        sizes[i] = 2.55 * hFactor;
        shapes[i] = 0.0; // circle
      }
      alphas[i] = 1.0;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.tnoScaledPos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geom.setAttribute('aShape', new THREE.BufferAttribute(shapes, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: TNO_VERTEX_SHADER,
      fragmentShader: TNO_FRAGMENT_SHADER,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uScaleBoost: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const points = new THREE.Points(geom, mat);
    points.frustumCulled = false;
    return { points, geom, mat };
  }

  private buildOrUpdateL2Orbits(): void {
    const l2Indices: number[] = [];
    for (let i = 0; i < this.tnos.length; i++) {
      const t = this.tnos[i];
      if (isConfirmedStatus(t.st) && this.tnoVisibleMask[i]) {
        l2Indices.push(i);
      }
    }
    const segs = 96;
    const totalVerts = l2Indices.length * segs * 2;
    const pos = new Float32Array(totalVerts * 3);
    const col = new Float32Array(totalVerts * 3);
    const curveTmp = new Float32Array((segs + 1) * 3);

    let ptr = 0;
    for (const idx of l2Indices) {
      const t = this.tnos[idx];
      const [cr, cg, cb] = getTnoColorRgb(t, this.filterState.colorMode);
      sampleOrbitPositions(this.tnoCaches[idx], segs, this.scaleBlend, curveTmp);
      for (let s = 0; s < segs; s++) {
        const a0 = s * 3;
        const a1 = (s + 1) * 3;
        pos[ptr] = curveTmp[a0];
        pos[ptr + 1] = curveTmp[a0 + 1];
        pos[ptr + 2] = curveTmp[a0 + 2];
        col[ptr] = cr;
        col[ptr + 1] = cg;
        col[ptr + 2] = cb;
        ptr += 3;

        pos[ptr] = curveTmp[a1];
        pos[ptr + 1] = curveTmp[a1 + 1];
        pos[ptr + 2] = curveTmp[a1 + 2];
        col[ptr] = cr;
        col[ptr + 1] = cg;
        col[ptr + 2] = cb;
        ptr += 3;
      }
    }

    if (this.l2OrbitsLine) {
      this.l2OrbitsLine.geometry.dispose();
      this.scene.remove(this.l2OrbitsLine);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.l2OrbitsLine = new THREE.LineSegments(
      geom,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    this.l2OrbitsLine.visible = this.layerState.l2Orbits;
    this.l2OrbitsLine.frustumCulled = false;
    this.scene.add(this.l2OrbitsLine);
  }

  private createDynamicOrbitLine(colorHex: string, opacity: number): THREE.Line {
    const segs = 256;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segs + 1) * 3), 3));
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.frustumCulled = false;
    return line;
  }

  /** Update orbital positions of planets, dwarfs, and all 2,128 TNOs for epoch mjd */
  public updateAllPositions(mjd: number): void {
    this.currentMjd = mjd;
    const dtDays = mjd - MJD_J2000;

    // 1. Major Planets
    for (const p of this.planetNodes) {
      p.state = evaluatePlanetState(p.data, mjd);
      p.linearPos.set(p.state.x, p.state.y, p.state.z);
      mapVector3(p.state.x, p.state.y, p.state.z, this.scaleBlend, this.tmpArr3);
      p.scaledPos.set(this.tmpArr3[0], this.tmpArr3[1], this.tmpArr3[2]);
      p.group.position.copy(p.scaledPos);
    }

    // 1b. Major Planet Satellites
    this.updateSatellitePositions(mjd);
    for (const entry of this.pinnedOrbits.values()) {
      if (entry.satelliteNode) {
        const attr = entry.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        this.sampleSatelliteOrbit(entry.satelliteNode, 256, true, attr.array as Float32Array);
        attr.needsUpdate = true;
      }
    }

    // 2. Dwarf Planets
    for (const d of this.dwarfNodes) {
      d.state = evaluateCacheState(d.orbitCache, dtDays, d.data.id !== 'ceres');
      d.linearPos.set(d.state.x, d.state.y, d.state.z);
      mapVector3(d.state.x, d.state.y, d.state.z, this.scaleBlend, this.tmpArr3);
      d.scaledPos.set(this.tmpArr3[0], this.tmpArr3[1], this.tmpArr3[2]);
      d.group.position.copy(d.scaledPos);
    }

    // 3. Catalogue TNOs (blazing fast loop, <0.3ms for 2,128 objects)
    const lin = this.tnoLinearPos;
    const scl = this.tnoScaledPos;
    const blend = this.scaleBlend;
    const tmp = this.tmpArr3;
    for (let i = 0; i < this.tnos.length; i++) {
      evaluateCachePosition(this.tnoCaches[i], dtDays, tmp);
      const o = i * 3;
      lin[o] = tmp[0];
      lin[o + 1] = tmp[1];
      lin[o + 2] = tmp[2];
      mapVector3(tmp[0], tmp[1], tmp[2], blend, tmp);
      scl[o] = tmp[0];
      scl[o + 1] = tmp[1];
      scl[o + 2] = tmp[2];
    }
    (this.tnoGeom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    this.updateSelectionVisuals(this.selectedBody?.kind === 'satellite');
    if (this.hoveredBody?.kind === 'satellite') {
      this.updateHoverOrbitVisual();
    }
  }

  /** Re-map existing linear coordinates when radial scale morphs */
  private remapAllScaledGeometries(): void {
    const blend = this.scaleBlend;
    const tmp = this.tmpArr3;

    // Grid
    this.updateEclipticGridScale();

    // Planets & planet orbits
    for (const p of this.planetNodes) {
      mapVector3(p.linearPos.x, p.linearPos.y, p.linearPos.z, blend, tmp);
      p.scaledPos.set(tmp[0], tmp[1], tmp[2]);
      p.group.position.copy(p.scaledPos);
      const attr = p.orbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      sampleOrbitPositions(p.orbitCache, 180, blend, attr.array as Float32Array);
      attr.needsUpdate = true;
    }

    // Dwarfs & dwarf orbits
    for (const d of this.dwarfNodes) {
      mapVector3(d.linearPos.x, d.linearPos.y, d.linearPos.z, blend, tmp);
      d.scaledPos.set(tmp[0], tmp[1], tmp[2]);
      d.group.position.copy(d.scaledPos);
      const attr = d.orbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      sampleOrbitPositions(d.orbitCache, 220, blend, attr.array as Float32Array);
      attr.needsUpdate = true;
    }

    // TNO positions
    const lin = this.tnoLinearPos;
    const scl = this.tnoScaledPos;
    for (let i = 0; i < this.tnos.length; i++) {
      const o = i * 3;
      mapVector3(lin[o], lin[o + 1], lin[o + 2], blend, tmp);
      scl[o] = tmp[0];
      scl[o + 1] = tmp[1];
      scl[o + 2] = tmp[2];
    }
    (this.tnoGeom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // Pinned orbits
    for (const entry of this.pinnedOrbits.values()) {
      const attr = entry.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (entry.satelliteNode) {
        this.sampleSatelliteOrbit(entry.satelliteNode, 256, true, attr.array as Float32Array);
      } else if (entry.cache) {
        sampleOrbitPositions(entry.cache, 256, blend, attr.array as Float32Array);
      }
      attr.needsUpdate = true;
    }

    // Major planet satellites follow parent planets cleanly across scale morph
    this.updateSatelliteVisualLayout(true);

    // L2 overlay if visible
    if (this.layerState.l2Orbits) {
      this.buildOrUpdateL2Orbits();
    }

    this.updateSelectionVisuals(true);
    this.updateHoverOrbitVisual();
  }

  /** Apply current FilterState + ColorMode to TNO buffers, returns visible count */
  public applyFiltersAndColors(): { visible: number; totalEligible: number } {
    const f = this.filterState;
    const colors = (this.tnoGeom.getAttribute('aColor') as THREE.BufferAttribute).array as Float32Array;
    const alphas = (this.tnoGeom.getAttribute('aAlpha') as THREE.BufferAttribute).array as Float32Array;
    let visible = 0;
    let totalEligible = 0;

    for (let i = 0; i < this.tnos.length; i++) {
      const t = this.tnos[i];
      const [r, g, b] = getTnoColorRgb(t, f.colorMode);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;

      if (!t.ok && !f.includeAuditFailed) {
        this.tnoVisibleMask[i] = 0;
        alphas[i] = 0;
        continue;
      }
      totalEligible++;

      let pass = true;
      if (f.hiddenStatuses.has(t.st)) pass = false;
      if (f.hiddenDynClasses.has(t.dg)) pass = false;
      if (f.hiddenDatasets.has(t.ds)) pass = false;
      if (t.a < f.aMin || t.a > f.aMax) pass = false;
      if (t.q < f.qMin || t.q > f.qMax) pass = false;
      if (t.i < f.iMin || t.i > f.iMax) pass = false;
      if (f.retrogradeOnly && t.i <= 90) pass = false;
      if (t.H !== undefined && t.H > f.hMax) pass = false;

      // Suppress duplicate point on top of featured dwarf planet sphere when dwarfs layer is visible
      const suppressedByDwarf = Boolean(t.dw && this.layerState.dwarfs);

      this.tnoVisibleMask[i] = pass ? 1 : 0;
      if (pass) {
        visible++;
        if (suppressedByDwarf) {
          alphas[i] = 0;
        } else if (f.colorMode === 'colorGR' && t.gr === undefined) {
          alphas[i] = 0.28;
        } else {
          alphas[i] = isConfirmedStatus(t.st) ? 1.0 : t.st === 'l1' ? 0.96 : 0.82;
        }
      } else {
        alphas[i] = 0;
      }
    }

    (this.tnoGeom.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.tnoGeom.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;

    if (this.layerState.l2Orbits) {
      this.buildOrUpdateL2Orbits();
    }
    this.updateSelectionVisuals(true);

    return { visible, totalEligible };
  }

  public getVisibleTnoMask(): Uint8Array {
    return this.tnoVisibleMask;
  }

  public applyLayerVisibility(): void {
    this.planetsGroup.visible = this.layerState.planets;
    this.planetOrbitsGroup.visible = this.layerState.planetOrbits;
    this.satellitesGroup.visible = this.layerState.satellites;
    this.dwarfsGroup.visible = this.layerState.dwarfs;
    this.dwarfOrbitsGroup.visible = this.layerState.dwarfOrbits;
    this.tnoPoints.visible = this.layerState.tnos;
    this.gridGroup.visible = this.layerState.grid;
    this.labelsLayer.style.display = this.layerState.labels ? 'block' : 'none';

    if (this.layerState.satellites) {
      this.updateSatellitePositions(this.currentMjd);
      this.updateSatelliteVisualLayout(true);
    } else if (this.hoveredBody?.kind === 'satellite') {
      this.hoveredBody = null;
      this.updateHoverOrbitVisual();
    }

    if (this.layerState.l2Orbits) {
      this.buildOrUpdateL2Orbits();
    } else if (this.l2OrbitsLine) {
      this.l2OrbitsLine.visible = false;
    }

    // Re-evaluate dwarf duplicate suppression when dwarfs layer toggles
    this.applyFiltersAndColors();
  }

  public setScaleMode(mode: ScaleMode): void {
    this.targetScaleMode = mode;
  }

  public getScaleMode(): ScaleMode {
    return this.targetScaleMode;
  }

  public setPlaying(playing: boolean): void {
    this.isPlaying = playing;
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  public setSpeedDaysPerSec(daysPerSec: number): void {
    this.speedDaysPerSec = daysPerSec;
  }

  public setTimeDirection(dir: 1 | -1): void {
    this.timeDir = dir;
  }

  public getCurrentMjd(): number {
    return this.currentMjd;
  }

  public setTracking(track: boolean): void {
    this.trackingBody = track && this.selectedBody !== null;
  }

  public isTracking(): boolean {
    return this.trackingBody;
  }

  public getBodyScaledPosition(body: SelectableBody, target = new THREE.Vector3()): THREE.Vector3 {
    if (body.kind === 'sun') return target.set(0, 0, 0);
    if (body.kind === 'planet') {
      const n = this.planetNodes.find((p) => p.data.id === body.data.id);
      return n ? target.copy(n.scaledPos) : target.set(0, 0, 0);
    }
    if (body.kind === 'satellite') {
      const n = this.satelliteNodeById.get(body.data.id);
      return n ? target.copy(n.worldPos) : target.set(0, 0, 0);
    }
    if (body.kind === 'dwarf') {
      const n = this.dwarfNodes.find((d) => d.data.id === body.data.id);
      return n ? target.copy(n.scaledPos) : target.set(0, 0, 0);
    }
    const o = body.index * 3;
    return target.set(this.tnoScaledPos[o], this.tnoScaledPos[o + 1], this.tnoScaledPos[o + 2]);
  }

  public getBodyState(body: SelectableBody): OrbitalState | null {
    if (body.kind === 'sun' || body.kind === 'satellite') return null;
    if (body.kind === 'planet') {
      const n = this.planetNodes.find((p) => p.data.id === body.data.id);
      return n ? n.state : null;
    }
    if (body.kind === 'dwarf') {
      const n = this.dwarfNodes.find((d) => d.data.id === body.data.id);
      return n ? n.state : null;
    }
    return evaluateCacheState(this.tnoCaches[body.index], this.currentMjd - MJD_J2000, true);
  }

  public getSatelliteState(satId: string): SatelliteState | null {
    const node = this.satelliteNodeById.get(satId);
    if (!node) return null;
    return evaluateSatelliteState(node.orbitCache, this.currentMjd, node.parentPlanet.data.radiusKm);
  }

  private getBodyOrbitCache(body: SelectableBody): OrbitCache | null {
    if (body.kind === 'sun' || body.kind === 'satellite') return null;
    if (body.kind === 'planet') {
      return this.planetNodes.find((p) => p.data.id === body.data.id)?.orbitCache ?? null;
    }
    if (body.kind === 'dwarf') {
      return this.dwarfNodes.find((d) => d.data.id === body.data.id)?.orbitCache ?? null;
    }
    return this.tnoCaches[body.index] ?? null;
  }

  private getBodyHighlightColor(body: SelectableBody): string {
    if (body.kind === 'sun') return '#fbbf24';
    if (body.kind === 'planet') return body.data.orbitColor;
    if (body.kind === 'satellite') return body.data.orbitColor;
    if (body.kind === 'dwarf') return body.data.orbitColor;
    return getTnoColorHex(body.data, this.filterState.colorMode);
  }

  public static getBodyKey(body: SelectableBody): string {
    return `${body.kind}:${body.data.id}`;
  }

  public selectBody(body: SelectableBody | null, flyTo = false): void {
    this.selectedBody = body;
    if (!body) {
      this.trackingBody = false;
    }
    this.updateSelectionVisuals(true);
    this.callbacks.onSelect(body);
    if (body && flyTo) {
      this.focusBody(body);
    }
  }

  public setExternalHover(body: SelectableBody | null): void {
    if (
      (body === null && this.hoveredBody === null) ||
      (body && this.hoveredBody && SolarSystemScene.getBodyKey(body) === SolarSystemScene.getBodyKey(this.hoveredBody))
    ) {
      return;
    }
    this.hoveredBody = body;
    this.updateHoverOrbitVisual();
  }

  public focusBody(body: SelectableBody): void {
    if (body.kind === 'satellite') {
      this.updateSatellitePositions(this.currentMjd);
      this.updateSatelliteVisualLayout(true);
      const satNode = this.satelliteNodeById.get(body.data.id);
      const pos = this.getBodyScaledPosition(body, new THREE.Vector3());
      const offsetLen = satNode ? satNode.localOffset.length() : 0.8;
      const dist = Math.max(0.55, Math.min(5.2, offsetLen * 2.4));
      const radialDir =
        satNode && satNode.localOffset.lengthSq() > 1e-6
          ? satNode.localOffset.clone().normalize()
          : new THREE.Vector3(0.7, 0.4, 0.7).normalize();
      const camOffset = new THREE.Vector3(
        radialDir.x * 0.6 + 0.35,
        0.55,
        radialDir.z * 0.6 + 0.35
      )
        .normalize()
        .multiplyScalar(dist);
      this.startCameraAnimation(pos.clone().add(camOffset), pos, 0.85);
      return;
    }

    const pos = this.getBodyScaledPosition(body, new THREE.Vector3());
    let dist = 16;
    if (body.kind === 'sun') {
      dist = this.targetScaleMode === 'compressed' ? 35 : 8;
    } else if (body.kind === 'planet') {
      dist = Math.max(3.5, Math.min(28, body.data.a * 0.65));
      if (this.layerState.satellites && this.targetScaleMode === 'linear') {
        dist =
          body.data.id === 'earth'
            ? 0.9
            : body.data.id === 'mars'
              ? 1.1
              : Math.min(dist, 9.5);
      }
      if (this.targetScaleMode === 'compressed') dist = 14;
    } else if (body.kind === 'dwarf') {
      dist = Math.max(2.2, Math.min(32, pos.length() * 0.28));
    } else {
      dist = Math.max(14, Math.min(55, pos.length() * 0.32));
    }

    // Approach from slightly outside and above the ecliptic so the orbit & Sun stay in frame
    const dir = pos.lengthSq() > 0.1 ? pos.clone().normalize() : new THREE.Vector3(0.7, 0.5, 0.7).normalize();
    const camOffset = new THREE.Vector3(dir.x * 0.65 + 0.35, 0.52, dir.z * 0.65 + 0.35).normalize().multiplyScalar(dist);
    const endPos = pos.clone().add(camOffset);
    this.startCameraAnimation(endPos, pos, 0.85);
  }

  public applyCameraPreset(preset: 'outer' | 'inner' | 'extreme' | 'top' | 'edge'): void {
    this.trackingBody = false;
    const isLog = this.targetScaleMode === 'compressed';
    const target = new THREE.Vector3(0, 0, 0);
    let endPos = new THREE.Vector3(62, 58, 92);

    switch (preset) {
      case 'outer':
        endPos = isLog ? new THREE.Vector3(98, 86, 138) : new THREE.Vector3(62, 58, 92);
        break;
      case 'inner':
        endPos = isLog ? new THREE.Vector3(24, 22, 34) : new THREE.Vector3(2.8, 2.6, 4.2);
        break;
      case 'extreme':
        endPos = isLog ? new THREE.Vector3(170, 145, 220) : new THREE.Vector3(260, 220, 440);
        break;
      case 'top':
        endPos = isLog ? new THREE.Vector3(0, 235, 0.5) : new THREE.Vector3(0, 155, 0.5);
        break;
      case 'edge':
        endPos = isLog ? new THREE.Vector3(0, 8, 215) : new THREE.Vector3(0, 4.5, 135);
        break;
    }
    this.startCameraAnimation(endPos, target, 0.85);
  }

  private startCameraAnimation(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration: number): void {
    this.cameraAnim = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      elapsed: 0,
      duration,
    };
  }

  public togglePinOrbit(body: SelectableBody): boolean {
    if (body.kind === 'sun') return false;
    const key = SolarSystemScene.getBodyKey(body);
    if (this.pinnedOrbits.has(key)) {
      const entry = this.pinnedOrbits.get(key)!;
      entry.line.geometry.dispose();
      (entry.line.material as THREE.Material).dispose();
      this.pinnedGroup.remove(entry.line);
      this.pinnedOrbits.delete(key);
      return false;
    }
    const color = this.getBodyHighlightColor(body);
    const label = body.kind === 'tno' ? body.data.lbl : body.data.name;

    if (body.kind === 'satellite') {
      const satNode = this.satelliteNodeById.get(body.data.id);
      if (!satNode) return false;
      this.updateSatellitePositions(this.currentMjd);
      this.updateSatelliteVisualLayout(true);
      const line = this.createDynamicOrbitLine(color, 0.85);
      const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      this.sampleSatelliteOrbit(satNode, 256, true, attr.array as Float32Array);
      attr.needsUpdate = true;
      this.pinnedGroup.add(line);
      this.pinnedOrbits.set(key, { key, label, color, body, cache: null, satelliteNode: satNode, line });
      return true;
    }

    const cache = this.getBodyOrbitCache(body);
    if (!cache) return false;
    const line = this.createDynamicOrbitLine(color, 0.72);
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    sampleOrbitPositions(cache, 256, this.scaleBlend, attr.array as Float32Array);
    attr.needsUpdate = true;
    this.pinnedGroup.add(line);

    this.pinnedOrbits.set(key, { key, label, color, body, cache, satelliteNode: null, line });
    return true;
  }

  public isPinned(body: SelectableBody): boolean {
    return this.pinnedOrbits.has(SolarSystemScene.getBodyKey(body));
  }

  public getPinnedList(): Array<{ key: string; label: string; color: string; body: SelectableBody }> {
    return Array.from(this.pinnedOrbits.values()).map(({ key, label, color, body }) => ({
      key,
      label,
      color,
      body,
    }));
  }

  public clearPins(): void {
    for (const entry of this.pinnedOrbits.values()) {
      entry.line.geometry.dispose();
      (entry.line.material as THREE.Material).dispose();
      this.pinnedGroup.remove(entry.line);
    }
    this.pinnedOrbits.clear();
  }

  private updateSelectionVisuals(rebuildOrbit = false): void {
    const body = this.selectedBody;
    if (!body) {
      this.selectedOrbitLine.visible = false;
      this.selectedDropLine.visible = false;
      this.selectedReticle.visible = false;
      this.periMarker.visible = false;
      this.aphMarker.visible = false;
      return;
    }

    const pos = this.getBodyScaledPosition(body, this.tmpVec3);
    this.selectedReticle.visible = true;
    this.selectedReticle.position.copy(pos);

    if (body.kind === 'satellite') {
      const satNode = this.satelliteNodeById.get(body.data.id);
      if (satNode) {
        if (rebuildOrbit) {
          const attr = this.selectedOrbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          this.sampleSatelliteOrbit(satNode, 256, true, attr.array as Float32Array);
          attr.needsUpdate = true;
          (this.selectedOrbitLine.material as THREE.LineBasicMaterial).color.set(this.getBodyHighlightColor(body));
        }
        this.selectedOrbitLine.visible = true;

        // Periapsis & apoapsis markers around parent planet
        const c = satNode.orbitCache;
        const pPos = satNode.parentPlanet.scaledPos;
        const qKm = c.aKm * (1 - c.e);
        const QKm = c.aKm * (1 + c.e);
        this.mapSatelliteLocalOffset(satNode.system, qKm * c.px, qKm * c.py, qKm * c.pz, this.tmpArr3);
        this.periMarker.position.set(pPos.x + this.tmpArr3[0], pPos.y + this.tmpArr3[1], pPos.z + this.tmpArr3[2]);
        this.periMarker.visible = true;

        this.mapSatelliteLocalOffset(satNode.system, -QKm * c.px, -QKm * c.py, -QKm * c.pz, this.tmpArr3);
        this.aphMarker.position.set(pPos.x + this.tmpArr3[0], pPos.y + this.tmpArr3[1], pPos.z + this.tmpArr3[2]);
        this.aphMarker.visible = true;
        this.selectedDropLine.visible = false;
      }
      return;
    }

    const cache = this.getBodyOrbitCache(body);
    if (cache) {
      if (rebuildOrbit) {
        const attr = this.selectedOrbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        sampleOrbitPositions(cache, 256, this.scaleBlend, attr.array as Float32Array);
        attr.needsUpdate = true;
        const col = this.getBodyHighlightColor(body);
        (this.selectedOrbitLine.material as THREE.LineBasicMaterial).color.set(col);
      }
      this.selectedOrbitLine.visible = true;

      // Perihelion (E = 0) & Aphelion (E = PI) markers
      const qDist = cache.a * (1 - cache.e);
      const QDist = cache.a * (1 + cache.e);
      mapVector3(qDist * cache.px, qDist * cache.py, qDist * cache.pz, this.scaleBlend, this.tmpArr3);
      this.periMarker.position.set(this.tmpArr3[0], this.tmpArr3[1], this.tmpArr3[2]);
      this.periMarker.visible = true;

      mapVector3(-QDist * cache.px, -QDist * cache.py, -QDist * cache.pz, this.scaleBlend, this.tmpArr3);
      this.aphMarker.position.set(this.tmpArr3[0], this.tmpArr3[1], this.tmpArr3[2]);
      this.aphMarker.visible = true;

      // Vertical ecliptic drop-line
      const dropAttr = this.selectedDropLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = dropAttr.array as Float32Array;
      arr[0] = pos.x;
      arr[1] = pos.y;
      arr[2] = pos.z;
      arr[3] = pos.x;
      arr[4] = 0;
      arr[5] = pos.z;
      dropAttr.needsUpdate = true;
      this.selectedDropLine.computeLineDistances();
      this.selectedDropLine.visible = Math.abs(pos.y) > 0.2;
    } else {
      this.selectedOrbitLine.visible = false;
      this.selectedDropLine.visible = false;
      this.periMarker.visible = false;
      this.aphMarker.visible = false;
    }
  }

  private updateHoverOrbitVisual(): void {
    const body = this.hoveredBody;
    if (!body || (this.selectedBody && SolarSystemScene.getBodyKey(body) === SolarSystemScene.getBodyKey(this.selectedBody))) {
      this.hoverOrbitLine.visible = false;
      this.hoverReticle.visible = false;
      return;
    }

    const pos = this.getBodyScaledPosition(body, this.tmpVec3);
    this.hoverReticle.position.copy(pos);
    this.hoverReticle.visible = true;

    if (body.kind === 'satellite') {
      const satNode = this.satelliteNodeById.get(body.data.id);
      if (satNode) {
        const attr = this.hoverOrbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        this.sampleSatelliteOrbit(satNode, 256, true, attr.array as Float32Array);
        attr.needsUpdate = true;
        (this.hoverOrbitLine.material as THREE.LineBasicMaterial).color.set(this.getBodyHighlightColor(body));
        this.hoverOrbitLine.visible = true;
      } else {
        this.hoverOrbitLine.visible = false;
      }
      return;
    }

    const cache = this.getBodyOrbitCache(body);
    if (cache) {
      const attr = this.hoverOrbitLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      sampleOrbitPositions(cache, 256, this.scaleBlend, attr.array as Float32Array);
      attr.needsUpdate = true;
      (this.hoverOrbitLine.material as THREE.LineBasicMaterial).color.set(this.getBodyHighlightColor(body));
      this.hoverOrbitLine.visible = true;
    } else {
      this.hoverOrbitLine.visible = false;
    }
  }

  /** Fast screen-space nearest-body picker across Sun, planets, dwarfs, and all visible TNOs */
  private pickBodyAtScreen(clientX: number, clientY: number): SelectableBody | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    const proj = this.tmpVec3;
    let best: SelectableBody | null = null;
    let bestScore = Infinity;

    const testCandidate = (worldPos: THREE.Vector3, maxPx: number, priorityBias: number, body: SelectableBody) => {
      proj.copy(worldPos).project(this.camera);
      if (proj.z < -1 || proj.z > 1) return;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      const dist = Math.hypot(sx - px, sy - py);
      if (dist <= maxPx) {
        const score = dist + priorityBias;
        if (score < bestScore) {
          bestScore = score;
          best = body;
        }
      }
    };

    // Sun
    testCandidate(new THREE.Vector3(0, 0, 0), 22, -4, { kind: 'sun', data: this.sunData });

    // Major planets
    if (this.layerState.planets) {
      for (const p of this.planetNodes) {
        testCandidate(p.scaledPos, 18, -3, { kind: 'planet', data: p.data });
      }
    }

    // Major planet satellites
    if (this.layerState.satellites) {
      for (const sys of this.satelliteSystems) {
        if (!sys.rootGroup.visible) continue;
        for (const sat of sys.satellites) {
          testCandidate(sat.worldPos, 13, -2.5, { kind: 'satellite', data: sat.data });
        }
      }
    }

    // 15 Dwarf planets
    if (this.layerState.dwarfs) {
      for (const d of this.dwarfNodes) {
        testCandidate(d.scaledPos, 15, -2, { kind: 'dwarf', data: d.data });
      }
    }

    // Catalogue TNOs
    if (this.layerState.tnos) {
      const scl = this.tnoScaledPos;
      const mask = this.tnoVisibleMask;
      const v = new THREE.Vector3();
      for (let i = 0; i < this.tnos.length; i++) {
        if (!mask[i]) continue;
        const t = this.tnos[i];
        if (t.dw && this.layerState.dwarfs) continue;
        v.set(scl[i * 3], scl[i * 3 + 1], scl[i * 3 + 2]).project(this.camera);
        if (v.z < -1 || v.z > 1) continue;
        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        const dist = Math.hypot(sx - px, sy - py);
        const hitR = isConfirmedStatus(t.st) ? 13 : 10;
        if (dist <= hitR) {
          // Slight priority for L2 objects if two TNOs overlap at pixel level
          const bias = isConfirmedStatus(t.st) ? -1.2 : 0;
          const score = dist + bias;
          if (score < bestScore) {
            bestScore = score;
            best = { kind: 'tno', data: t, index: i };
          }
        }
      }
    }

    return best;
  }

  private bindEvents(): void {
    const el = this.renderer.domElement;

    el.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.isDragging = false;
      this.cameraAnim = null;
    });

    el.addEventListener('pointermove', (e) => {
      if (e.buttons !== 0) {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        if (dx * dx + dy * dy > 16) {
          this.isDragging = true;
          this.trackingBody = false;
        }
        return;
      }
      const now = performance.now();
      if (now - this.lastHoverCheck < 28) return;
      this.lastHoverCheck = now;

      const hit = this.pickBodyAtScreen(e.clientX, e.clientY);
      this.hoveredBody = hit;
      this.updateHoverOrbitVisual();
      el.style.cursor = hit ? 'pointer' : 'grab';
      this.callbacks.onHover(hit, e.clientX, e.clientY);
    });

    el.addEventListener('pointerleave', () => {
      this.hoveredBody = null;
      this.updateHoverOrbitVisual();
      this.callbacks.onHover(null, 0, 0);
    });

    el.addEventListener('click', (e) => {
      if (this.isDragging) return;
      const hit = this.pickBodyAtScreen(e.clientX, e.clientY);
      if (hit) {
        this.selectBody(hit, false);
      }
    });

    el.addEventListener('dblclick', (e) => {
      const hit = this.pickBodyAtScreen(e.clientX, e.clientY);
      if (hit) {
        this.selectBody(hit, true);
      }
    });

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.tnoMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
  };

  /** Adaptive visual sizing so Sun, planets, dwarfs, and reticles stay legible on one unified relative body scale */
  private updateAdaptiveScales(elapsedSec: number): void {
    const camPos = this.camera.position;
    const sunDist = camPos.length();
    const isLog = this.scaleBlend > 0.2;

    // Unified Earth-equivalent unit radius at camera distance `dist`, shared across ALL 8 major & 15 dwarf planets
    const earthFloor = isLog ? 0.13 : 0.06;
    const earthCap = isLog ? 1.1 : 1.35;
    const earthScaleAtDist = (dist: number): number =>
      Math.max(earthFloor, Math.min(earthCap, dist * 0.0044));

    // Sun visual radius: stays inside Mercury (0.39 AU) in close linear view, yet always larger than Jupiter
    const sunEarthRef = earthScaleAtDist(sunDist);
    const maxSun = isLog ? 4.8 : 5.0;
    const sunRadius = Math.max(0.22, Math.min(maxSun, Math.max(sunDist * 0.017, sunEarthRef * 3.65)));
    this.sunGroup.scale.setScalar(sunRadius);

    // Subtle corona breathing
    const pulse = 1 + Math.sin(elapsedSec * 1.4) * 0.04;
    this.sunGlowInner.scale.setScalar(4.8 * pulse);
    this.sunGlowOuter.scale.setScalar(13.5 * pulse);

    // Major planets (unified relative scale: Jupiter 3.31 > Saturn 3.02 > Uranus 2.00 ≈ Neptune 1.97 > Earth 1.00 > Mars 0.73 > Mercury 0.62)
    for (const p of this.planetNodes) {
      const dist = camPos.distanceTo(p.scaledPos);
      const r = earthScaleAtDist(dist) * p.relRadius;
      p.group.scale.setScalar(r);
      p.mesh.rotation.y += 0.004;
    }

    // Major Planet Satellites (adaptive envelope around each parent planet)
    this.updateSatelliteVisualLayout(false);

    // 15 Dwarf planets (exact same unified relative scale: Pluto 0.43 ≈ Eris 0.43 > Haumea 0.35 > Makemake 0.34 > Ceres 0.27 > 2014 UZ224 0.22)
    for (const d of this.dwarfNodes) {
      const dist = camPos.distanceTo(d.scaledPos);
      const r = earthScaleAtDist(dist) * d.relRadius;
      d.group.scale.setScalar(r);
      d.mesh.rotation.y += 0.006;
    }

    // Selection & hover reticles + peri/aph markers
    if (this.selectedReticle.visible) {
      const dist = camPos.distanceTo(this.selectedReticle.position);
      const rScale = Math.max(0.06, dist * 0.045) * (1 + Math.sin(elapsedSec * 4.2) * 0.12);
      this.selectedReticle.scale.set(rScale, rScale, 1);
    }
    if (this.hoverReticle.visible) {
      const dist = camPos.distanceTo(this.hoverReticle.position);
      const rScale = Math.max(0.05, dist * 0.036);
      this.hoverReticle.scale.set(rScale, rScale, 1);
    }
    if (this.periMarker.visible) {
      const dp = camPos.distanceTo(this.periMarker.position);
      this.periMarker.scale.setScalar(Math.max(0.025, dp * 0.0055));
      const da = camPos.distanceTo(this.aphMarker.position);
      this.aphMarker.scale.setScalar(Math.max(0.025, da * 0.0055));
    }
  }

  /** Project clean screen-space labels with collision suppression */
  private updateLabels(): void {
    if (!this.layerState.labels) return;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const leftPanelEl = document.getElementById('left-panel');
    const rightPanelEl = document.getElementById('right-panel');
    const safeLeft = leftPanelEl && !leftPanelEl.classList.contains('collapsed') && w > 760 ? 316 : 24;
    const safeRight = rightPanelEl && !rightPanelEl.classList.contains('collapsed') && w > 760 ? w - 354 : w - 24;
    const usedKeys = new Set<string>();
    const placedBoxes: Array<[number, number, number, number]> = [];
    const proj = this.tmpVec3;

    const placeLabel = (
      key: string,
      text: string,
      worldPos: THREE.Vector3,
      cls: string,
      offsetY = -14,
      force = false
    ) => {
      proj.copy(worldPos).project(this.camera);
      if (proj.z < -1 || proj.z > 1) return;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h + offsetY;
      const bw = text.length * 6.8 + 18;
      const bh = 20;
      const minX = force ? 24 : safeLeft + bw / 2;
      const maxX = force ? w - 24 : safeRight - bw / 2;
      if (sx < minX || sx > maxX || sy < 68 || sy > h - 68) return;

      if (!force) {
        for (const [bx, by, br, bb] of placedBoxes) {
          if (sx - bw / 2 < br && sx + bw / 2 > bx && sy - bh / 2 < bb && sy + bh / 2 > by) {
            return;
          }
        }
      }
      placedBoxes.push([sx - bw / 2, sy - bh / 2, sx + bw / 2, sy + bh / 2]);
      usedKeys.add(key);

      let el = this.labelElements.get(key);
      if (!el) {
        el = document.createElement('div');
        this.labelsLayer.appendChild(el);
        this.labelElements.set(key, el);
      }
      el.className = `space-label ${cls}`;
      if (el.textContent !== text) el.textContent = text;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.display = 'block';
    };

    // 1. Selected body label (highest priority, floated cleanly above body/rings)
    if (this.selectedBody) {
      const sPos = this.getBodyScaledPosition(this.selectedBody, new THREE.Vector3());
      const lbl = this.selectedBody.kind === 'tno' ? this.selectedBody.data.lbl : this.selectedBody.data.name;
      const selOffset = this.selectedBody.kind === 'planet' ? -30 : -22;
      placeLabel('__selected', lbl, sPos, 'lbl-selected', selOffset, true);
    }

    // 2. Pinned TNO labels
    for (const pin of this.pinnedOrbits.values()) {
      const pPos = this.getBodyScaledPosition(pin.body, new THREE.Vector3());
      placeLabel(`pin:${pin.key}`, pin.label, pPos, 'lbl-pinned', -15, false);
    }

    // 3. Sun
    placeLabel('sun', 'Sun', new THREE.Vector3(0, 0, 0), 'lbl-sun', -16, false);

    // 4. Planets (outer first so Neptune/Saturn aren't occluded by inner cluster when zoomed out)
    if (this.layerState.planets) {
      const camDist = this.camera.position.length();
      for (let i = this.planetNodes.length - 1; i >= 0; i--) {
        const p = this.planetNodes[i];
        if (p.data.type === 'terrestrial' && camDist > 95 && this.scaleBlend < 0.3) continue;
        placeLabel(`p:${p.data.id}`, p.data.name, p.scaledPos, 'lbl-planet', -14, false);
      }
    }

    // 4b. Major Planet Satellites (shown when close to parent planet; major/rounded moons prioritized)
    if (this.layerState.satellites) {
      for (const sys of this.satelliteSystems) {
        if (!sys.rootGroup.visible) continue;
        const camDistToPlanet = this.camera.position.distanceTo(sys.planet.scaledPos);
        if (camDistToPlanet > Math.max(14, sys.rOuter * 11.5)) continue;
        for (const sat of sys.satellites) {
          if (!sat.data.rounded) continue;
          placeLabel(`sat:${sat.data.id}`, sat.data.name, sat.worldPos, 'lbl-sat-major', -11, false);
        }
        for (const sat of sys.satellites) {
          if (sat.data.rounded) continue;
          placeLabel(`sat:${sat.data.id}`, sat.data.name, sat.worldPos, 'lbl-sat', -10, false);
        }
      }
    }

    // 5. Dwarf Planets (IAU 5 first, then 10 candidates)
    if (this.layerState.dwarfs) {
      for (const d of this.dwarfNodes) {
        if (!d.data.iau) continue;
        placeLabel(`d:${d.data.id}`, d.data.name, d.scaledPos, 'lbl-dwarf-iau', -14, false);
      }
      for (const d of this.dwarfNodes) {
        if (d.data.iau) continue;
        const shortName = d.data.name.replace(' (DeeDee)', '');
        placeLabel(`d:${d.data.id}`, shortName, d.scaledPos, 'lbl-dwarf', -13, false);
      }
    }

    // 6. AU Grid Ring labels along +X axis
    if (this.layerState.grid) {
      for (const item of this.gridRings) {
        if (!LABELED_RINGS_AU.has(item.au)) continue;
        const r = mapRadius(item.au, this.scaleBlend);
        placeLabel(`au:${item.au}`, `${item.au} AU`, new THREE.Vector3(r, 0, 0), 'lbl-au', 0, false);
      }
    }

    // Hide unused labels
    for (const [key, el] of this.labelElements) {
      if (!usedKeys.has(key)) {
        el.style.display = 'none';
      }
    }
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.08);
    const elapsed = this.clock.elapsedTime;

    this.sunMat.uniforms.uTime.value = elapsed;

    // Smooth Linear <-> Compressed Log scale morphing
    const targetBlend = this.targetScaleMode === 'compressed' ? 1 : 0;
    if (Math.abs(this.scaleBlend - targetBlend) > 0.0005) {
      const step = Math.min(1, dt * 4.5);
      this.scaleBlend += (targetBlend - this.scaleBlend) * step;
      if (Math.abs(this.scaleBlend - targetBlend) < 0.001) {
        this.scaleBlend = targetBlend;
      }
      this.remapAllScaledGeometries();
    }

    // Advance orbital simulation if playing
    if (this.isPlaying) {
      this.currentMjd += dt * this.speedDaysPerSec * this.timeDir;
      this.updateAllPositions(this.currentMjd);
      const now = performance.now();
      if (now - this.lastTelemetryEmit > 80) {
        this.lastTelemetryEmit = now;
        this.callbacks.onTelemetryTick(this.currentMjd);
      }
    }

    // Camera fly-to animation
    if (this.cameraAnim) {
      this.cameraAnim.elapsed += dt;
      const t = Math.min(1, this.cameraAnim.elapsed / this.cameraAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.cameraAnim.startPos, this.cameraAnim.endPos, ease);
      this.controls.target.lerpVectors(this.cameraAnim.startTarget, this.cameraAnim.endTarget, ease);
      if (t >= 1) {
        this.cameraAnim = null;
      }
    } else if (this.trackingBody && this.selectedBody) {
      const bodyPos = this.getBodyScaledPosition(this.selectedBody, new THREE.Vector3());
      const delta = bodyPos.clone().sub(this.controls.target);
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }

    this.controls.update();
    this.updateAdaptiveScales(elapsed);
    this.updateLabels();

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
