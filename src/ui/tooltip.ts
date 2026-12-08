import { attitudeWord } from '../game/diplomacy';
import { provinceName } from '../game/names';
import type { Tribe } from '../game/tribes';
import { t, translate } from '../i18n/ru';
import type { BiomeDef } from '../content/biomes/types';
import { isVisible } from '../game/visibility';
import type { Province, World } from '../sim/world/types';
import { el } from './dom';
import { tribeDisplayName } from './tribeSession';

const OFFSET = 14;

/** Tooltip line: biome, land / sea / water (lake), coastal; capitalised. */
export function provinceInfo(p: Province, biomes: readonly BiomeDef[]): string {
  const def = biomes.find((b) => b.id === p.biome);
  const medium = p.water === 'lake' ? t('tip.water') : p.isLand ? t('tip.land') : t('tip.sea');
  const parts = [def ? translate(def.nameKey) : p.biome, medium];
  if (p.coastal) parts.push(t('tip.coastal'));
  const s = parts.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Over fog only the guessable part: «Unexplored land/sea» and the terrain type. Lakes count as sea. */
export function fogInfo(p: Province, biomes: readonly BiomeDef[]): { title: string; info: string } {
  const def = biomes.find((b) => b.id === p.biome);
  const name = def ? translate(def.nameKey) : p.biome;
  return { title: t(p.isLand ? 'tip.unknownLand' : 'tip.unknownSea'), info: name.charAt(0).toUpperCase() + name.slice(1) };
}

/** Small tooltip at the cursor: province id; biome, land/sea, coastal. */
export class ProvinceTooltip {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly tribeEl: HTMLElement;
  private readonly infoEl: HTMLElement;
  private readonly orderEl: HTMLElement;
  private readonly findEl: HTMLElement;
  private finds: ReadonlyMap<number, string> = new Map();
  private tribes: readonly Tribe[] = [];
  private world: World | null = null;
  private id: number | null = null;
  private orderId: number | null = null;
  /** Game visibility by province id; null — no fog, everything is shown. */
  private vis: Uint8Array | null = null;
  private x = 0;
  private y = 0;
  private pressed = false;
  private suppressed = false;
  /** False until the pointer has moved once (no card at 0,0) and while it is over an interface element. */
  private overMap = false;
  /** Province under a client point, read on every move so the card never lags behind the pointer. */
  private resolve: ((clientX: number, clientY: number) => number | null) | null = null;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'tooltip ui-panel');
    this.root.hidden = true;
    this.root.setAttribute('role', 'tooltip');
    this.titleEl = el('div', 'tooltip__title');
    this.tribeEl = el('div', 'tooltip__info');
    this.tribeEl.hidden = true;
    this.infoEl = el('div', 'tooltip__info');
    this.orderEl = el('div', 'tooltip__info');
    this.orderEl.hidden = true;
    this.findEl = el('div', 'tooltip__info');
    this.findEl.hidden = true;
    this.root.append(this.titleEl, this.tribeEl, this.infoEl, this.findEl, this.orderEl);
    parent.append(this.root);
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', this.onLeave, true);
    window.addEventListener('wheel', this.onWheel, { capture: true, passive: true });
    window.addEventListener('pointerleave', this.onAnchorLeave, true);
    window.addEventListener('blur', this.onLeave);
  }

  setResolver(resolve: ((clientX: number, clientY: number) => number | null) | null): void {
    this.resolve = resolve;
  }

  /** Keep the old hover card hidden until the pointer moves again. */
  hide(): void {
    this.suppressed = true;
    this.root.hidden = true;
  }

  setWorld(world: World | null): void {
    this.world = world;
    this.tribes = [];
    this.hide();
    this.setProvince(null);
    this.setOrderInfo(null, null);
  }

  /** Met tribes for province hover labels. */
  setTribes(tribes: readonly Tribe[]): void {
    this.tribes = tribes;
    if (this.id !== null) this.setProvince(this.id);
  }

  /** Visibility for the fog variant; null shows full info everywhere. */
  setVisibility(vis: Uint8Array | null): void {
    this.vis = vis;
    this.setProvince(this.id);
  }

  /** Names of the finds the player knows, by province. */
  setFinds(finds: ReadonlyMap<number, string>): void {
    this.finds = finds;
    this.setProvince(this.id);
  }

  setProvince(id: number | null): void {
    this.id = id;
    this.updateOrderInfo();
    const p = id !== null ? this.world?.provinces[id] : undefined;
    if (!p) {
      this.root.hidden = true;
      return;
    }
    const biomes = this.world?.biomes ?? [];
    const tribe = p.isLand && this.world
      ? this.tribes.find((entry) => entry.met && entry.eco.provinces.some((prov) => prov.id === p.id))
      : undefined;
    if (this.vis && !isVisible(this.vis, p.id) && !tribe) {
      const f = fogInfo(p, biomes);
      this.titleEl.textContent = f.title;
      this.tribeEl.textContent = '';
      this.tribeEl.hidden = true;
      this.infoEl.textContent = f.info;
      this.findEl.hidden = true;
    } else {
      // Land gets its generated name; water is just «Море» / «Озеро» (an id means nothing to a player).
      this.titleEl.textContent = p.isLand && this.world ? provinceName(this.world.params.seed, p.id) : t(p.water === 'lake' ? 'tip.lakeTitle' : 'tip.seaTitle');
      if (tribe && this.world) {
        this.tribeEl.textContent = t('tooltip.tribe')
          .replace('{tribe}', tribeDisplayName(tribe, this.world.params.seed))
          .replace('{attitude}', t(`attitude.${attitudeWord(tribe.attitude)}`));
        this.tribeEl.hidden = false;
      } else {
        this.tribeEl.textContent = '';
        this.tribeEl.hidden = true;
      }
      this.infoEl.textContent = provinceInfo(p, biomes);
      const find = this.finds.get(p.id);
      this.findEl.textContent = find ?? '';
      this.findEl.hidden = find === undefined;
    }
    this.update();
  }

  /** Order line for province id: plain text or ready nodes (a rich card body); null clears it. */
  setOrderInfo(id: number | null, content: string | readonly HTMLElement[] | null): void {
    if (typeof content !== 'object' || content === null) {
      if (this.orderId === id && this.orderEl.textContent === (content ?? '')) return;
      this.orderEl.textContent = content;
    } else this.orderEl.replaceChildren(...content);
    this.orderId = id;
    this.updateOrderInfo();
    this.update();
  }

  private updateOrderInfo(): void {
    this.orderEl.hidden = this.id !== this.orderId || !this.orderEl.textContent;
  }

  destroy(): void {
    window.removeEventListener('pointermove', this.onMove, true);
    window.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('pointerup', this.onUp, true);
    window.removeEventListener('pointercancel', this.onLeave, true);
    window.removeEventListener('wheel', this.onWheel, true);
    window.removeEventListener('pointerleave', this.onAnchorLeave, true);
    window.removeEventListener('blur', this.onLeave);
    this.root.remove();
  }

  private readonly onMove = (e: PointerEvent): void => {
    this.x = e.clientX;
    this.y = e.clientY;
    this.pressed = e.buttons !== 0;
    if (!this.pressed) this.suppressed = false;
    this.overMap = e.target instanceof HTMLCanvasElement;
    const id = this.overMap && this.resolve ? this.resolve(e.clientX, e.clientY) : this.id;
    if (id !== this.id) this.setProvince(id);
    else this.update();
  };

  private readonly onDown = (): void => {
    this.pressed = true;
    this.hide();
  };

  private readonly onUp = (): void => {
    this.pressed = false;
    this.update();
  };

  private readonly onWheel = (): void => this.hide();

  private readonly onAnchorLeave = (e: PointerEvent): void => {
    if (e.target instanceof HTMLCanvasElement) this.onLeave();
  };

  private readonly onLeave = (): void => {
    this.overMap = false;
    this.pressed = false;
    this.update();
  };

  /** Places the tooltip at the cursor without letting it leave the window edge. */
  private update(): void {
    const visible = this.id !== null && !this.pressed && !this.suppressed && this.overMap && this.world !== null;
    this.root.hidden = !visible;
    if (!visible) return;
    const w = this.root.offsetWidth;
    const h = this.root.offsetHeight;
    let left = this.x + OFFSET;
    let top = this.y + OFFSET;
    if (left + w > window.innerWidth - 4) left = this.x - OFFSET - w;
    if (top + h > window.innerHeight - 4) top = this.y - OFFSET - h;
    this.root.style.transform = `translate(${Math.max(4, left)}px, ${Math.max(4, top)}px)`;
  }
}
