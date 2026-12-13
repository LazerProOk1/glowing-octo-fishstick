import type { Economy } from '../game/economy';
import type { HistoryState } from '../game/history';
import { victoryProgress } from '../game/outcome';
import type { Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { ActionBlock } from './actionBlock';
import { feastBlocker, feastChips } from './actionChips';
import { chronicleLines, feastPreview, goalViews } from './chronicleModel';
import { el } from './dom';
import { victoryPathView } from './outcomeModel';

function progressBar(label: string, ratio: number): HTMLElement {
  const bar = el('div', 'chronicle__bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', label);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const percent = Math.floor(ratio * 100);
  bar.setAttribute('aria-valuenow', String(percent));
  const fill = el('div', 'chronicle__fill');
  fill.style.width = `${percent}%`;
  bar.append(fill);
  return bar;
}

/** Land share toward the goal, subdued rivals, and one line per way to win or lose. */
function victoryPath(eco: Economy, world: World, tribes?: readonly Tribe[]): HTMLElement {
  const view = victoryPathView(victoryProgress({ eco, world, ...(tribes ? { tribes } : {}) }));
  const root = el('div', 'chronicle__path');
  const row = (label: string, value: string): HTMLElement => {
    const head = el('div', 'chronicle__goal-head');
    head.append(el('span', 'chronicle__goal-title', label), el('span', 'chronicle__progress ui-num', value));
    return head;
  };
  root.append(
    row(t('path.land'), view.landValue),
    row(t('path.provinces'), view.provincesValue), progressBar(t('path.landProgress'), view.ratio),
    row(t('path.rivals'), view.rivalsValue),
    el('p', 'chronicle__text', t('path.winLand')),
    el('p', 'chronicle__text', t('path.winRivals')),
    el('p', 'chronicle__text chronicle__path-defeat', view.defeat),
  );
  return root;
}

/** «Летопись»: the path to victory, the feast, the three current goals, then the dated chronicle of the tribe. */
export class ChroniclePanel {
  readonly element = el('div', 'chronicle');
  private readonly feast: ActionBlock;
  private readonly feastText = el('p', 'chronicle__text');

  constructor(onFeast: () => void) {
    this.feast = new ActionBlock(t('feast.button'), onFeast);
  }

  update(
    eco: Economy,
    world: World,
    tribes?: readonly Tribe[],
    owners?: Int16Array,
    settlers?: readonly Settlers[],
    calendar?: HistoryState,
  ): void {
    const blocker = feastBlocker(eco);
    const chips = feastChips(eco);
    const preview = feastPreview(eco);
    this.feastText.textContent = preview ?? '';
    this.feastText.hidden = preview === null;
    this.feast.update(chips, blocker, blocker !== null || chips.some(({ short }) => short));
    const goals = el('ul', 'chronicle__goals');
    for (const goal of goalViews(eco, world, owners, settlers)) {
      const item = el('li', 'chronicle__goal');
      const head = el('div', 'chronicle__goal-head');
      head.append(el('span', 'chronicle__goal-title', goal.title), el('span', 'chronicle__progress ui-num', goal.progress));
      const bar = progressBar(goal.title, goal.ratio);
      item.append(head, el('p', 'chronicle__text', goal.text), bar, el('p', 'chronicle__reward', goal.reward));
      goals.append(item);
    }
    const path = victoryPath(eco, world, tribes);
    const lines = chronicleLines(eco.events, eco.seed, tribes, eco.fallenTribes, calendar);
    const history = el('ol', 'chronicle__history');
    for (const { line, marker } of lines) history.append(el('li', marker ? 'chronicle__line chronicle__line--marker' : 'chronicle__line', line));
    if (lines.length === 0) history.append(el('li', 'side-panel__empty', t('chronicle.empty')));
    this.element.replaceChildren(
      el('p', 'chronicle__text', t('chronicle.subtitle')),
      el('h3', 'ui-label side-panel__heading', t('path.title')), path,
      el('h3', 'ui-label side-panel__heading', t('feast.title')), this.feastText, this.feast.root,
      el('h3', 'ui-label side-panel__heading', t('chronicle.goals')), goals,
      el('h3', 'ui-label side-panel__heading', t('chronicle.history')), history,
    );
  }
}
