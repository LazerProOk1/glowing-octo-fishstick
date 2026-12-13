import type { GameEvent } from '../game/events';
import { provinceName } from '../game/names';
import { t } from '../i18n/ru';

/** Shared chronicle/journal wording, including cumulative travel losses. */
export function relocationEventText(event: GameEvent, seed: string): string | null {
  switch (event.kind) {
    case 'relocationStarted': case 'relocationRedirected':
      return t(`lands.${event.kind}`).replace('{name}', provinceName(seed, event.province))
        .replace('{target}', provinceName(seed, event.target)).replace('{n}', String(event.people));
    case 'relocationArrived': case 'relocationRefuge':
      return t(`lands.${event.kind}`).replace('{name}', provinceName(seed, event.province))
        .replace('{n}', String(event.people)).replace('{deaths}', String(event.deaths));
    case 'relocationLost':
      return t('lands.relocationLost').replace('{name}', provinceName(seed, event.province)).replace('{deaths}', String(event.deaths));
    case 'provinceAbandoned': case 'provinceReleased':
      return t(`lands.${event.kind}`).replace('{name}', provinceName(seed, event.province));
    default: return null;
  }
}
