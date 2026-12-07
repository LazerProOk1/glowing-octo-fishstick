import { el } from './dom';
import { renderChips, type Chip } from './actionChips';

/**
 * A button with its price chips and, only for a non-price blocker, one muted line.
 * The button is disabled without further explanation.
 */
export class ActionBlock {
  readonly root = el('div', 'province-panel__action');
  readonly button: HTMLButtonElement;
  private readonly chips = el('div');
  private readonly blocker = el('p', 'province-panel__secondary');

  constructor(label: string, onClick: () => void) {
    this.button = el('button', 'ui-button province-panel__action-button', label);
    this.button.type = 'button';
    this.button.addEventListener('click', () => {
      if (!this.button.disabled) onClick();
    });
    this.blocker.tabIndex = -1;
    this.root.append(this.button, this.chips, this.blocker);
  }

  update(chips: readonly Chip[], blocker: string | null, disabled: boolean): void {
    const buttonFocused = document.activeElement === this.button;
    const blockerFocused = document.activeElement === this.blocker;
    this.button.disabled = disabled;
    this.chips.replaceChildren(renderChips(chips));
    this.blocker.textContent = blocker ?? '';
    this.blocker.hidden = blocker === null;
    // A disabled button drops focus; hand it to the line and back, so the keyboard user stays here.
    if (buttonFocused && disabled && blocker !== null) this.blocker.focus({ preventScroll: true });
    if (blockerFocused && !disabled) this.button.focus({ preventScroll: true });
  }
}
