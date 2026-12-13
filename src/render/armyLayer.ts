import { Container, DashLineShader, SmoothGraphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { MAP_COLORS, hexColor } from './palette';
import { rasterGlyph } from './scoutLayer';

type Point = { x: number; y: number };

/** What the layer needs from the game's ArmyView (src/game/armies.ts). */
export interface ArmyViewLike {
  id: number;
  owner: number;
  province: number;
  warriors: number;
  path: readonly number[];
  /** 0..1 between `province` and `path[0]` (the caller may add the day fraction for smooth motion). */
  progress: number;
  battle: number | null;
  occupyProgress: number;
  gathering?: boolean;
}

/** One drawn army: world position plus a screen-px sideways offset when several share a province. */
export interface ArmyFigure extends Point {
  id: number;
  ink: number;
  warriors: number;
  badge: string;
  selected: boolean;
  occupy: number;
  gathering: boolean;
  offset: number;
}

const INK = 0x1f1d1a;
const PARCHMENT = 0xefe6d2;
const PLAYER = hexColor(MAP_COLORS.player);
const BATTLE = 0x8a3b2e;
const RADIUS = 12;
const GLYPH_SIZE = 18;
/** Screen px between figures sharing a province. */
const SPACING = 44;
/** Screen px the figures stand above the province centre (towns and scouts sit at or below it). */
const LIFT = 14;
const BATTLE_LIFT = 34;
const WARRIOR_URL = new URL('../../assets/icons/warrior.svg', import.meta.url).href;
const badgeStyle = new TextStyle({
  fontFamily: ['Ysabeau Office', 'Segoe UI', 'Arial', 'sans-serif'],
  fontSize: 10,
  fontWeight: '700',
  fill: INK,
});

function centre(world: Pick<World, 'provinces'>, id: number): Point {
  const c = world.provinces[id]?.center ?? { x: 0, y: 0 };
  return { x: c.x + 0.5, y: c.y + 0.5 };
}

/**
 * Figures and battle spots for the views. `colours(owner)` gives the ink a figure is drawn in.
 * Fog is the caller's job: pass AI armies only on provinces visible right now.
 */
export function layoutArmies(
  world: Pick<World, 'provinces'>,
  views: readonly ArmyViewLike[],
  colours: (owner: number) => number,
  selectedId: number | null,
): { figures: ArmyFigure[]; battles: Point[] } {
  const groups = new Map<number, ArmyViewLike[]>();
  for (const view of [...views].sort((a, b) => a.id - b.id)) {
    const group = groups.get(view.province);
    if (group) group.push(view);
    else groups.set(view.province, [view]);
  }
  const figures: ArmyFigure[] = [];
  const battles: Point[] = [];
  for (const [province, group] of groups) {
    const from = centre(world, province);
    if (group.some((view) => view.battle !== null)) battles.push(from);
    group.forEach((view, i) => {
      const next = view.path[0];
      const step = view.battle === null && next !== undefined ? Math.max(0, Math.min(1, view.progress)) : 0;
      const to = next !== undefined ? centre(world, next) : from;
      figures.push({
        id: view.id,
        x: from.x + (to.x - from.x) * step,
        y: from.y + (to.y - from.y) * step,
        ink: colours(view.owner),
        warriors: view.warriors,
        badge: t('army.mapWarriors').replace('{n}', String(view.warriors)),
        selected: view.id === selectedId,
        occupy: Math.max(0, Math.min(1, view.occupyProgress)),
        gathering: view.gathering ?? false,
        offset: (i - (group.length - 1) / 2) * SPACING,
      });
    });
  }
  return { figures, battles };
}

/** Pulse scale of the battle marker at `ms`: a gentle 1 ± 0.08 breath every ~1.6 s. */
export function battlePulse(ms: number): number {
  return 1 + 0.08 * Math.sin((ms / 1600) * Math.PI * 2);
}

const textures = new Map<number, Promise<Texture>>();
function glyphTexture(ink: number): Promise<Texture> {
  let pending = textures.get(ink);
  if (!pending) {
    pending = rasterGlyph(WARRIOR_URL, GLYPH_SIZE * 2, ink);
    textures.set(ink, pending);
  }
  return pending;
}

class Figure {
  readonly container = new Container();
  private readonly halo = new SmoothGraphics();
  private readonly disc = new SmoothGraphics();
  private readonly ring = new SmoothGraphics();
  private readonly glyph = new Sprite();
  private readonly pill = new SmoothGraphics();
  private readonly label = new Text({ text: '', style: badgeStyle, resolution: 3 });
  private key = '';
  private ink = -1;
  private warriors = -1;
  id = -1;

  constructor() {
    this.glyph.anchor.set(0.5);
    this.glyph.width = this.glyph.height = GLYPH_SIZE;
    this.label.anchor.set(0.5);
    this.container.addChild(this.halo, this.disc, this.ring, this.glyph, this.pill, this.label);
  }

  set(f: ArmyFigure): void {
    this.id = f.id;
    this.container.position.set(f.x, f.y);
    this.container.pivot.set(-f.offset, LIFT);
    if (f.ink !== this.ink) {
      this.ink = f.ink;
      this.glyph.visible = false;
      const ink = f.ink;
      void glyphTexture(ink).then((texture) => {
        if (this.ink !== ink || this.glyph.destroyed) return;
        this.glyph.texture = texture;
        this.glyph.width = this.glyph.height = GLYPH_SIZE;
        this.glyph.visible = true;
      }).catch((error: unknown) => console.error('Failed to load the warrior glyph', error));
    }
    const key = `${f.ink}|${f.selected ? 1 : 0}|${Math.round(f.occupy * 60)}|${f.gathering ? 1 : 0}`;
    if (key !== this.key) {
      this.key = key;
      this.draw(f);
    }
    if (f.warriors !== this.warriors) {
      this.warriors = f.warriors;
      this.label.text = f.badge;
      const w = Math.max(16, this.label.width + 8);
      this.pill.clear().roundRect(-w / 2, -6.5, w, 13, 6.5).fill({ color: PARCHMENT }).stroke({ color: INK, width: 1, alpha: 0.85 });
      this.pill.position.set(RADIUS * 0.85, RADIUS * 0.8);
      this.label.position.set(RADIUS * 0.85, RADIUS * 0.8 + 0.5);
    }
  }

  private draw(f: ArmyFigure): void {
    this.halo.clear();
    if (f.selected) {
      this.halo.circle(0, 0, RADIUS + 7).fill({ color: PLAYER, alpha: 0.1 });
      this.halo.circle(0, 0, RADIUS + 4.5).fill({ color: PLAYER, alpha: 0.18 });
    }
    this.disc.clear().circle(0, 0, RADIUS).fill({ color: PARCHMENT, alpha: 0.96 });
    this.disc.stroke({ color: f.selected ? PLAYER : f.ink, width: f.selected ? 2.5 : 1.5, alignment: 1 });
    const ring = this.ring.clear();
    this.glyph.alpha = f.gathering ? 0.45 : 1;
    if (f.gathering) {
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        const r = RADIUS + 4;
        ring.circle(Math.cos(angle) * r, Math.sin(angle) * r, 1.4).fill({ color: f.ink });
      }
    }
    if (f.occupy <= 0) return;
    const r = RADIUS + 3.5;
    ring.circle(0, 0, r).stroke({ color: BATTLE, width: 3, alpha: 0.55 });
    const start = -Math.PI / 2;
    ring.moveTo(Math.cos(start) * r, Math.sin(start) * r).arc(0, 0, r, start, start + f.occupy * Math.PI * 2);
    ring.stroke({ color: BATTLE, width: 3.5, cap: 'round' });
  }
}

/** Crossed spears on a parchment disc, drawn once; the layer pulses it. */
function battleMarker(): Container {
  const g = new SmoothGraphics();
  g.circle(0, 0, 11).fill({ color: PARCHMENT, alpha: 0.96 }).stroke({ color: BATTLE, width: 1.5, alignment: 1 });
  for (const s of [1, -1]) {
    g.moveTo(-6 * s, 6.5).lineTo(5 * s, -4.5).stroke({ color: INK, width: 1.6, cap: 'round' });
    g.poly([6.8 * s, -6.8, 2.6 * s, -5.6, 5.6 * s, -2.6]).fill({ color: INK });
  }
  const c = new Container();
  c.addChild(g);
  return c;
}

/** Army figures, battle markers and the selected army's order arrow. Sprites are pooled (60 FPS). */
export class ArmyLayer {
  readonly container = new Container();
  private readonly lines = new SmoothGraphics();
  private readonly head = new SmoothGraphics();
  private readonly dash = new DashLineShader({ dash: 6, gap: 5 });
  private readonly marks = new Container();
  private readonly pool: Figure[] = [];
  private readonly markers: Container[] = [];
  private figures: ArmyFigure[] = [];
  private battles = 0;
  private path: readonly Point[] = [];
  private selected: number | null = null;
  private zoom = 1;
  private time = 0;

  constructor() {
    this.container.eventMode = 'none';
    this.lines.context.customShader = this.dash;
    this.container.addChild(this.lines, this.head, this.marks);
  }

  set(world: Pick<World, 'provinces'>, views: readonly ArmyViewLike[], colours: (owner: number) => number, selectedId: number | null): void {
    const { figures, battles } = layoutArmies(world, views, colours, selectedId);
    this.figures = figures;
    this.selected = selectedId;
    // The selected figure is drawn last (on top).
    figures.sort((a, b) => Number(a.selected) - Number(b.selected));
    if (this.pool.length < figures.length) {
      while (this.pool.length < figures.length) {
        const figure = new Figure();
        this.pool.push(figure);
        this.container.addChild(figure.container);
      }
      this.container.addChild(this.marks); // markers stay above the figures
    }
    this.pool.forEach((figure, i) => {
      const data = figures[i];
      figure.container.visible = data !== undefined;
      if (data) {
        figure.set(data);
        figure.container.scale.set(1 / this.zoom);
      }
    });
    while (this.markers.length < battles.length) {
      const marker = battleMarker();
      this.markers.push(marker);
      this.marks.addChild(marker);
    }
    this.markers.forEach((marker, i) => {
      const spot = battles[i];
      marker.visible = spot !== undefined;
      if (spot) marker.position.set(spot.x, spot.y);
    });
    this.battles = battles.length;
    this.drawPath();
  }

  /** Province centres of the selected army's route (dashed arrow from its figure); null hides it. */
  setPath(world: Pick<World, 'provinces'>, path: readonly number[] | null): void {
    this.path = (path ?? []).map((id) => centre(world, id));
    this.drawPath();
  }

  clear(): void {
    this.set({ provinces: [] }, [], () => INK, null);
    this.path = [];
    this.drawPath();
  }

  /** Army id under a world point (the drawn disc, after offsets), topmost wins. */
  hit(worldX: number, worldY: number, zoom: number): number | null {
    const r2 = ((RADIUS + 2) / zoom) ** 2;
    let hit: number | null = null;
    for (const f of this.figures) {
      const x = f.x + f.offset / zoom;
      const y = f.y - LIFT / zoom;
      if ((worldX - x) ** 2 + (worldY - y) ** 2 <= r2) hit = f.id;
    }
    return hit;
  }

  update(zoom: number): void {
    if (this.zoom === zoom) return;
    this.zoom = zoom;
    this.dash.dash = 6 / zoom;
    this.dash.gap = 5 / zoom;
    for (const figure of this.pool) figure.container.scale.set(1 / zoom);
    this.drawPath();
  }

  /** Per frame: the battle markers breathe. */
  tick(dtMs: number): void {
    if (this.battles === 0) return;
    this.time += dtMs;
    const s = battlePulse(this.time) / this.zoom;
    for (const marker of this.markers) {
      marker.scale.set(s);
      marker.pivot.y = BATTLE_LIFT;
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.dash.destroy();
    this.pool.length = 0;
    this.markers.length = 0;
  }

  private drawPath(): void {
    this.lines.clear();
    this.head.clear();
    const from = this.figures.find((f) => f.id === this.selected);
    const end = this.path.at(-1);
    if (!from || !end) return;
    const z = this.zoom;
    const points = [{ x: from.x + from.offset / z, y: from.y - LIFT / z }, ...this.path];
    const last = points.at(-2) ?? points[0]!;
    const dx = end.x - last.x;
    const dy = end.y - last.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const ux = dx / length;
    const uy = dy / length;
    const size = 7 / z;
    const style = { color: PLAYER, width: 2 / z, alpha: 0.95 };
    this.lines.moveTo(points[0]!.x, points[0]!.y);
    for (const p of points.slice(1, -1)) this.lines.lineTo(p.x, p.y);
    this.lines.lineTo(end.x - ux * size, end.y - uy * size).stroke(style);
    this.head.poly([
      end.x, end.y,
      end.x - ux * size * 1.6 - uy * size * 0.7, end.y - uy * size * 1.6 + ux * size * 0.7,
      end.x - ux * size * 1.6 + uy * size * 0.7, end.y - uy * size * 1.6 - ux * size * 0.7,
    ]).fill({ color: PLAYER, alpha: 0.95 });
  }
}
