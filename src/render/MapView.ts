import {
  BufferImageSource,
  Container,
  GlProgram,
  Mesh,
  MeshGeometry,
  RendererType,
  type Application,
  type Shader,
  type TextureSource,
  type UniformGroup,
  type WebGLRenderer,
} from 'pixi.js';
import { DEFAULT_SIZE, SIZE_PRESETS } from '../sim/world/params';
import type { World } from '../sim/world/types';
import { createMapShader } from './mapShaderSetup';
import type { FrameStats } from './frameBench';
import { benchmarkFrames } from './gpuBench';
import { CameraFlight, fitProvinces, revealCamera } from './cameraFlight';
import { startView } from './startView';
import { clampCamera, minZoom, type Camera, type MapSize } from './camera';
import { MapInput } from './mapInput';
import { bakeWorld, type WorldBake } from './bakeWorld';
import type { Rect } from './derived';
import { DEFAULT_FILL, MAP_MODES, mapModeById, type MapMode, type ProvinceRGBA } from './mapModes';
import { MAP_FRAGMENT, MAP_VERTEX } from './mapShader';
import { PROVINCE_FLAGS, ProvinceData, WEBGL2_MIN_TEXTURE_SIZE } from './provinceData';
import { FogLayer } from './fogLayer';
import { RiverLayer } from './riverLayer';
import { FindLayer, type FindMarker } from './findLayer';
import { ScoutLayer, type ScoutPath, type ScoutToken } from './scoutLayer';
import { TownLayer } from './townLayer';
import { TribeTownLayer, type TribeTown } from './tribeTownLayer';
import { LabelLayer } from './labelLayer';
import { TribeLabelLayer, type TribeLabel } from './tribeLabelLayer';
import { installTribeDebug } from './debugTribes';
import { coastAt, pickProvince, type ProvinceMaps } from './softProvince';
import {
  createAtlasPlaceholder,
  createWorldTextures,
  destroyWorldTextures,
  loadAtlas,
  rgba8,
  type WorldTextures,
} from './textures';

/** Map shader and overlays. Owns the camera; pointer and wheel input live in MapInput. */
export class MapView {
  private readonly app: Application;
  private readonly root = new Container();
  private readonly geometry: MeshGeometry;
  private readonly shader: Shader;
  private readonly mesh: Mesh<MeshGeometry, Shader>;
  private readonly rivers = new RiverLayer();
  private readonly towns = new TownLayer();
  private readonly tribeTowns = new TribeTownLayer();
  private readonly labels = new LabelLayer();
  private readonly tribeLabels = new TribeLabelLayer();
  private ownIds: readonly number[] = [];
  private readonly scouts = new ScoutLayer();
  private readonly finds = new FindLayer();
  private readonly uniforms: UniformGroup;
  private readonly camU = new Float32Array(4);
  private readonly viewU = new Float32Array(2);
  /** Map size in cells; before the first setWorld — the default size. */
  private map: MapSize = { ...SIZE_PRESETS[DEFAULT_SIZE] };
  private readonly worldU = new Float32Array([this.map.w, this.map.h]);
  /** Placeholder for the world textures before the first setWorld. */
  private readonly blank: TextureSource;
  private atlas: TextureSource;
  private textures: WorldTextures | null = null;
  private world: World | null = null;
  /** Display owner maps and the shore height (the same arrays as in the textures): used for hover. */
  private owners: ProvinceMaps | null = null;
  /** Province data (mode fill colour, flags) and its texture; present while a world is shown. */
  private provData: ProvinceData | null = null;
  private provSource: BufferImageSource | null = null;
  /** Fog of war and own provinces (province state texture, river fog filter). */
  private readonly fog: FogLayer;
  private mode: MapMode;
  private readonly maxTextureSize: number;
  private cam: Camera = { x: this.map.w / 2, y: this.map.h / 2, zoom: 1 };
  private hovered: number | null = null;
  private readonly hoverListeners = new Set<(id: number | null) => void>();
  private readonly clickListeners = new Set<(id: number | null) => void>();
  private readonly scoutClickListeners = new Set<(id: number) => void>();
  private readonly flight = new CameraFlight();
  private readonly input: MapInput;
  private provinceClicksOnly = false;
  private destroyed = false;

  constructor(app: Application) {
    this.app = app;
    const first = MAP_MODES[0];
    if (!first) throw new Error('MAP_MODES is empty');
    this.mode = first;
    const gl = app.renderer.type === RendererType.WEBGL ? (app.renderer as WebGLRenderer).gl : null;
    this.maxTextureSize = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : WEBGL2_MIN_TEXTURE_SIZE;
    this.blank = createAtlasPlaceholder();
    this.atlas = createAtlasPlaceholder();
    const program = GlProgram.from({ vertex: MAP_VERTEX, fragment: MAP_FRAGMENT, name: 'map' });
    const { shader, uniforms } = createMapShader(program, this.blank, this.atlas, this.camU, this.viewU, this.worldU);
    this.shader = shader;
    this.uniforms = uniforms;
    const quad = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    this.geometry = new MeshGeometry({
      positions: quad,
      uvs: quad.slice(),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    this.mesh = new Mesh<MeshGeometry, Shader>({ geometry: this.geometry, shader: this.shader });
    this.fog = new FogLayer(this.shader, this.uniforms, this.rivers.container, this.maxTextureSize, app.renderer);
    this.mesh.visible = false;
    this.root.addChild(this.mesh, this.rivers.container, this.tribeTowns.container, this.towns.container, this.tribeLabels.container, this.labels.container, this.finds.container, this.scouts.container);
    app.stage.addChild(this.root);

    this.input = new MapInput({
      canvas: app.canvas,
      screen: () => app.screen,
      mapSize: () => this.map,
      camera: () => this.cam,
      setCamera: (cam) => {
        this.cam = cam;
        this.sync();
      },
      cancelFlight: () => this.flight.cancel(),
      provinceAt: (p) => this.provinceAt(p),
      setHoveredProvince: (id) => this.setHoveredProvince(id),
      onClick: (p) => {
        const scout = this.provinceClicksOnly ? null : this.scouts.hit(p.x, p.y, this.cam.zoom);
        if (scout !== null) {
          for (const cb of this.scoutClickListeners) cb(scout);
          return;
        }
        const id = this.provinceAt(p);
        for (const cb of this.clickListeners) cb(id);
      },
    });
    app.renderer.on('resize', this.onResize);
    app.ticker.add(this.flushProvinceData);
    if (import.meta.env.DEV) installTribeDebug(this, () => this.world, () => this.ownIds);

    loadAtlas()
      .then((source) => {
        if (this.destroyed) {
          source.destroy();
          return;
        }
        const old = this.atlas;
        this.atlas = source;
        this.shader.resources.uAtlas = source;
        old.destroy();
      })
      .catch((err: unknown) => console.error('failed to load the terrain atlas', err));
    this.sync();
  }

  /** Current map mode. */
  get mapMode(): MapMode {
    return this.mode;
  }

  /** Current camera (a copy). */
  get camera(): Camera {
    return { ...this.cam };
  }

  /**
   * Shows the world; the textures of the previous world are released.
   * bake — textures baked in the worker; without it we bake on the main thread (several seconds).
   */
  setWorld(world: World, bake: WorldBake = bakeWorld(world)): void {
    this.flight.cancel();
    const next = createWorldTextures(world, bake);
    const res = this.shader.resources;
    res.uTerrain = next.terrain;
    res.uHeight = next.height;
    res.uSurface = next.surface;
    res.uBiomeColor = next.biomeColor;
    res.uSeaDepth = next.seaDepth;
    res.uProvince = next.province;
    res.uProvinceSea = next.provinceSea;
    res.uPalette = next.palette;
    const resized = world.w !== this.map.w || world.h !== this.map.h;
    this.map = { w: world.w, h: world.h };
    const old = this.textures;
    if (!old || resized) {
      // First world or a different size: the whole map on screen.
      const { width, height } = this.app.screen;
      this.cam = { x: world.w / 2, y: world.h / 2, zoom: minZoom(width, height, this.map) };
    }
    this.textures = next;
    this.towns.setTowns(null, []);
    this.tribeTowns.setTowns(null, []);
    this.labels.setWorld(world);
    this.tribeLabels.setWorld(world);
    this.scouts.clear();
    this.setOrdering(false);
    this.world = world;
    this.owners = { w: world.w, h: world.h, land: bake.provinceRG, sea: bake.provinceSeaRG, surface: bake.surface };
    this.worldU[0] = world.w;
    this.worldU[1] = world.h;
    const owners = this.owners;
    this.rivers.setRivers(world.rivers, (x, y) => coastAt(owners, x, y));
    this.setProvinceTexture(world);
    // Only now the river filter points at the new textures: the old ones are safe to destroy.
    if (old) destroyWorldTextures(old);
    this.setHoveredProvince(null);
    this.mesh.visible = true;
    this.sync();
  }

  /** Winter look strength 0..1 (snow and a cool cast on land). */
  setWinter(v: number): void {
    if (this.uniforms.uniforms.uWinter === v) return;
    this.uniforms.uniforms.uWinter = v;
    this.uniforms.update();
  }

  setTowns(towns: readonly { province: number; pop: number }[]): void { this.towns.setTowns(this.world, towns); }
  /** Town icons of foreign tribes (explored provinces only; the caller filters), in tribe colours. */
  setTribeTowns(towns: readonly TribeTown[]): void { this.tribeTowns.setTowns(this.world, towns); }
  setScouts(tokens: readonly ScoutToken[]): void { this.scouts.setScouts(tokens); }
  setScoutPaths(paths: readonly ScoutPath[]): void { this.scouts.setPaths(paths); }
  setFinds(list: readonly FindMarker[]): void { this.finds.setFinds(list); }
  setOrdering(on: boolean, provinceClicksOnly = false): void {
    this.provinceClicksOnly = on && provinceClicksOnly;
    this.input.setOrdering(on);
  }
  /**
   * Switches the map mode: recomputes the colours of all provinces by mode.color and uploads
   * the data texture once. An unknown id is an error.
   */
  setMapMode(modeId: string): void {
    const mode = mapModeById(modeId);
    if (!mode) throw new Error(`unknown map mode ${modeId}`);
    this.mode = mode;
    const data = this.provData;
    const world = this.world;
    if (!data || !world || !this.provSource) return;
    this.applyFill(data.applyMode(mode, world));
    this.provSource.update();
  }

  /**
   * Changes the texel of one province (RGB — fill colour, A — flags, see PROVINCE_FLAGS).
   * If RGB is non-zero, the FILL bit is set automatically (the caller need not set it).
   * A channel outside the integers 0..255 is a RangeError. Only the changed range goes to the GPU, once
   * per frame. Switching the map mode recomputes the colours (the state flags — bits 0–2 — are kept).
   */
  setProvinceData(id: number, rgba: ProvinceRGBA): void {
    if (!this.provData) return;
    const filled = rgba[0] !== 0 || rgba[1] !== 0 || rgba[2] !== 0;
    this.provData.set(id, filled ? [rgba[0], rgba[1], rgba[2], rgba[3] | PROVINCE_FLAGS.FILL] : rgba);
    // A fill in a mode without fills: the shader starts reading the data texture.
    if (filled && this.uniforms.uniforms.uFill === 0) this.applyFill(true);
  }

  /**
   * Fog visibility by province id (0 unknown, otherwise visible), length = province count, e.g.
   * startVisibility. The first call for a world turns the fog on; until then the whole map shows.
   */
  setVisibility(vis: Uint8Array): void {
    this.fog.setVisibility(vis);
    this.labels.setVisibility(vis);
  }

  /** Smooth camera flight to a world cell and zoom (ease-in-out, clamped); user drag/zoom cancels it. */
  flyTo(cell: { x: number; y: number }, zoom: number, ms: number): void {
    const { width, height } = this.app.screen;
    const to = clampCamera({ x: cell.x, y: cell.y, zoom }, width, height, this.map);
    this.flight.start(clampCamera(this.cam, width, height, this.map), to, ms);
  }

  /** Pans (same zoom) so the cell is on screen and right of `coverLeft` px; no move when it already is. */
  reveal(cell: { x: number; y: number }, ms: number, coverLeft = 0, coverTop = 0): void {
    const to = revealCamera(this.cam, cell, this.app.screen, coverLeft, coverTop);
    if (to) this.flyTo(to, to.zoom, ms);
  }

  /** Flies so all the provinces fit on screen (right of `coverLeft` px); no-op without a known one. */
  flyToProvinces(ids: readonly number[], ms = 700, coverLeft = 0): void {
    const to = this.world && fitProvinces(this.world, ids, this.app.screen, coverLeft);
    if (to) this.flyTo(to, to.zoom, ms);
  }

  /** Province under a client (CSS) point on the canvas, null off the map. */
  provinceAtClient(clientX: number, clientY: number): number | null {
    return this.provinceAt(this.input.toWorld(clientX, clientY));
  }

  /** Cell and zoom putting the start group and its neighbours in the middle third of the screen. */
  startView(group: readonly number[]): { cell: { x: number; y: number }; zoom: number } | null {
    const { width, height } = this.app.screen;
    return this.world ? startView(this.world, group, width, height) : null;
  }

  /** The player's own provinces: a crisp border in the player colour; the rest lose the flag. */
  setOwnProvinces(ids: Iterable<number>): void {
    const own = [...ids];
    this.fog.setOwnProvinces(own);
    this.labels.setOwnProvinces(own);
    this.tribeLabels.setOwnProvinces(own);
    this.ownIds = own;
  }

  /** Owner index per province (0 none, 1 player, 2..255 tribe; authoritative), colours by owner index, met tribes' names. */
  setProvinceOwners(owners: ArrayLike<number>): void { this.fog.setOwners(owners); }
  setOwnerColours(colours: readonly number[]): void { this.fog.setOwnerColours(colours); }
  setWarOwners(ownerIds: readonly number[]): void { this.fog.setWarOwners(ownerIds); }
  setTribeLabels(labels: readonly TribeLabel[]): void { this.tribeLabels.set(labels); }

  /** Settler mode: valid targets washed in the player ink, other foreign land dimmed; null clears. */
  setSettleMarks(marks: Uint8Array | null): void { this.fog.setMarks(marks); }

  /** Fog switch: off shows the whole world without changing the visibility data. */
  setFogEnabled(on: boolean): void { this.fog.setEnabled(on); }

  /**
   * Uploads to the GPU the rows of the terrain, biome colour, height and water owner map textures
   * (its alpha is the water kind by biome) that `rect` touches —
   * after updateDerivedRect over the same arrays that were passed to setWorld (bake).
   * The rectangle is clipped to the map edges; entirely off-map or empty — does nothing.
   */
  updateRegion(rect: Rect): void {
    const t = this.textures;
    if (!t || rect.w <= 0 || rect.h <= 0) return;
    const w = this.map.w;
    const y0 = Math.max(0, Math.floor(rect.y));
    const y1 = Math.min(this.map.h, Math.ceil(rect.y + rect.h));
    if (y1 <= y0) return;
    const start = y0 * w;
    const end = y1 * w;
    for (const src of [t.terrain, t.height, t.biomeColor, t.provinceSea]) {
      if (src instanceof BufferImageSource) src.update(start, end);
    }
  }

  setHoveredProvince(id: number | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.uniforms.uniforms.uHovered = id ?? -1;
    this.uniforms.update();
    for (const cb of this.hoverListeners) cb(id);
  }

  /** Subscribes to province changes under the cursor; returns an unsubscribe function. */
  onHover(cb: (id: number | null) => void): () => void {
    this.hoverListeners.add(cb);
    return () => this.hoverListeners.delete(cb);
  }

  onProvinceClick(cb: (id: number | null) => void): () => void {
    this.clickListeners.add(cb);
    return () => this.clickListeners.delete(cb);
  }

  onScoutClick(cb: (id: number) => void): () => void {
    this.scoutClickListeners.add(cb);
    return () => this.scoutClickListeners.delete(cb);
  }

  /** Honest frame benchmark (see benchmarkFrames). */
  benchmark(frames = 120): FrameStats | null { return benchmarkFrames(this.app, frames); }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hoverListeners.clear();
    this.clickListeners.clear();
    this.scoutClickListeners.clear();
    this.input.destroy();
    this.app.renderer.off('resize', this.onResize);
    this.app.ticker.remove(this.flushProvinceData);
    this.root.removeFromParent();
    this.rivers.destroy();
    this.towns.destroy();
    this.tribeTowns.destroy();
    this.labels.destroy();
    this.tribeLabels.destroy();
    this.scouts.destroy();
    this.finds.destroy();
    this.mesh.destroy();
    this.geometry.destroy();
    this.fog.destroy();
    this.shader.destroy(true);
    if (this.textures) destroyWorldTextures(this.textures);
    this.textures = null;
    this.world = null;
    this.owners = null;
    this.provSource?.destroy();
    this.provSource = null;
    this.provData = null;
    this.blank.destroy();
    this.atlas.destroy();
    this.root.destroy();
  }

  /** A new province data texture for the world, with the current mode colours right away. */
  private setProvinceTexture(world: World): void {
    const data = new ProvinceData(world.provinces.length, this.maxTextureSize);
    const anyFill = data.applyMode(this.mode, world);
    const source = rgba8(data.data, data.width, data.height, false);
    this.shader.resources.uProvData = source;
    this.provSource?.destroy();
    this.provSource = source;
    this.provData = data;
    this.uniforms.uniforms.uProvDataW = data.width;
    this.applyFill(anyFill);
    // Same layout as the data texture (uProvDataW serves both).
    this.fog.setWorld(world.provinces.length, world.w, world.h);
  }

  private applyFill(anyFill: boolean): void {
    // Mode without fills — the shader does not read the data texture at all: the map looks mode-less.
    this.uniforms.uniforms.uFill = anyFill ? (this.mode.fill ?? DEFAULT_FILL) : 0;
    this.uniforms.update();
  }

  /** Once per frame: upload of the texels changed by setProvinceData and the state setters (one range each). */
  private readonly flushProvinceData = (): void => {
    const range = this.provData?.takeDirty();
    if (range && this.provSource) this.provSource.update(range.start, range.end);
    this.fog.flush(this.app.ticker.deltaMS);
    this.labels.flush();
    const cam = this.flight.step(this.app.ticker.deltaMS);
    if (cam) {
      this.cam = cam;
      this.sync();
    }
  };

  /** Applies the camera constraints and aligns the shader and overlays. */
  private sync(): void {
    const { width, height } = this.app.screen;
    this.cam = clampCamera(this.cam, width, height, this.map);
    const { x, y, zoom } = this.cam;
    this.mesh.scale.set(width, height);
    this.camU[0] = x;
    this.camU[1] = y;
    this.camU[2] = zoom;
    this.camU[3] = this.app.renderer.resolution;
    this.viewU[0] = width;
    this.viewU[1] = height;
    this.uniforms.update();
    for (const layer of [this.rivers, this.towns, this.tribeTowns, this.finds, this.scouts]) {
      layer.container.scale.set(zoom);
      layer.container.position.set(width / 2 - x * zoom, height / 2 - y * zoom);
      layer.update(zoom);
    }
    this.labels.sync(this.cam, width, height);
    this.tribeLabels.sync(this.cam, width, height);
  }

  /** CPU pick mirrors the shader's softSide, so the picked province is the highlighted one. */
  private provinceAt({ x, y }: { x: number; y: number }): number | null {
    const world = this.world;
    const owners = this.owners;
    if (!world || !owners) return null;
    const id = pickProvince(owners, x, y);
    return id !== null && world.provinces[id] ? id : null;
  }

  private readonly onResize = (): void => this.sync();
}
