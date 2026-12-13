import { Container, DashLineShader, SmoothGraphics, Sprite, Texture } from 'pixi.js';
import { SCOUT_URL } from './assets';
import { MAP_COLORS, hexColor } from './palette';

type Point = { x: number; y: number };
type TokenKind = 'scout' | 'settlers' | 'muster';
/** lift 0..1: how far the token steps aside (down) from a town drawn at the same province centre. */
export type ScoutToken = Point & { id: number; selected: boolean; lift?: number; kind?: TokenKind; progress?: number };
export type ScoutPath = { points: readonly Point[]; preview: boolean };

const INK = 0x1f1d1a;
const PARCHMENT = 0xefe6d2;
const PLAYER = hexColor(MAP_COLORS.player);
const TOKEN_RADIUS = 11;
const END_RADIUS = 3;
const GLYPH_SIZE = 16;
/** Screen px the token moves down when it stands in a town. */
const LIFT_PX = 15;
const GLYPH_URLS: Record<TokenKind, string> = {
  scout: SCOUT_URL,
  settlers: new URL('../../assets/icons/settlers.svg', import.meta.url).href,
  muster: new URL('../../assets/icons/sword.svg', import.meta.url).href,
};

let users = 0;
const loading = new Map<TokenKind, Promise<Texture>>();

/**
 * Rasterises the glyph SVG on a 2D canvas in parchment colour: Pixi's SVG loader plus a sprite tint
 * drew this duotone icon black.
 */
export function rasterGlyph(url: string, px: number, color: number = PARCHMENT): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = px;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, px, px);
        // Colour baked in instead of a sprite tint (tinting rendered black on some GPUs).
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
        ctx.fillRect(0, 0, px, px);
      }
      resolve(Texture.from(canvas));
    };
    img.onerror = () => reject(new Error(`cannot load ${url}`));
    img.src = url;
  });
}

class Token {
  readonly container = new Container();
  private readonly disc = new SmoothGraphics();
  private selected: boolean | null = null;
  private progress: number | undefined;
  private readonly progressBar = new SmoothGraphics();
  private glyph: Sprite | null = null;
  kind: TokenKind = 'scout';

  constructor() {
    this.container.addChild(this.disc, this.progressBar);
  }

  setGlyph(texture: Texture | null): void {
    if ((this.glyph?.texture ?? null) === texture) return;
    this.glyph?.destroy();
    this.glyph = null;
    if (!texture) return;
    const glyph = new Sprite(texture);
    glyph.anchor.set(0.5);
    glyph.width = glyph.height = GLYPH_SIZE;
    this.container.addChild(glyph);
    this.glyph = glyph;
  }

  set({ x, y, selected, lift = 0, progress }: ScoutToken): void {
    this.container.position.set(x, y);
    this.container.pivot.y = -LIFT_PX * lift;
    if (this.progress !== progress) {
      this.progress = progress;
      this.progressBar.clear();
      if (progress !== undefined) {
        this.progressBar.rect(-10, 12, 20, 4).fill(INK);
        this.progressBar.rect(-9, 13, 18 * Math.max(0, Math.min(1, progress)), 2).fill(PARCHMENT);
      }
    }
    if (this.selected === selected) return;
    this.selected = selected;
    const g = this.disc.clear();
    if (selected) {
      g.circle(0, 0, 16).fill({ color: PLAYER, alpha: 0.08 });
      g.circle(0, 0, 14).fill({ color: PLAYER, alpha: 0.16 });
    }
    g.circle(0, 0, TOKEN_RADIUS).fill({ color: INK, alpha: 0.92 });
    g.stroke({ color: PLAYER, width: selected ? 2.5 : 1.5, alignment: 1 });
  }
}

export class ScoutLayer {
  readonly container = new Container();
  private readonly lines = new SmoothGraphics();
  private readonly ends = new SmoothGraphics();
  private readonly dash = new DashLineShader({ dash: 6, gap: 5 });
  private readonly tokens = new Map<number, Token>();
  private readonly textures = new Map<TokenKind, Texture | null>();
  private paths: readonly ScoutPath[] = [];
  private zoom = 1;
  private destroyed = false;

  constructor() {
    this.container.eventMode = 'none';
    this.lines.context.customShader = this.dash;
    this.container.addChild(this.lines, this.ends);
    users++;
    this.loadGlyph('scout');
  }

  setScouts(tokens: readonly ScoutToken[]): void {
    const keep = new Set<number>();
    for (const data of tokens) {
      keep.add(data.id);
      let token = this.tokens.get(data.id);
      if (!token) {
        token = new Token();
        token.container.scale.set(1 / this.zoom);
        this.container.addChild(token.container);
        this.tokens.set(data.id, token);
      }
      const kind = data.kind ?? 'scout';
      token.kind = kind;
      this.loadGlyph(kind);
      token.setGlyph(this.textures.get(kind) ?? null);
      token.set(data);
    }
    for (const [id, token] of this.tokens) {
      if (keep.has(id)) continue;
      this.container.removeChild(token.container);
      token.container.destroy({ children: true });
      this.tokens.delete(id);
    }
  }

  setPaths(paths: readonly ScoutPath[]): void {
    this.paths = paths;
    this.drawPaths();
  }

  clear(): void {
    this.setScouts([]);
    this.setPaths([]);
  }

  hit(worldX: number, worldY: number, zoom: number): number | null {
    const radiusSquared = (TOKEN_RADIUS / zoom) ** 2;
    let hit: number | null = null;
    // Tokens added later are drawn on top.
    for (const [id, { container, kind }] of this.tokens) {
      if (kind !== 'scout') continue;
      const y = container.y - container.pivot.y / zoom; // the drawn centre, after the town lift
      if ((worldX - container.x) ** 2 + (worldY - y) ** 2 <= radiusSquared) hit = id;
    }
    return hit;
  }

  update(zoom: number): void {
    if (this.zoom === zoom) return;
    this.zoom = zoom;
    this.dash.dash = 6 / zoom;
    this.dash.gap = 5 / zoom;
    for (const { container } of this.tokens.values()) container.scale.set(1 / zoom);
    this.drawPaths();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
    this.dash.destroy();
    this.tokens.clear();
    this.textures.clear();
    if (--users !== 0) return;
    for (const [kind, pending] of loading) {
      void pending.then((texture) => {
        if (users !== 0 || loading.get(kind) !== pending) return;
        loading.delete(kind);
        texture.destroy(true);
      }, () => {
        // The load failure was reported above. Allow the next layer to retry.
        if (users === 0 && loading.get(kind) === pending) loading.delete(kind);
      });
    }
  }

  private loadGlyph(kind: TokenKind): void {
    if (this.textures.has(kind)) return;
    this.textures.set(kind, null);
    let pending = loading.get(kind);
    if (!pending) {
      pending = rasterGlyph(GLYPH_URLS[kind], GLYPH_SIZE * 2);
      loading.set(kind, pending);
    }
    void pending.then((texture) => {
      if (this.destroyed) return;
      this.textures.set(kind, texture);
      for (const token of this.tokens.values()) {
        if (token.kind === kind) token.setGlyph(texture);
      }
    }).catch((error: unknown) => console.error(`Failed to load ${kind} glyph`, error));
  }

  private drawPaths(): void {
    this.lines.clear();
    this.ends.clear();
    const radius = END_RADIUS / this.zoom;
    for (const { points, preview } of this.paths) {
      const start = points[0];
      const end = points.at(-1);
      const last = points.at(-2);
      if (!start || !end || !last) continue;
      const style = { color: INK, alpha: preview ? 0.45 : 1, width: 1.5 / this.zoom };
      this.lines.moveTo(start.x, start.y);
      for (const point of points.slice(1, -1)) this.lines.lineTo(point.x, point.y);
      // Stop at the edge of the target ring rather than drawing through its centre.
      const dx = end.x - last.x;
      const dy = end.y - last.y;
      const length = Math.hypot(dx, dy);
      if (length > radius) this.lines.lineTo(end.x - dx * radius / length, end.y - dy * radius / length);
      this.lines.stroke(style);
      this.ends.circle(end.x, end.y, radius).stroke(style);
    }
  }
}
