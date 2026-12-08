import type { Economy } from '../game/economy';
import { FEAST_AUTHORITY } from '../game/feast';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { ActionBlock } from './actionBlock';
import { feastBlocker, feastChips } from './actionChips';
import { chronicleLines, goalViews } from './chronicleModel';
import { el } from './dom';

/** «Летопись»: the feast, the three current goals, then the dated chronicle of the tribe. */
export class ChroniclePanel {
  readonly element = el('div', 'chronicle');
  private readonly feast: ActionBlock;
  private readonly feastText = el('p', 'chronicle__text', t('feast.text').replace('{n}', String(FEAST_AUTHORITY / 100)));

  constructor(onFeast: () => void) {
    this.feast = new ActionBlock(t('feast.button'), onFeast);
  }

  update(eco: Economy, world: World, tribes?: readonly Tribe[]): void {
    const blocker = feastBlocker(eco);
    const chips = feastChips(eco);
    this.feast.update(chips, blocker, blocker !== null || chips.some(({ short }) => short));
    const goals = el('ul', 'chronicle__goals');
    for (const goal of goalViews(eco, world)) {
      const item = el('li', 'chronicle__goal');
      const head = el('div', 'chronicle__goal-head');
      head.append(el('span', 'chronicle__goal-title', goal.title), el('span', 'chronicle__progress ui-num', goal.progress));
      const bar = el('div', 'chronicle__bar');
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-label', goal.title);
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      bar.setAttribute('aria-valuenow', String(Math.round(goal.ratio * 100)));
      const fill = el('div', 'chronicle__fill');
      fill.style.width = `${Math.round(goal.ratio * 100)}%`;
      bar.append(fill);
      item.append(head, el('p', 'chronicle__text', goal.text), bar, el('p', 'chronicle__reward', goal.reward));
      goals.append(item);
    }
    const lines = chronicleLines(eco.events, eco.seed, tribes, eco.fallenTribes);
    const history = el('ol', 'chronicle__history');
    for (const { line } of lines) history.append(el('li', 'chronicle__line', line));
    if (lines.length === 0) history.append(el('li', 'side-panel__empty', t('chronicle.empty')));
    this.element.replaceChildren(
      el('h3', 'ui-label side-panel__heading', t('feast.title')), this.feastText, this.feast.root,
      el('h3', 'ui-label side-panel__heading', t('chronicle.goals')), goals,
      el('h3', 'ui-label side-panel__heading', t('chronicle.history')), history,
    );
  }
}
