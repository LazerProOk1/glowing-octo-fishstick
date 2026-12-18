import { t } from '../i18n/ru';
import { el } from './dom';
import './atlasStyle.css';

const KEY = 'settlement:atlas-ink:v1';

/** Local preference only, never persisted to a campaign save or simulation. */
export function mountAtlasStyle(parent: HTMLElement, apply: (active: boolean) => void): void {
  const button = el('button', 'atlas-style');
  button.type = 'button';
  button.setAttribute('aria-label', t('atlas.live'));
  button.title = t('atlas.hint');
  const mark = el('span', 'atlas-style__mark');
  mark.setAttribute('aria-hidden', 'true');
  button.append(mark, el('span', '', t('atlas.live')));
  let live = false;
  try { live = localStorage.getItem(KEY) === '1'; } catch { /* optional preference */ }
  function show(): void {
    document.documentElement.dataset.atlasStyle = live ? 'ink' : 'classic';
    button.setAttribute('aria-pressed', String(live));
    apply(live);
  }
  show();
  button.addEventListener('click', () => {
    live = !live;
    try { localStorage.setItem(KEY, live ? '1' : '0'); } catch { /* the choice works for this page */ }
    show();
  });
  parent.append(button);
}
