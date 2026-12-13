import type { ResearchState } from '../game/tech/state';
import type { TechId } from '../content/technologies';
import { researchRu as r } from '../i18n/techRu';
import { el } from './dom';
import { idleResearchDirections, latestResearchCompletions, researchNoticeTarget, researchNoticeText } from './researchModel';

/** Persistent idle warning, plus a dismissible notice for newly completed research. */
export class ResearchNotice {
  private readonly root = el('aside', 'research-notice ui-panel');
  private readonly message = el('div');
  private readonly next = el('button', 'ui-button ui-button--primary', r.next);
  private state: ResearchState | null = null;
  private latestKey: string | null = null;
  private recent: TechId[] = [];
  private idleKey = '';
  private dismissed = '';
  private idleCount = 0;

  constructor(parent: HTMLElement, open: () => void) {
    this.root.hidden = true;
    this.message.setAttribute('role', 'status');
    const next = this.next;
    const close = el('button', 'ui-button', r.close);
    next.type = close.type = 'button';
    next.addEventListener('click', open);
    close.addEventListener('click', () => {
      this.recent = [];
      this.dismissed = this.idleKey;
      this.root.hidden = true;
    });
    const actions = el('div', 'research-notice__actions');
    actions.append(next, close);
    this.root.append(this.message, actions);
    parent.append(this.root);
  }

  update(state: ResearchState, opened: boolean): number {
    if (this.state !== state) {
      this.state = state;
      const latest = latestResearchCompletions(state);
      const key = latest.map(id => id + ':' + state.completed[id]).join(',');
      if (this.latestKey !== null && this.latestKey !== key) {
        this.recent = latest;
        this.dismissed = '';
      }
      this.latestKey = key;
      const idle = idleResearchDirections(state);
      this.idleCount = idle.length;
      this.idleKey = idle.join(',');
    }
    if (opened) this.recent = [];
    const show = !opened && (this.recent.length > 0 || (this.idleCount > 0 && this.dismissed !== this.idleKey));
    this.root.hidden = !show;
    if (show) {
      const message = researchNoticeText(state, this.recent);
      if (this.message.textContent !== message) this.message.textContent = message;
      const action = researchNoticeTarget(state, this.recent) ? r.next : r.openTree;
      if (this.next.textContent !== action) this.next.textContent = action;
    }
    return this.idleCount || Number(this.recent.length > 0);
  }

  clear(): void {
    this.state = null; this.latestKey = null; this.recent = [];
    this.idleKey = ''; this.dismissed = ''; this.idleCount = 0;
    this.root.hidden = true;
  }
}
