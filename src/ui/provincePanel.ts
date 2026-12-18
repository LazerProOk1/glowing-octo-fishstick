import type { Way } from '../content/biomes/types';
import type { RecruitSize } from '../game/armies';
import type { BuildingId } from '../game/buildings';
import type { SettleError } from '../game/settlers';
import { t } from '../i18n/ru';
import { ActionBlock } from './actionBlock';
import { settleBlocker } from './actionChips';
import { buildChoiceButton, type GranaryGuide } from './buildMenu';
import { el } from './dom';
import { icon } from './icons';
import type { DiplomacyHandlers } from './neighboursModel';
import { provincePanelModel, type PanelModel } from './provincePanelModel';
import { attachRichTooltip, hideDetachedRichTooltip, hideRichTooltip, type CardRow, type TooltipCard, type TooltipHandle } from './richTooltip';
import { renderSettleDeparture, replaceDepartureDetails } from './settlerControl';
import { renderAttitudeMeter, renderTribeActions, renderTribeTitle } from './tribeActions';
import { WayPicker } from './wayPicker';

export { provincePanelModel };

const NOOP_DIPLOMACY: DiplomacyHandlers = { onGift() {}, onTrade() {} };

type OwnedProvince = NonNullable<NonNullable<PanelModel>['owned']>;
type Construction = Extract<PanelModel, { construction: object }>['construction'];

function row(label: string, value: string, signed = false, card: TooltipCard | null = null): HTMLElement {
  const item = el('div', 'province-panel__row');
  if (card) attachRichTooltip(item, () => card);
  const amount = el('dd', 'ui-num', value);
  if (signed && value.startsWith('+')) amount.classList.add('province-panel__positive');
  if (signed && value.startsWith('−')) amount.classList.add('province-panel__negative');
  item.append(el('dt', undefined, label), amount);
  return item;
}

/** «Если заселить» rows of an unowned province, the same facts as the settler target card. */
function landFacts(rows: readonly CardRow[]): HTMLElement {
  const list = el('dl', 'province-panel__stats');
  for (const { label, amount, tone } of rows) {
    const item = row(label, amount);
    if (tone !== 'neutral') item.lastElementChild?.classList.add(`province-panel__${tone}`);
    list.append(item);
  }
  return list;
}

/** Section title with a muted hint next to it. */
function heading(title: string, hint?: string): HTMLElement {
  const node = el('h3', 'province-panel__subhead');
  node.append(el('span', 'ui-label', title));
  if (hint) node.append(el('span', 'province-panel__hint', hint));
  return node;
}

/** Stable key of the focused departure control, so a refresh can restore focus by origin or Send. */
function departureFocusKey(active: Element | null): string | null {
  return (active as { getAttribute?: (name: string) => string | null } | null)
    ?.getAttribute?.('data-settle-focus') ?? null;
}

export class ProvincePanel {
  private readonly root = el('section', 'province-panel');
  private readonly name = el('h2', 'province-panel__name');
  private readonly place = el('p', 'province-panel__place');
  private readonly placeText = el('span');
  private readonly tierEl = el('span', 'province-panel__tier');
  private readonly tierTip: TooltipHandle;
  private tierCard: TooltipCard | null = null;
  /** Name, place and close button: stays on top while the card scrolls. */
  private readonly head = el('header', 'province-panel__head');
  private readonly tribeHead = el('div', 'province-panel__tribe');
  private readonly details = el('div', 'province-panel__details');
  private readonly menu = el('div', 'build-menu');
  private readonly recruitRoot = el('div', 'province-panel__action province-panel__recruit');
  private readonly recruitButtons: HTMLButtonElement[] = [];
  private readonly recruitReason = el('p', 'province-panel__secondary');
  private readonly hire: ActionBlock;
  private readonly settle: ActionBlock;
  private readonly picker: WayPicker;
  private construction: Construction | null = null;
  private triggers: (HTMLButtonElement | null)[] = [];
  private openSlot: number | null = null;
  private suggestedBuilding: BuildingId | undefined;
  private departureTarget: number | null = null;
  private departureHome: number | null = null;
  private readonly departureNote = el('p', 'province-panel__warning');

  constructor(
    parent: HTMLElement,
    onClose: () => void,
    private readonly onBuild: (province: number, slot: number, building: BuildingId) => void,
    onHire: (province: number) => void,
    onSettle: (province: number) => void,
    onWay: (province: number, way: Way) => void = () => {},
    private readonly diplomacy: DiplomacyHandlers = NOOP_DIPLOMACY,
    private readonly onRecruit: (province: number, size: RecruitSize) => void = () => {},
    private readonly onSendSettlers: (home: number, target: number) => void = () => {},
  ) {
    const close = el('button', 'ui-button province-panel__close', '×');
    close.type = 'button';
    close.title = t('province.close');
    close.setAttribute('aria-label', t('province.close'));
    close.addEventListener('click', onClose);

    this.root.hidden = true;
    this.menu.hidden = true;
    this.menu.setAttribute('role', 'group');
    this.recruitRoot.hidden = true;
    this.recruitReason.hidden = true;
    this.hire = new ActionBlock(t('scout.hire'), () => {
      if (this.construction) onHire(this.construction.province);
    });
    this.hire.root.hidden = true;
    this.settle = new ActionBlock(t('settle.send'), () => {
      if (this.construction && !this.settle.root.hidden) onSettle(this.construction.province);
    });
    this.settle.root.hidden = true;
    this.picker = new WayPicker((way) => {
      if (this.construction) onWay(this.construction.province, way);
    });
    this.tierEl.hidden = true;
    this.tierTip = attachRichTooltip(this.tierEl, () => this.tierCard);
    this.tierEl.tabIndex = -1;
    this.tribeHead.hidden = true;
    this.departureNote.hidden = true;
    this.place.append(this.placeText, this.tierEl);
    this.head.append(this.name, close, this.place, this.tribeHead);
    this.root.append(this.head, this.details, this.menu, this.recruitRoot, this.hire.root, this.settle.root);
    parent.append(this.root);
  }

  update(model: PanelModel): void {
    const departure = model && 'departure' in model ? model.departure : null;
    const sameDeparture = this.departureTarget === (departure?.target ?? null);
    if (!sameDeparture) {
      this.departureHome = null;
      this.showDepartureError(null);
    }
    this.departureTarget = departure?.target ?? null;
    const construction = model && 'construction' in model ? model.construction : null;
    const sameProvince = this.construction?.province === construction?.province;
    if (!sameProvince) {
      this.settle.root.hidden = true;
      this.picker.close();
    }
    if (!sameProvince || (this.openSlot !== null && !construction?.slots[this.openSlot]?.choices)) {
      this.dismissMenu();
    }
    const focusedTrigger = this.triggers.findIndex((button) => button === document.activeElement);
    const focusedRecruit = this.recruitButtons.findIndex((button) => button === document.activeElement);
    const focusedTribeAction = (document.activeElement as { dataset?: { tribeAction?: string } } | null)?.dataset?.tribeAction;
    const departureFocus = sameDeparture ? departureFocusKey(document.activeElement) : null;
    this.construction = construction;
    this.triggers = [];
    this.recruitButtons.length = 0;
    this.root.hidden = model === null;
    if (!model) {
      this.tribeHead.hidden = true;
      this.tribeHead.replaceChildren();
      this.recruitRoot.hidden = true;
      this.tierCard = null;
      this.tierTip.refresh();
      this.showDepartureError(null);
      hideRichTooltip();
      return;
    }

    this.root.setAttribute('aria-label', model.name);
    this.name.textContent = model.name;
    this.recruitRoot.hidden = !('recruit' in model);
    this.hire.root.hidden = !('hire' in model);
    this.root.className = 'construction' in model
      ? 'province-panel province-panel--own'
      : 'foreign' in model
        ? 'province-panel province-panel--foreign'
        : 'province-panel';
    if ('construction' in model) {
      this.tribeHead.hidden = true;
      this.tribeHead.replaceChildren();
      this.placeText.textContent = `${model.place} · `;
      this.tierEl.textContent = model.owned.tier.label;
      this.tierEl.hidden = false;
      this.tierEl.tabIndex = 0;
      this.tierCard = model.owned.tier.card;
      this.tierTip.refresh();
      this.showOwned(model.owned, model.construction.slots, model.find);
      this.showRecruit(model.construction.province, model.recruit);
      const { chips, blocker, disabled } = model.hire;
      this.hire.update(chips, blocker, disabled);
      if (sameProvince) {
        this.triggers[focusedTrigger]?.focus({ preventScroll: true });
        this.recruitButtons[focusedRecruit]?.focus({ preventScroll: true });
      }
      if (this.openSlot !== null) this.showMenu(this.openSlot);
    } else if ('foreign' in model) {
      this.placeText.textContent = model.place;
      this.tierEl.textContent = '';
      this.tierEl.hidden = true;
      this.tierEl.tabIndex = -1;
      this.tierCard = null;
      this.tierTip.refresh();
      const tribeTop = el('div', 'neighbours__head');
      tribeTop.append(renderTribeTitle(model.foreign));
      if (this.diplomacy.onOpenTribe) {
        const openBtn = el('button', 'ui-button neighbours__show', t('neighbours.open'));
        openBtn.type = 'button';
        openBtn.dataset.tribeAction = `${model.foreign.id}:open`;
        openBtn.addEventListener('click', () => this.diplomacy.onOpenTribe?.(model.foreign.id));
        tribeTop.append(openBtn);
      }
      this.tribeHead.replaceChildren(tribeTop, renderAttitudeMeter(model.foreign));
      this.tribeHead.hidden = false;
      this.details.replaceChildren(
        renderTribeActions(model.foreign, this.diplomacy),
        ...(model.find === null ? [] : [el('p', 'province-panel__find', model.find)]),
      );
      if (focusedTribeAction) {
        const target = this.root.querySelector<HTMLButtonElement>(`button[data-tribe-action="${focusedTribeAction}"]`);
        if (target && !target.disabled) target.focus({ preventScroll: true });
      }
    } else {
      this.tribeHead.hidden = true;
      this.tribeHead.replaceChildren();
      this.placeText.textContent = model.place;
      this.tierEl.textContent = '';
      this.tierEl.hidden = true;
      this.tierEl.tabIndex = -1;
      this.tierCard = null;
      this.tierTip.refresh();
      replaceDepartureDetails(this.details, departureFocus,
        el('p', 'province-panel__secondary', model.status),
        ...(departure ? [
          renderSettleDeparture(departure, this.departureHome, (home) => {
            this.departureHome = home; this.showDepartureError(null);
          }, (home) => this.onSendSettlers(home, departure.target)),
          this.departureNote,
        ] : []),
        heading(t('province.landTitle')),
        landFacts(model.settle.rows),
        ...(model.settle.note ? [el('p', 'province-panel__warning', model.settle.note)] : []),
        ...(model.find === null ? [] : [el('p', 'province-panel__find', model.find)]),
      );
    }
    hideDetachedRichTooltip();
  }

  /** Bring both recruitment and its price into view without placing an order. */
  focusHire(): void {
    if (this.root.hidden || this.hire.root.hidden) return;
    this.hire.root.scrollIntoView({ block: 'nearest' });
    if (this.hire.button.disabled) {
      this.hire.root.tabIndex = -1;
      this.hire.root.focus({ preventScroll: true });
    } else this.hire.button.focus({ preventScroll: true });
  }

  /** Right edge (CSS px) of the card on screen, 0 when hidden: the map left of it is covered. */
  coverRight(): number {
    return this.root.hidden ? 0 : this.root.getBoundingClientRect().right;
  }

  setSettlerAction(home: number | null, error: SettleError | null): void {
    const { construction } = this;
    this.settle.root.hidden = home === null || construction === null || home !== construction.province;
    if (this.settle.root.hidden || construction === null) return;
    this.settle.update(construction.settleChips, settleBlocker(error), error !== null);
  }

  /** Shows the reason of a refused target-first departure, or clears it. */
  showDepartureError(text: string | null): void {
    this.departureNote.textContent = text ?? '';
    this.departureNote.hidden = text === null;
  }

  showGranary(guide: GranaryGuide): void {
    if (this.construction?.province !== guide.province) return;
    if (guide.kind === 'choose') this.showMenu(guide.slot, true, 'granary');
    else this.details.querySelector('.province-panel__slot--working')?.scrollIntoView({ block: 'nearest' });
  }

  private showRecruit(
    province: number,
    model: NonNullable<Extract<PanelModel, { recruit: object }>>['recruit'],
  ): void {
    const title = el('div', 'province-panel__recruit-head ui-label', t('army.recruitTitle'));
    const rowEl = el('div', 'province-panel__recruit-chips');
    for (const chip of model.chips) {
      const btn = el('button', 'ui-button province-panel__recruit-chip');
      btn.type = 'button';
      btn.disabled = chip.disabled;
      btn.title = chip.reason ?? '';
      btn.setAttribute('aria-label', t('army.recruitLabel').replace('{n}', String(chip.size)));
      const sizeEl = el('span', 'province-panel__recruit-size ui-num', chip.label);
      const costEl = el('span', 'province-panel__recruit-cost ui-num');
      const popSpan = el('span', chip.popShort ? 'action-chip--short' : undefined, t('act.people').replace('{n}', String(chip.size)));
      const woodSpan = el('span', chip.woodShort ? 'action-chip--short' : undefined, t('act.wood').replace('{n}', String(chip.size)));
      costEl.append(popSpan, el('span', 'province-panel__recruit-sep', ' · '), woodSpan);
      btn.append(sizeEl, costEl);
      if (chip.forecast) btn.append(el('span', 'province-panel__secondary', chip.forecast));
      attachRichTooltip(btn, () => chip.card);
      btn.addEventListener('click', () => {
        if (!btn.disabled) this.onRecruit(province, chip.size);
      });
      this.recruitButtons.push(btn);
      rowEl.append(btn);
    }
    this.recruitReason.textContent = model.reason ?? '';
    this.recruitReason.hidden = model.reason === null;
    const limitEl = el('p', 'province-panel__secondary', model.limitText ?? '');
    limitEl.hidden = model.limitText === null;
    this.recruitRoot.replaceChildren(title, rowEl, this.recruitReason, limitEl);
    if (model.chips.some(({ forecast }) => forecast !== null)) {
      this.recruitRoot.append(el('p', 'province-panel__secondary', t('outlook.conditional')));
    }
  }

  private showOwned(
    { control, population, fill, growth, populationCard, foodWorkers, otherWorkers, workCards, flow, cards, way }: OwnedProvince,
    slots: Construction['slots'], find: string | null,
  ): void {
    const crowd = el('div', 'province-panel__population');
    const meter = el('div', 'province-panel__meter');
    const bar = el('div', 'province-panel__meter-fill');
    bar.style.width = `${fill * 100}%`;
    meter.setAttribute('aria-hidden', 'true');
    meter.append(bar);
    const top = el('div', 'province-panel__row');
    top.append(el('span', undefined, t('resource.population')), el('span', 'province-panel__pop-value ui-num', population));
    crowd.append(top, meter, el('p', 'province-panel__growth ui-num', growth));
    attachRichTooltip(crowd, () => populationCard);

    const workers = el('dl', 'province-panel__stats');
    workers.append(
      row(t('province.foodWorkers'), String(foodWorkers), false, workCards.food),
      row(t('province.otherWorkers'), String(otherWorkers), false, workCards.other),
    );

    const monthly = el('dl', 'province-panel__stats');
    monthly.append(
      row(t('resource.food'), flow.food, true, cards?.food), row(t('resource.wood'), flow.wood, true, cards?.wood),
      row(t('resource.stone'), flow.stone, true, cards?.stone),
    );

    const boxes = el('div', 'province-panel__slots');
    slots.forEach(({ building }, index) => {
      if (!building) {
        const button = el('button', 'province-panel__slot province-panel__slot--empty');
        button.type = 'button';
        button.title = t('build.open').replace('{n}', String(index + 1));
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-expanded', String(this.openSlot === index));
        button.addEventListener('click', () => {
          if (this.openSlot === index) this.dismissMenu(true);
          else this.showMenu(index, true);
        });
        this.triggers.push(button);
        boxes.append(button);
      } else {
        const box = el('span', 'province-panel__slot province-panel__slot--built');
        box.setAttribute('aria-label', building.title);
        attachRichTooltip(box, () => building.card);
        box.append(icon(building.id, 'province-panel__slot-icon'));
        if (building.progress !== null) {
          box.classList.add('province-panel__slot--working');
          const progress = el('span', 'province-panel__slot-progress');
          progress.style.width = `${100 * building.progress}%`;
          box.append(progress);
        }
        if (building.remaining) box.append(el('span', 'province-panel__slot-eta ui-num', building.remaining));
        this.triggers.push(null);
        boxes.append(box);
      }
    });

    this.picker.update(way);
    this.details.replaceChildren(
      crowd, el('p', 'province-panel__secondary', `${t('governance.control')}: ${control} %`),
      ...(way ? [heading(t('way.title')), this.picker.root] : []),
      heading(t('province.work'), t('province.workHint')), workers,
      heading(t('province.monthlyNet'), t('province.monthlyHint')), monthly,
      heading(t('province.buildings')), boxes,
      ...(slots.some(({ building }) => building?.remaining) ? [el('p', 'province-panel__secondary', t('build.resume'))] : []),
      ...(find === null ? [] : [el('p', 'province-panel__find', find)]),
    );
  }

  private showMenu(slot: number, focus = false, suggested?: BuildingId): void {
    const construction = this.construction;
    const choices = construction?.slots[slot]?.choices;
    const trigger = this.triggers[slot];
    if (!construction || !choices || !trigger) {
      this.dismissMenu();
      return;
    }
    if (this.openSlot === null) {
      window.addEventListener('keydown', this.onEscape, true);
      document.addEventListener('pointerdown', this.onOutside, true);
      document.addEventListener('click', this.onOutside, true);
    } else if (this.openSlot !== slot) {
      this.triggers[this.openSlot]?.setAttribute('aria-expanded', 'false');
    }
    this.openSlot = slot;
    if (focus) this.suggestedBuilding = suggested;
    trigger.setAttribute('aria-expanded', 'true');
    this.menu.setAttribute('aria-label', trigger.title);
    this.menu.hidden = false;

    const active = document.activeElement;
    const focusId = active instanceof HTMLButtonElement && this.menu.contains(active) ? active.dataset.building : undefined;
    const preferred = this.suggestedBuilding;
    const ordered = preferred ? [...choices.filter(({ id }) => id === preferred), ...choices.filter(({ id }) => id !== preferred)] : choices;
    const buttons = ordered.map((choice) => buildChoiceButton(choice, (building) => {
      this.dismissMenu();
      this.onBuild(construction.province, slot, building);
    }));
    this.menu.replaceChildren(...buttons);
    if (focus || focusId !== undefined) {
      if (focus) this.menu.scrollIntoView({ block: 'nearest' });
      const firstEnabled = buttons.find((button) => !button.disabled);
      const sameChoice = buttons.find((button) => !button.disabled && button.dataset.building === focusId);
      const preferredChoice = buttons.find((button) => !button.disabled && button.dataset.building === preferred);
      (sameChoice ?? (preferred ? preferredChoice : firstEnabled) ?? trigger).focus({ preventScroll: true });
    }
  }

  private dismissMenu(restoreFocus = false): void {
    if (this.openSlot === null) return;
    const trigger = this.triggers[this.openSlot];
    this.openSlot = null;
    this.suggestedBuilding = undefined;
    this.menu.hidden = true;
    this.menu.replaceChildren();
    hideDetachedRichTooltip();
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus();
    window.removeEventListener('keydown', this.onEscape, true);
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('click', this.onOutside, true);
  }

  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) this.dismissMenu(true);
  };

  private readonly onOutside = (event: Event): void => {
    const target = event.target;
    if (this.openSlot !== null && target instanceof Node && !this.menu.contains(target)
        && !this.triggers[this.openSlot]?.contains(target)) this.dismissMenu();
  };
}
