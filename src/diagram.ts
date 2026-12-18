import { getTnoColorHex } from './colors';
import type {
  ColorMode,
  DwarfData,
  PlotMode,
  SelectableBody,
  TnoData,
} from './types';

export interface DiagramCallbacks {
  onSelect: (body: SelectableBody) => void;
  onHover: (body: SelectableBody | null, clientX: number, clientY: number) => void;
}

interface PlottedPoint {
  x: number;
  y: number;
  body: SelectableBody;
  priority: number;
}

const RESONANCES: Array<{ label: string; a: number }> = [
  { label: '3:2', a: 39.44 },
  { label: '2:1', a: 47.79 },
  { label: '5:2', a: 55.44 },
  { label: '3:1', a: 62.55 },
];

export class OrbitalDiagram {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dwarfs: DwarfData[];
  private tnos: TnoData[];
  private callbacks: DiagramCallbacks;

  private plotMode: PlotMode = 'ae';
  private fullLogX = true;
  private colorMode: ColorMode = 'status';
  private visibleMask: Uint8Array;
  private showDwarfs = true;

  private selectedKey: string | null = null;
  private hoveredKey: string | null = null;
  private plottedPoints: PlottedPoint[] = [];

  private width = 360;
  private height = 210;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    dwarfs: DwarfData[],
    tnos: TnoData[],
    visibleMask: Uint8Array,
    callbacks: DiagramCallbacks
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.dwarfs = dwarfs;
    this.tnos = tnos;
    this.visibleMask = visibleMask;
    this.callbacks = callbacks;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement!);
    this.resize();
    this.bindEvents();
  }

  public setPlotMode(mode: PlotMode): void {
    this.plotMode = mode;
    this.render();
  }

  public setFullLogX(fullLog: boolean): void {
    this.fullLogX = fullLog;
    this.render();
  }

  public isFullLogX(): boolean {
    return this.fullLogX;
  }

  public setColorMode(mode: ColorMode): void {
    this.colorMode = mode;
    this.render();
  }

  public setShowDwarfs(show: boolean): void {
    this.showDwarfs = show;
    this.render();
  }

  public setVisibleMask(mask: Uint8Array): void {
    this.visibleMask = mask;
    this.render();
  }

  public setSelectedBody(body: SelectableBody | null): void {
    this.selectedKey = body ? `${body.kind}:${body.data.id}` : null;
    this.render();
  }

  public setHoveredBody(body: SelectableBody | null): void {
    const k = body ? `${body.kind}:${body.data.id}` : null;
    if (k === this.hoveredKey) return;
    this.hoveredKey = k;
    this.render();
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(120, parent.clientWidth);
    this.height = Math.max(110, parent.clientHeight);
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  private getMargins() {
    return { left: 42, right: 14, top: 12, bottom: 28 };
  }

  private mapX(a: number): number {
    const m = this.getMargins();
    const plotW = this.width - m.left - m.right;
    if (this.fullLogX) {
      const lo = Math.log10(15);
      const hi = Math.log10(1700);
      const t = (Math.log10(Math.max(15, a)) - lo) / (hi - lo);
      return m.left + t * plotW;
    }
    const lo = 26;
    const hi = 115;
    const t = (a - lo) / (hi - lo);
    return m.left + t * plotW;
  }

  private mapY(val: number): number {
    const m = this.getMargins();
    const plotH = this.height - m.top - m.bottom;
    let t = 0;
    if (this.plotMode === 'ae') {
      t = val / 1.02;
    } else if (this.plotMode === 'ai') {
      t = val / 185;
    } else if (this.plotMode === 'aq') {
      t = val / 85;
    } else {
      // H_V inverted: brighter (-2) at top, faint (10.6) at bottom
      t = (10.6 - val) / (10.6 - -2.0);
    }
    return m.top + (1 - t) * plotH;
  }

  private getYVal(e: number, i: number, q: number, H: number | null | undefined): number | null {
    if (this.plotMode === 'ae') return e;
    if (this.plotMode === 'ai') return i;
    if (this.plotMode === 'aq') return q;
    return H ?? null;
  }

  public render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const m = this.getMargins();
    const plotW = w - m.left - m.right;
    const plotH = h - m.top - m.bottom;

    ctx.clearRect(0, 0, w, h);

    // Subtle plot background
    ctx.fillStyle = 'rgba(5, 10, 22, 0.55)';
    ctx.fillRect(m.left, m.top, plotW, plotH);

    // Clip region for curves & points
    ctx.save();
    ctx.beginPath();
    ctx.rect(m.left, m.top, plotW, plotH);
    ctx.clip();

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 184, 255, 0.08)';
    ctx.lineWidth = 1;
    const xTicks = this.fullLogX ? [20, 30, 50, 100, 200, 500, 1000] : [30, 40, 50, 60, 80, 100];
    for (const xt of xTicks) {
      const px = this.mapX(xt);
      ctx.beginPath();
      ctx.moveTo(px, m.top);
      ctx.lineTo(px, m.top + plotH);
      ctx.stroke();
    }

    const yTicks =
      this.plotMode === 'ae'
        ? [0, 0.2, 0.4, 0.6, 0.8, 1.0]
        : this.plotMode === 'ai'
          ? [0, 30, 60, 90, 120, 150, 180]
          : this.plotMode === 'aq'
            ? [0, 20, 30, 40, 60, 80]
            : [10, 8, 6, 4, 2, 0];
    for (const yt of yTicks) {
      const py = this.mapY(yt);
      ctx.beginPath();
      ctx.moveTo(m.left, py);
      ctx.lineTo(m.left + plotW, py);
      ctx.stroke();
    }

    // Neptune Mean-Motion Resonance reference lines (skip overlapping labels in dense Log view)
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillStyle = 'rgba(125, 211, 252, 0.62)';
    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    let lastResLabelX = -1e9;
    for (const res of RESONANCES) {
      const px = this.mapX(res.a);
      if (px > m.left + 8 && px < m.left + plotW - 8) {
        ctx.beginPath();
        ctx.moveTo(px, m.top + 13);
        ctx.lineTo(px, m.top + plotH);
        ctx.stroke();
        if (px - lastResLabelX >= 24) {
          ctx.fillText(res.label, px, m.top + 9);
          lastResLabelX = px;
        }
      }
    }
    ctx.restore();

    // Constant perihelion curves in a-vs-e mode (q = 30 AU Neptune-crossing, q = 40 AU detached)
    if (this.plotMode === 'ae') {
      const drawQCurve = (qVal: number, color: string, label: string) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        let started = false;
        for (let k = 0; k <= 120; k++) {
          const a = qVal * Math.pow(1700 / qVal, k / 120);
          const e = 1 - qVal / a;
          const px = this.mapX(a);
          const py = this.mapY(e);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        const lx = this.mapX(qVal * 1.65);
        const ly = this.mapY(1 - 1 / 1.65) - 4;
        if (lx < m.left + plotW - 36) ctx.fillText(label, lx, ly);
        ctx.restore();
      };
      drawQCurve(30, 'rgba(59, 130, 246, 0.5)', 'q=30');
      drawQCurve(40, 'rgba(244, 114, 182, 0.42)', 'q=40');
    } else if (this.plotMode === 'ai') {
      // 90 deg retrograde line
      const py90 = this.mapY(90);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.4)';
      ctx.beginPath();
      ctx.moveTo(m.left, py90);
      ctx.lineTo(m.left + plotW, py90);
      ctx.stroke();
      ctx.fillStyle = 'rgba(248, 113, 113, 0.65)';
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillText('Retrograde (i > 90°)', m.left + 6, py90 - 4);
      ctx.restore();
    } else if (this.plotMode === 'aq') {
      const py30 = this.mapY(30);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.45)';
      ctx.beginPath();
      ctx.moveTo(m.left, py30);
      ctx.lineTo(m.left + plotW, py30);
      ctx.stroke();
      ctx.fillStyle = 'rgba(96, 165, 250, 0.7)';
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillText('Neptune (30 AU)', m.left + 6, py30 - 4);
      ctx.restore();
    }

    // Plot visible TNOs (known first, then L1, then L2 on top so discoveries pop!)
    this.plottedPoints = [];
    const drawOrder: number[] = [];
    for (let i = this.tnos.length - 1; i >= 0; i--) {
      if (this.visibleMask[i]) drawOrder.push(i);
    }

    for (const i of drawOrder) {
      const t = this.tnos[i];
      if (!this.fullLogX && (t.a < 26 || t.a > 115)) continue;
      if (this.fullLogX && t.a < 15) continue;
      const yVal = this.getYVal(t.e, t.i, t.q, t.H);
      if (yVal === null) continue;
      const px = this.mapX(t.a);
      const py = this.mapY(yVal);
      if (px < m.left || px > m.left + plotW || py < m.top || py > m.top + plotH) continue;

      const color = getTnoColorHex(t, this.colorMode);
      const isL2 = t.st === 'l2_new' || t.st === 'l2_prev';
      const isL1 = t.st === 'l1';

      ctx.fillStyle = color;
      if (isL2) {
        // Crisp diamond for L2 confirmed discoveries
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.moveTo(px, py - 3.6);
        ctx.lineTo(px + 3.2, py);
        ctx.lineTo(px, py + 3.6);
        ctx.lineTo(px - 3.2, py);
        ctx.closePath();
        ctx.fill();
      } else if (isL1) {
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(px, py, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = this.colorMode === 'colorGR' && t.gr === undefined ? 0.22 : 0.62;
        ctx.beginPath();
        ctx.arc(px, py, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }

      this.plottedPoints.push({
        x: px,
        y: py,
        body: { kind: 'tno', data: t, index: i },
        priority: isL2 ? 2 : isL1 ? 1 : 0,
      });
    }
    ctx.globalAlpha = 1;

    // Plot Dwarf Planets on top as luminous ringed dots (with collision-free labels)
    if (this.showDwarfs) {
      const placedBoxes: Array<[number, number, number, number]> = [];
      const labelPriority = ['sedna', 'eris', 'pluto', 'gonggong', 'haumea', 'makemake', '2014_uz224', '2015_rr245'];
      const sortedDwarfs = [...this.dwarfs].sort((a, b) => {
        const ia = labelPriority.indexOf(a.id);
        const ib = labelPriority.indexOf(b.id);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

      const dwarfCoords: Array<{ d: DwarfData; px: number; py: number }> = [];
      for (const d of sortedDwarfs) {
        if (d.a < 15) continue; // Ceres is at 2.77 AU (main belt)
        if (!this.fullLogX && (d.a < 26 || d.a > 115)) continue;
        const yVal = this.getYVal(d.e, d.i, d.q, d.H);
        if (yVal === null) continue;
        const px = this.mapX(d.a);
        const py = this.mapY(yVal);
        if (px < m.left || px > m.left + plotW || py < m.top || py > m.top + plotH) continue;

        ctx.fillStyle = d.color;
        ctx.strokeStyle = d.orbitColor;
        ctx.lineWidth = d.iau ? 1.6 : 1.1;
        ctx.beginPath();
        ctx.arc(px, py, d.iau ? 4.0 : 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        dwarfCoords.push({ d, px, py });
        this.plottedPoints.push({
          x: px,
          y: py,
          body: { kind: 'dwarf', data: d },
          priority: 3,
        });
      }

      // Draw non-overlapping labels for key dwarfs
      ctx.font = '600 9px "Inter", sans-serif';
      for (const { d, px, py } of dwarfCoords) {
        if (!d.iau && d.id !== 'sedna' && d.id !== 'gonggong') continue;
        const text = d.name;
        const tw = ctx.measureText(text).width + 4;
        const th = 11;
        const candidates: Array<[number, number, CanvasTextAlign]> = [
          [px + 6, py + 3, 'left'],
          [px - 6, py + 3, 'right'],
          [px, py - 7, 'center'],
          [px, py + 13, 'center'],
        ];
        for (const [lx, ly, align] of candidates) {
          const x0 = align === 'left' ? lx : align === 'right' ? lx - tw : lx - tw / 2;
          const x1 = x0 + tw;
          const y0 = ly - th + 2;
          const y1 = ly + 2;
          if (x0 < m.left + 2 || x1 > m.left + plotW - 2 || y0 < m.top + 12 || y1 > m.top + plotH - 2) continue;
          const overlaps = placedBoxes.some(([bx0, by0, bx1, by1]) => x0 < bx1 && x1 > bx0 && y0 < by1 && y1 > by0);
          if (!overlaps) {
            placedBoxes.push([x0 - 2, y0 - 1, x1 + 2, y1 + 1]);
            ctx.textAlign = align;
            ctx.fillStyle = 'rgba(3, 6, 14, 0.72)';
            ctx.fillRect(x0 - 1, y0, tw + 2, th);
            ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
            ctx.fillText(text, lx, ly);
            break;
          }
        }
      }
    }

    // Highlight Hovered & Selected Reticles
    const drawReticle = (key: string | null, stroke: string, radius: number) => {
      if (!key) return;
      const pt = this.plottedPoints.find((p) => `${p.body.kind}:${p.body.data.id}` === key);
      if (!pt) return;
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pt.x - radius - 4, pt.y);
      ctx.lineTo(pt.x - radius + 1, pt.y);
      ctx.moveTo(pt.x + radius - 1, pt.y);
      ctx.lineTo(pt.x + radius + 4, pt.y);
      ctx.moveTo(pt.x, pt.y - radius - 4);
      ctx.lineTo(pt.x, pt.y - radius + 1);
      ctx.moveTo(pt.x, pt.y + radius - 1);
      ctx.lineTo(pt.x, pt.y + radius + 4);
      ctx.stroke();
      ctx.restore();
    };
    drawReticle(this.hoveredKey, 'rgba(226, 232, 240, 0.85)', 6.5);
    drawReticle(this.selectedKey, '#fbbf24', 8.0);

    ctx.restore(); // End clip

    // Axes border
    ctx.strokeStyle = 'rgba(148, 184, 255, 0.26)';
    ctx.lineWidth = 1;
    ctx.strokeRect(m.left, m.top, plotW, plotH);

    // Axis ticks & labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (const xt of xTicks) {
      const px = this.mapX(xt);
      if (px >= m.left - 4 && px <= m.left + plotW + 4) {
        ctx.fillText(String(xt), px, m.top + plotH + 12);
      }
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 10px "Inter", sans-serif';
    ctx.fillText(
      this.fullLogX ? 'Semimajor axis a (AU, log)' : 'Semimajor axis a (AU)',
      m.left + plotW / 2,
      h - 4
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    for (const yt of yTicks) {
      const py = this.mapY(yt);
      if (py >= m.top - 2 && py <= m.top + plotH + 4) {
        ctx.fillText(String(yt), m.left - 6, py + 3);
      }
    }

    ctx.save();
    ctx.translate(11, m.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 10px "Inter", sans-serif';
    const yLabel =
      this.plotMode === 'ae'
        ? 'Eccentricity e'
        : this.plotMode === 'ai'
          ? 'Inclination i (°)'
          : this.plotMode === 'aq'
            ? 'Perihelion q (AU)'
            : 'Abs. Mag H_V';
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }

  private pickNearest(clientX: number, clientY: number): SelectableBody | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: PlottedPoint | null = null;
    let bestScore = Infinity;
    for (const pt of this.plottedPoints) {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d <= 10) {
        const score = d - pt.priority * 1.1;
        if (score < bestScore) {
          bestScore = score;
          best = pt;
        }
      }
    }
    return best ? best.body : null;
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointermove', (e) => {
      const hit = this.pickNearest(e.clientX, e.clientY);
      this.canvas.style.cursor = hit ? 'pointer' : 'crosshair';
      this.setHoveredBody(hit);
      this.callbacks.onHover(hit, e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.setHoveredBody(null);
      this.callbacks.onHover(null, 0, 0);
    });

    this.canvas.addEventListener('click', (e) => {
      const hit = this.pickNearest(e.clientX, e.clientY);
      if (hit) {
        this.callbacks.onSelect(hit);
      }
    });
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
  }
}
