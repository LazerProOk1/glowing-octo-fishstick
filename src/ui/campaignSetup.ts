import { DEFAULT_PROFILE, type CampaignProfile, type LateCalendar } from '../game/historyPacing';
import { calendarRu as r, campaignRu } from '../i18n/ruCalendar';
import { el } from './dom';
import type { RejectedSave } from './saveStore';
import './campaignSetup.css';

const PROFILES = ['short', 'standard', 'epic'] as const;

export function campaignDuration(profile: CampaignProfile, late: LateCalendar): string {
  const values = campaignRu[profile];
  return r.duration.replace('{normal}', late === 'oneToOne' ? values.lateNormal : values.normal)
    .replace('{fast}', late === 'oneToOne' ? values.lateFast : values.fast);
}

/** Native modal: the map is visible but cannot receive input before a campaign is selected. */
export class CampaignSetup {
  private readonly root = el('dialog', 'campaign-setup ui-panel');
  private readonly profile = el('select', 'campaign-setup__select');
  private readonly late = el('input');
  private readonly duration = el('p', 'campaign-setup__duration');
  private readonly warning = el('p', 'campaign-setup__warning', r.restartWarning);
  private readonly recovery = el('a', 'ui-button', r.downloadOriginal);
  private recoveryUrl: string | null = null;
  private readonly submit = el('button', 'ui-button ui-button--primary', r.start);
  private readonly cancel = el('button', 'ui-button', r.cancel);
  private confirm: ((profile: CampaignProfile, late: LateCalendar) => void) | null = null;

  constructor(parent: HTMLElement) {
    this.root.setAttribute('aria-label', r.title);
    const form = el('form', 'campaign-setup__form');
    const title = el('h2', 'ui-title', r.title);
    const profileLabel = el('label', 'campaign-setup__field', r.length);
    for (const id of PROFILES) {
      const option = el('option', undefined, campaignRu[id].name);
      option.value = id;
      this.profile.append(option);
    }
    profileLabel.append(this.profile);
    this.late.type = 'checkbox';
    const lateLabel = el('label', 'campaign-setup__check');
    lateLabel.append(this.late, r.late);
    this.duration.setAttribute('aria-live', 'polite');
    this.submit.type = 'submit';
    this.cancel.type = 'button';
    const actions = el('div', 'campaign-setup__actions');
    actions.append(this.recovery, this.cancel, this.submit);
    form.append(title, profileLabel, lateLabel, el('p', 'campaign-setup__hint', r.lateHint),
      this.duration, el('p', 'campaign-setup__hint', r.durationHint), this.warning, actions);
    this.root.append(form);
    parent.append(this.root);

    this.profile.addEventListener('change', () => this.updateDuration());
    this.late.addEventListener('change', () => this.updateDuration());
    this.cancel.addEventListener('click', () => this.clear());
    this.root.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (!this.cancel.hidden) this.clear();
    });
    // Preserve native radio/select/checkbox keyboard behaviour, not game speed hotkeys.
    this.root.addEventListener('keydown', (event) => event.stopPropagation());
    this.root.addEventListener('keyup', (event) => event.stopPropagation());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const confirm = this.confirm;
      const profile = this.selectedProfile();
      const late = this.selectedLate();
      this.clear();
      confirm?.(profile, late);
    });
  }

  get isOpen(): boolean { return this.root.open; }

  open(confirm: (profile: CampaignProfile, late: LateCalendar) => void, restarting = false, rejected: RejectedSave | null = null): void {
    this.confirm = confirm;
    // Until a campaign is selected the renderer has a generated world but no visibility mask.
    this.root.classList.toggle('campaign-setup--unexplored', !restarting);
    this.profile.value = DEFAULT_PROFILE;
    this.late.checked = false;
    this.releaseDownload();
    this.recovery.hidden = rejected === null;
    this.warning.hidden = !restarting && rejected === null;
    this.warning.textContent = rejected ? (rejected.backedUp ? r.recoveredCopy : r.recoveryNoSpace) : r.restartWarning;
    if (rejected) {
      this.recoveryUrl = URL.createObjectURL(new Blob([rejected.text], { type: 'application/json' }));
      this.recovery.href = this.recoveryUrl;
      this.recovery.download = 'settlement-original-save.json';
    }
    this.cancel.hidden = !restarting;
    this.submit.textContent = restarting ? r.restart : r.start;
    this.updateDuration();
    if (!this.root.open) this.root.showModal();
    this.profile.focus();
  }

  clear(): void {
    this.confirm = null;
    this.releaseDownload();
    if (this.root.open) this.root.close();
  }

  private releaseDownload(): void {
    if (this.recoveryUrl !== null) URL.revokeObjectURL(this.recoveryUrl);
    this.recoveryUrl = null;
    this.recovery.removeAttribute('href');
  }

  private selectedProfile(): CampaignProfile {
    return PROFILES.find((id) => id === this.profile.value) ?? DEFAULT_PROFILE;
  }

  private selectedLate(): LateCalendar { return this.late.checked ? 'oneToOne' : 'profile'; }

  private updateDuration(): void {
    this.duration.textContent = campaignDuration(this.selectedProfile(), this.selectedLate());
  }
}
