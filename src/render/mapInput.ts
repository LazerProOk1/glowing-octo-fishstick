import { screenToWorld, wheelNotches, zoomAt, type Camera, type MapSize } from './camera';

/** Zoom multiplier per wheel notch (deltaY = 100 px). */
const ZOOM_STEP = 1.12;

export interface MapInputHost {
  readonly canvas: HTMLCanvasElement;
  screen(): { width: number; height: number };
  mapSize(): MapSize;
  camera(): Camera;
  setCamera(cam: Camera): void;
  cancelFlight(): void;
  provinceAt(world: { x: number; y: number }): number | null;
  setHoveredProvince(id: number | null): void;
  onClick(world: { x: number; y: number }): void;
}

/** Pointer and wheel input on the map canvas (drag pan, wheel zoom, hover, click). */
export class MapInput {
  private drag: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null;
  private attached = false;
  private ordering = false;

  constructor(private readonly host: MapInputHost) {
    this.attach();
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    const { canvas } = this.host;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('lostpointercapture', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    const { canvas } = this.host;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerUp);
    canvas.removeEventListener('lostpointercapture', this.onPointerUp);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
  }

  destroy(): void {
    this.detach();
    this.host.canvas.style.cursor = '';
  }

  setOrdering(on: boolean): void {
    this.ordering = on;
    this.syncCursor();
  }

  private syncCursor(): void {
    this.host.canvas.style.cursor = this.drag ? 'grabbing' : this.ordering ? 'crosshair' : '';
  }

  /** World cell under a client (CSS) point. */
  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    return this.world(this.local({ clientX, clientY }));
  }

  /** Pointer coordinates in CSS pixels of the Pixi screen. */
  private local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.host.canvas.getBoundingClientRect();
    const { width, height } = this.host.screen();
    return {
      x: ((e.clientX - rect.left) * width) / Math.max(rect.width, 1),
      y: ((e.clientY - rect.top) * height) / Math.max(rect.height, 1),
    };
  }

  private world({ x, y }: { x: number; y: number }): { x: number; y: number } {
    const { width, height } = this.host.screen();
    return screenToWorld(this.host.camera(), x, y, width, height);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !e.isPrimary || this.drag) return;
    this.host.cancelFlight();
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
    this.host.canvas.setPointerCapture(e.pointerId);
    this.syncCursor();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const drag = this.drag;
    if (drag && e.pointerId === drag.id) {
      drag.moved ||= Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= 4;
      const rect = this.host.canvas.getBoundingClientRect();
      const scale = this.host.screen().width / Math.max(rect.width, 1);
      const cam = this.host.camera();
      const k = scale / cam.zoom;
      this.host.setCamera({ ...cam, x: cam.x - (e.clientX - drag.x) * k, y: cam.y - (e.clientY - drag.y) * k });
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
    this.host.setHoveredProvince(this.host.provinceAt(this.world(this.local(e))));
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const drag = this.drag;
    this.drag = null;
    if (this.host.canvas.hasPointerCapture(e.pointerId)) this.host.canvas.releasePointerCapture(e.pointerId);
    this.syncCursor();
    if (e.type !== 'pointerup' || e.button !== 0 || drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= 4) return;
    this.host.onClick(this.world(this.local(e)));
  };

  private readonly onPointerLeave = (): void => {
    if (!this.drag) this.host.setHoveredProvince(null);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.host.cancelFlight();
    const notches = wheelNotches(e.deltaY, e.deltaMode);
    const { x, y } = this.local(e);
    const { width, height } = this.host.screen();
    this.host.setCamera(zoomAt(this.host.camera(), x, y, ZOOM_STEP ** notches, width, height, this.host.mapSize()));
    this.host.setHoveredProvince(this.host.provinceAt(this.world({ x, y })));
  };
}
