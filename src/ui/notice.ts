import { el } from './dom';

const SHOW_MS = 1400;
const ACTION_SHOW_MS = 10000;

export interface NoticeAction {
  label: string;
  onClick: () => void;
}

/** Short caption at the bottom centre (e.g. the map mode name after switching). */
export class Notice {
  private readonly root: HTMLElement;
  private timer = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'notice ui-panel');
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    parent.append(this.root);
  }

  /** With an action the notice stays longer, takes clicks and hides itself after the button is used. */
  show(text: string, action?: NoticeAction): void {
    this.root.textContent = text;
    this.root.classList.toggle('notice--action', action !== undefined);
    if (action) {
      const button = el('button', 'ui-button', action.label);
      button.type = 'button';
      button.addEventListener('click', () => {
        this.hide();
        action.onClick();
      });
      this.root.append(button);
    }
    this.root.hidden = false;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), action ? ACTION_SHOW_MS : SHOW_MS);
  }

  private hide(): void {
    window.clearTimeout(this.timer);
    this.root.hidden = true;
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    this.root.remove();
  }
}
