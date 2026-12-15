// Quality levels (PRD 12, NFR-01): three steps that change only how the game looks (pixel ratio, shadows, SSAO and
// anti-aliasing, how long and how many debris pieces stay, how many ragdolls simulate at once), never what happens in it. Numbers per level come from data/quality.json.
export type QualityLevel = 'low' | 'mid' | 'high';
export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'mid', 'high'];
export const QUALITY_LABEL: Readonly<Record<QualityLevel, string>> = Object.freeze({ low: '낮음', mid: '보통', high: '높음' });
/** ragdollMax: how many knocked-out passengers simulate at once (the rest freeze where they lie). */
/** viewDistance (S8): how far the camera draws (m); the cabin fades into a haze before it. */
/** shadowSize (S9): the shadow map's size (px); postFx: SSAO and 4× MSAA through a post-processing frame. */
export interface QualitySettings { pixelRatio: number; shadows: boolean; shadowSize: number; postFx: boolean; debrisSeconds: number; debrisMax: number; ragdollMax: number; viewDistance: number }
export interface QualityConfig { default: QualityLevel; levels: Record<QualityLevel, QualitySettings> }
/** Settings menu: low → mid → high → low. */
export const nextQuality = (q: QualityLevel): QualityLevel => QUALITY_LEVELS[(QUALITY_LEVELS.indexOf(q) + 1) % QUALITY_LEVELS.length];
/** Settings menu: cycles through the allowed values (wraps around). */
export function nextOption(options: readonly number[], current: number): number {
  const i = options.indexOf(current);
  return options[(i + 1) % options.length];
}
