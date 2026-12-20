import * as THREE from 'three';

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Generate high-craft procedural planetary surface texture on an offscreen canvas */
export function createPlanetTexture(planetId: string, baseHex: string): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRandom(planetId.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 17));

  if (planetId === 'jupiter') {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    const stops: Array<[number, string]> = [
      [0.0, '#7c6b5d'],
      [0.14, '#c7a47b'],
      [0.24, '#e6d3b3'],
      [0.33, '#b86c43'],
      [0.44, '#efe2ca'],
      [0.53, '#c88052'],
      [0.64, '#ead7b7'],
      [0.75, '#a86948'],
      [0.86, '#cfb089'],
      [1.0, '#6e6056'],
    ];
    stops.forEach(([pos, col]) => grad.addColorStop(pos, col));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle turbulent zonal wisps
    for (let i = 0; i < 160; i++) {
      const y = rand() * h;
      const bandH = 1 + rand() * 5;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,245,228,0.14)' : 'rgba(120,62,32,0.16)';
      ctx.fillRect(0, y, w, bandH);
    }
    // Great Red Spot
    ctx.save();
    ctx.translate(w * 0.62, h * 0.61);
    ctx.scale(1.65, 1.0);
    const grs = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
    grs.addColorStop(0, '#c84b31');
    grs.addColorStop(0.65, '#d96b43');
    grs.addColorStop(1, 'rgba(217,107,67,0)');
    ctx.fillStyle = grs;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (planetId === 'saturn') {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#9e9278');
    grad.addColorStop(0.18, '#d9c391');
    grad.addColorStop(0.36, '#efe0b7');
    grad.addColorStop(0.50, '#dfca98');
    grad.addColorStop(0.68, '#f0e2bc');
    grad.addColorStop(0.84, '#cab382');
    grad.addColorStop(1.0, '#8d826b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,235,0.11)' : 'rgba(148,118,68,0.12)';
      ctx.fillRect(0, rand() * h, w, 1 + rand() * 4);
    }
  } else if (planetId === 'earth') {
    // Deep ocean
    const ocean = ctx.createLinearGradient(0, 0, 0, h);
    ocean.addColorStop(0, '#102a5c');
    ocean.addColorStop(0.5, '#1b4f9c');
    ocean.addColorStop(1, '#102a5c');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, w, h);
    // Stylized continents
    for (let i = 0; i < 24; i++) {
      const cx = rand() * w;
      const cy = h * (0.18 + rand() * 0.64);
      const rx = 18 + rand() * 55;
      const ry = 10 + rand() * 28;
      ctx.fillStyle = rand() > 0.3 ? '#2f7a4d' : '#8a7c4d';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // Polar caps
    ctx.fillStyle = 'rgba(241,245,249,0.9)';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 16, w, 16);
    // Wispy cloud bands
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 16 + rand() * 55, 3 + rand() * 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'mars') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c65d3b');
    g.addColorStop(0.5, '#db7449');
    g.addColorStop(1, '#b55233');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(92,38,24,0.26)' : 'rgba(245,165,120,0.18)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 12 + rand() * 44, 6 + rand() * 22, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(248,250,252,0.85)';
    ctx.fillRect(0, 0, w, 10);
    ctx.fillRect(0, h - 8, w, 8);
  } else if (planetId === 'neptune' || planetId === 'uranus') {
    const isNep = planetId === 'neptune';
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, isNep ? '#1e3a8a' : '#56b9d0');
    g.addColorStop(0.5, isNep ? '#2f6bf0' : '#8ae0f2');
    g.addColorStop(1, isNep ? '#1d4ed8' : '#56b9d0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 50; i++) {
      ctx.fillStyle = isNep ? 'rgba(186,230,253,0.16)' : 'rgba(240,253,255,0.12)';
      ctx.fillRect(0, rand() * h, w, 1 + rand() * 4);
    }
    if (isNep) {
      ctx.fillStyle = 'rgba(15,23,82,0.45)';
      ctx.beginPath();
      ctx.ellipse(w * 0.4, h * 0.56, 26, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'venus') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c9a66b');
    g.addColorStop(0.5, '#f0d8a3');
    g.addColorStop(1, '#c49f63');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,225,0.18)' : 'rgba(161,116,52,0.15)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 40 + rand() * 90, 4 + rand() * 10, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'io') {
    // Sulfurous volcanic yellow/orange surface with dark volcanic calderas
    ctx.fillStyle = '#e8c958';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 85; i++) {
      const r = 6 + rand() * 34;
      const palette = ['rgba(249,224,118,0.45)', 'rgba(217,119,36,0.34)', 'rgba(254,249,195,0.32)', 'rgba(130,68,26,0.28)'];
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 18; i++) {
      const cx = rand() * w;
      const cy = h * (0.15 + rand() * 0.7);
      ctx.fillStyle = 'rgba(42,26,18,0.72)';
      ctx.beginPath();
      ctx.arc(cx, cy, 2 + rand() * 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'europa') {
    // Bright icy crust laced with reddish-brown tectonic lineae
    ctx.fillStyle = '#e8dfd1';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(182,144,108,0.16)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 14 + rand() * 40, 8 + rand() * 24, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 42; i++) {
      ctx.strokeStyle = 'rgba(154,94,62,0.38)';
      ctx.beginPath();
      const x0 = rand() * w;
      const y0 = rand() * h;
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 + (rand() - 0.5) * 140, y0 + (rand() - 0.5) * 80, x0 + (rand() - 0.5) * 200, y0 + (rand() - 0.5) * 100);
      ctx.stroke();
    }
  } else if (planetId === 'titan') {
    // Golden-amber banded nitrogen-methane atmospheric haze
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, '#b57b2a');
    g.addColorStop(0.22, '#df9e43');
    g.addColorStop(0.50, '#efb95f');
    g.addColorStop(0.78, '#d9963c');
    g.addColorStop(1.0, '#9e6a23');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,232,175,0.12)' : 'rgba(120,72,18,0.12)';
      ctx.fillRect(0, rand() * h, w, 2 + rand() * 6);
    }
  } else if (planetId === 'enceladus') {
    // Brilliant fresh water ice with subtle cyan south-polar tiger stripes
    ctx.fillStyle = '#eef4fa';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(148,184,218,0.14)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 4 + rand() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(56,189,248,0.55)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const y = h * (0.82 + i * 0.035);
      ctx.beginPath();
      ctx.moveTo(w * 0.25, y);
      ctx.lineTo(w * 0.75, y + (rand() - 0.5) * 8);
      ctx.stroke();
    }
  } else if (planetId === 'iapetus') {
    // Dramatic two-toned hemisphere dichotomy (Cassini Regio dark leading vs bright icy trailing)
    ctx.fillStyle = '#dde3ea';
    ctx.fillRect(0, 0, w, h);
    const darkGrad = ctx.createRadialGradient(w * 0.32, h * 0.5, 12, w * 0.32, h * 0.5, w * 0.34);
    darkGrad.addColorStop(0, '#3a2d24');
    darkGrad.addColorStop(0.65, 'rgba(72,56,44,0.88)');
    darkGrad.addColorStop(1, 'rgba(72,56,44,0)');
    ctx.fillStyle = darkGrad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 3 + rand() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'moon') {
    // Lunar highlands with dark basaltic maria & crisp impact craters
    ctx.fillStyle = '#cfd5dc';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = 'rgba(78,86,98,0.42)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, h * (0.2 + rand() * 0.6), 24 + rand() * 52, 16 + rand() * 34, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 120; i++) {
      const r = 2 + rand() * 14;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(255,255,255,0.12)' : 'rgba(30,36,46,0.18)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planetId === 'triton') {
    // Pinkish-cream nitrogen-ice cantaloupe terrain with darker southern polar frost streaks
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, '#c7b8b0');
    g.addColorStop(0.55, '#e8d7ce');
    g.addColorStop(1.0, '#f3e5dc');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 95; i++) {
      ctx.fillStyle = rand() > 0.45 ? 'rgba(255,244,238,0.16)' : 'rgba(138,104,96,0.18)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 3 + rand() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Mercury / rocky / icy dwarf planet or moon procedural mottled surface
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) {
      const r = 3 + rand() * 24;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.14)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (planetId === 'pluto') {
      // Tombaugh Regio bright nitrogen-ice basin
      const heart = ctx.createRadialGradient(w * 0.48, h * 0.48, 4, w * 0.48, h * 0.48, 46);
      heart.addColorStop(0, 'rgba(252,245,235,0.88)');
      heart.addColorStop(0.6, 'rgba(235,214,192,0.5)');
      heart.addColorStop(1, 'rgba(235,214,192,0)');
      ctx.fillStyle = heart;
      ctx.beginPath();
      ctx.arc(w * 0.48, h * 0.48, 46, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Generate radial ring texture (with Cassini & Encke divisions for Saturn) */
export function createRingTexture(planetId: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;

  const isSaturn = planetId === 'saturn';
  for (let x = 0; x < size; x++) {
    const t = x / (size - 1); // 0 = inner edge, 1 = outer edge
    let alpha = 0;
    let r = 230, g = 212, b = 172;
    if (isSaturn) {
      if (t < 0.08) {
        alpha = t * 2.5;
      } else if (t < 0.22) {
        // C ring (faint dusky)
        alpha = 0.25 + 0.12 * Math.sin(t * 95);
        r = 185; g = 170; b = 148;
      } else if (t < 0.62) {
        // B ring (bright dense)
        alpha = 0.78 + 0.16 * Math.sin(t * 170) + 0.06 * Math.cos(t * 420);
        r = 238; g = 222; b = 186;
      } else if (t < 0.69) {
        // Cassini Division
        alpha = 0.05;
      } else if (t < 0.94) {
        // A ring with Encke gap near 0.87
        if (Math.abs(t - 0.87) < 0.012) {
          alpha = 0.08;
        } else {
          alpha = 0.56 + 0.14 * Math.sin(t * 210);
          r = 222; g = 208; b = 178;
        }
      } else {
        alpha = Math.max(0, (1 - t) * 8) * 0.35;
      }
    } else {
      // Uranus delicate icy rings
      r = 168; g = 232; b = 248;
      alpha = (0.12 + 0.28 * Math.pow(Math.sin(t * Math.PI * 5), 6)) * Math.sin(t * Math.PI);
    }
    ctx.fillStyle = `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generate soft radial glow sprite texture for the Sun corona & dwarf planet halos */
export function createGlowTexture(innerHex: string, midHex: string, outerRgba: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, innerHex);
  grad.addColorStop(0.18, midHex);
  grad.addColorStop(0.45, outerRgba);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
