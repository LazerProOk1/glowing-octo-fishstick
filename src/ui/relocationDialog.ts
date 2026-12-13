import type { RelocationRequest } from '../game/relocation';
import { provinceName } from '../game/names';
import { t, formatInt } from '../i18n/ru';
import { el } from './dom';
import { amount, button, fill, line, note } from './landsElements';
import { defaultRelocationCount } from './relocationDialogModel';
import { abandonmentModel, landsError, relocationModel, landsRatio, type LandsState } from './landsModel';

export type LandsCommand =
  | { kind: 'strengthen'; id: number }
  | { kind: 'relocate'; request: RelocationRequest; confirmed: boolean; fingerprint: string }
  | { kind: 'abandon'; id: number; confirmed: boolean; fingerprint: string }
  | { kind: 'return'; id: number };

export const previewFingerprint = (value: unknown): string => JSON.stringify(value);
export interface DialogHandlers {
  state(): LandsState | null;
  command(action: LandsCommand): string | null;
  route(ids: readonly number[]): void;
  pause?(): void;
}

/** One inline dialog in the right column; controls survive simulation refreshes. */
export class RelocationDialog {
  readonly element = el('section', 'lands__dialog');
  private readonly heading = el('h3');
  private readonly fields = el('div', 'lands__fields');
  private readonly destination = el('select', 'lands__input');
  private readonly count = el('input', 'lands__input');
  private readonly full = el('input');
  private readonly preview = el('div', 'lands__details');
  private readonly confirm = el('input');
  private readonly confirmLabel = el('span');
  private readonly confirmation = el('label', 'lands__confirm');
  private readonly submit = button(t('lands.send'), () => this.send());
  private readonly message = el('p', 'lands__warning');
  private mode: 'relocate' | 'abandon' | null = null;
  private home = -1;
  private key = '';
  private destinationKey = '';
  private valid = false;

  constructor(private readonly handlers: DialogHandlers) {
    this.element.hidden = true;
    const targetLabel = el('label', 'lands__field', t('lands.to'));
    targetLabel.append(this.destination);
    const countLabel = el('label', 'lands__field', t('lands.requested'));
    this.count.type = 'number'; this.count.min = '1'; this.count.step = '1';
    countLabel.append(this.count, el('span', 'lands__note', t('relocation.defaultCountHint')));
    this.full.type = 'checkbox';
    const fullLabel = el('label', 'lands__confirm');
    fullLabel.append(this.full, el('span', '', t('lands.fullEvacuation')));
    this.fields.append(targetLabel, countLabel, fullLabel);
    this.confirm.type = 'checkbox';
    this.confirmation.append(this.confirm, this.confirmLabel);
    this.confirm.addEventListener('change', () => this.syncSubmit());
    for (const control of [this.destination, this.count, this.full]) {
      control.addEventListener(control === this.count ? 'input' : 'change', () => {
        this.confirm.checked = false; this.message.textContent = ''; this.update();
      });
    }
    const actions = el('div', 'lands__actions');
    this.submit.classList.add('ui-button--primary');
    actions.append(this.submit, button(t('lands.cancel'), () => this.close()));
    this.message.setAttribute('role', 'status');
    this.element.append(this.heading, this.fields, this.preview, this.confirmation, actions, this.message);
  }

  open(mode: 'relocate' | 'abandon', home: number): void {
    this.close(); this.handlers.pause?.(); this.mode = mode; this.home = home; this.element.hidden = false;
    this.fields.hidden = mode !== 'relocate';
    this.heading.textContent = t(mode === 'relocate' ? 'lands.relocate' : 'lands.abandon');
    this.submit.textContent = t(mode === 'relocate' ? 'lands.send' : 'lands.abandonSubmit');
    this.confirmLabel.textContent = t(mode === 'relocate' ? 'lands.relocationConfirm' : 'lands.abandonConfirm');
    const p = this.handlers.state()?.eco.provinces.find(p => p.id === home);
    this.count.value = String(defaultRelocationCount(p?.pop ?? 0));
    this.update();
    this.element.scrollIntoView({ block: 'nearest' });
    if (mode === 'relocate') this.destination.focus(); else this.confirm.focus();
  }
  close(): boolean {
    const wasOpen = this.mode !== null;
    this.mode = null; this.home = -1; this.key = ''; this.destinationKey = '';
    this.confirm.checked = false; this.full.checked = false; this.valid = false;
    this.message.textContent = ''; this.element.hidden = true;
    if (wasOpen) this.handlers.route([]);
    return wasOpen;
  }
  private request(): RelocationRequest {
    return { home: this.home, target: this.destination.value === '' ? -1 : Number(this.destination.value),
      requested: Number(this.count.value), fullEvacuation: this.full.checked, allowOvercrowding: true };
  }
  update(): void {
    if (!this.mode) return;
    const state = this.handlers.state();
    const source = state?.eco.provinces.find(p => p.id === this.home);
    if (!state || !source) { this.close(); return; }
    if (this.mode === 'relocate') {
      const destinations = state.eco.provinces.filter(p => p.id !== this.home);
      const old = this.destination.value;
      const optionsKey = destinations.map(p => p.id).join(',');
      if (optionsKey !== this.destinationKey) {
        this.destinationKey = optionsKey;
        this.destination.replaceChildren(...destinations.map(p => {
          const o = el('option', '', provinceName(state.eco.seed, p.id)); o.value = String(p.id); return o;
        }));
        if (destinations.some(p => String(p.id) === old)) this.destination.value = old;
      }
      this.count.max = String(Math.max(0, source.pop - (this.full.checked ? 0 : 15)));
      const max = Number(this.count.max);
      if (document.activeElement !== this.count && Number(this.count.value) > max) this.count.value = String(max);
      const request = this.request();
      const p = relocationModel(state, request);
      const key = previewFingerprint({ request, p });
      this.valid = 'preview' in p && p.error === null;
      if (key !== this.key) {
        this.resetConfirmation(key);
        this.preview.replaceChildren(line(t('lands.from'), provinceName(state.eco.seed, this.home)));
        if ('preview' in p && p.preview) {
          const v = p.preview;
          this.preview.append(line(t('lands.departures'), formatInt(v.departures) + ' (' + v.willingness + '%)'),
            line(t('lands.refusals'), formatInt(v.refusals)), line(t('lands.duration'), fill('lands.days', { n: v.days })),
            line(t('lands.losses'), formatInt(p.deaths)), line(t('lands.survivors'), formatInt(p.survivors)),
            line(t('lands.sourceAfter'), p.sourceBefore + ' → ' + p.sourceAfter),
            line(t('lands.targetAfter'), p.targetBefore + ' → ' + landsRatio(p.targetAfter, p.cap)),
            line(t('lands.foodBalance'), amount(p.foodBalance)), el('h4', '', t('lands.cost')),
            line(t('resource.food'), amount(v.food)), line(t('resource.wood'), amount(v.wood)), line(t('resource.authority'), amount(v.authority)),
            note(t('lands.route') + ': ' + [this.home, ...v.route].map(id => provinceName(state.eco.seed, id)).join(' → ')),
            note(t('lands.travelNote')));
          if (v.overcrowding) this.preview.append(note(t('lands.overcrowding'), true));
          if (p.foodBalance < 0) this.preview.append(note(t('lands.foodRisk'), true));
          this.handlers.route([this.home, ...v.route]);
        } else this.handlers.route([]);
        if (p.error) this.preview.append(note(landsError(p.error), true));
      }
    } else {
      const p = abandonmentModel(state, this.home);
      const key = previewFingerprint({ id: this.home, p });
      this.valid = p.error === null;
      if (key !== this.key) {
        this.resetConfirmation(key);
        this.preview.replaceChildren(line(t('lands.from'), provinceName(state.eco.seed, this.home)), note(t('lands.abandonCost')));
        if (p.error !== null) this.preview.append(note(landsError(p.error), true));
        else {
          this.preview.append(note(t(p.independent ? 'lands.abandonPopulated' : 'lands.abandonEmpty'), true),
            line(t('lands.population'), formatInt(p.population)), line(t('lands.buildings'), String(p.buildings)),
            line(t('lands.capacity'), landsRatio(p.burdenBefore, p.capacityBefore) + ' → ' + landsRatio(p.burdenAfter, p.capacityAfter)),
            line(t('lands.upkeep'), amount(p.upkeepBefore) + ' → ' + amount(p.upkeepAfter)));
          if (p.projects) this.preview.append(note(fill('lands.abandonWork', { n: p.projects })));
          if (p.musters) this.preview.append(note(fill('lands.abandonMusters', { n: p.musters })));
          if (!p.projects && !p.musters) this.preview.append(note(t('lands.abandonNoOrders')));
          if (p.affectedGroups) this.preview.append(note(fill('lands.abandonGroups', { n: p.affectedGroups }), true));
          if (p.independent) {
            this.preview.append(el('h4', '', t('lands.abandonShare')));
            const resources = [['food', p.foodShare], ['wood', p.woodShare], ['stone', p.stoneShare]] as const;
            for (const [resource, value] of resources) if (value) this.preview.append(line(t(`resource.${resource}`), amount(value)));
            if (!resources.some(([, value]) => value)) this.preview.append(note(t('lands.noResources')));
          }
          if (p.disconnected.length) this.preview.append(note(fill('lands.abandonConnections', {
            names: p.disconnected.map(id => provinceName(state.eco.seed, id)).join(', '),
          }), true));
        }
      }
    }
    this.syncSubmit();
  }
  private resetConfirmation(key: string): void {
    if (this.key && this.confirm.checked) this.message.textContent = t('lands.changed');
    this.key = key; this.confirm.checked = false;
  }
  private syncSubmit(): void { this.submit.disabled = !this.valid || !this.confirm.checked; }
  private send(): void {
    // Re-read the live state before committing; the confirmation only covers the displayed preview.
    this.update();
    if (this.submit.disabled || !this.mode) return;
    const action: LandsCommand = this.mode === 'relocate'
      ? { kind: 'relocate', request: this.request(), confirmed: this.confirm.checked, fingerprint: this.key }
      : { kind: 'abandon', id: this.home, confirmed: this.confirm.checked, fingerprint: this.key };
    const error = this.handlers.command(action);
    if (error) { this.message.textContent = error; this.confirm.checked = false; this.update(); }
    else this.close();
  }
}
