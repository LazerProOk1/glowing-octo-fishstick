import { abandonProvince } from '../game/abandonment';
import { cancelWorldRelocation, orderWorldRelocation } from '../game/relocationWorld';
import { t } from '../i18n/ru';
import { abandonmentModel, landsError, relocationModel, strengthenError, strengthenLand, type LandsState } from './landsModel';
import { previewFingerprint, type DialogHandlers, type LandsCommand } from './relocationDialog';

export type LandsHost = DialogHandlers & { marks(marks: Uint8Array | null): void };
export type LandsResult = { eco: LandsState['eco']; tribes: LandsState['tribes']; settlers: LandsState['settlers'] };
/** Revalidate against live state, including the preview acknowledged by the player. */
export function applyLandsCommand(state: LandsState, action: LandsCommand): LandsResult | string {
  const { world, tick, eco, tribes, settlers } = state;
  if (action.kind === 'strengthen') {
    const error = strengthenError(state, action.id);
    if (error) return landsError(error);
    const next = strengthenLand(state, action.id);
    return next ? { eco: next, tribes, settlers } : t('lands.changed');
  }
  if (action.kind === 'return') {
    const result = cancelWorldRelocation(state, world, 1, action.id);
    return typeof result === 'string' ? landsError(result) : { ...result, settlers };
  }
  if (!action.confirmed) return t('lands.changed');
  if (action.kind === 'relocate') {
    const p = relocationModel(state, action.request);
    if (p.error) return landsError(p.error);
    if (action.fingerprint !== previewFingerprint({ request: action.request, p })) return t('lands.changed');
    const result = orderWorldRelocation(state, world, 1, action.request, tick);
    return typeof result === 'string' ? landsError(result) : { ...result, settlers };
  }
  const p = abandonmentModel(state, action.id);
  if (p.error) return landsError(p.error);
  if (action.fingerprint !== previewFingerprint({ id: action.id, p })) return t('lands.changed');
  const result = abandonProvince(state, world, 1, action.id, tick);
  return typeof result === 'string' ? landsError(result) : result;
}
