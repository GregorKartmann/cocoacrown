/**
 * Holding-Woche (0.19.0): a weekly goal for the whole holding with Bronze,
 * Silber and Gold, and the Pinnwand's fixed sentences. The server
 * (supabase/007_holding_woche.sql) uses the same numbers; tests/sql_woche.test.ts
 * checks that both agree.
 */
import type { HoldingResource } from './holding';

export type WeekResource = Extract<HoldingResource, 'rezeptpunkte' | 'anteile' | 'kronen' | 'manager'>;

/** In turn, one per week, starting with the week of 7 December 2026. */
export const WEEK_RESOURCES: readonly WeekResource[] = ['rezeptpunkte', 'anteile', 'kronen', 'manager'];
const FIRST_MONDAY = Date.UTC(2026, 11, 7);

/** Bronze, Silber, Gold per member; a holding counts as at least WEEK_MIN_MEMBERS. */
export const WEEK_TARGETS: Record<WeekResource, readonly [number, number, number]> = {
  rezeptpunkte: [80, 250, 600],
  anteile: [60, 200, 500],
  kronen: [30, 100, 250],
  manager: [4, 12, 30],
};
export const WEEK_MIN_MEMBERS = 3;

export const MEDALS = [
  { name: 'Bronze', icon: 'abzeichen/medaille_bronze' },
  { name: 'Silber', icon: 'abzeichen/medaille_silber' },
  { name: 'Gold', icon: 'abzeichen/medaille_gold' },
] as const;

/** What every member gets per medal. */
export const WEEK_REWARDS: readonly { giftBoosts: number; goldenBeans: number; freeHires: number }[] = [
  { giftBoosts: 1, goldenBeans: 0, freeHires: 0 },
  { giftBoosts: 1, goldenBeans: 1, freeHires: 0 },
  { giftBoosts: 1, goldenBeans: 1, freeHires: 1 },
];

/** The Pinnwand's sentences; the server only stores the number (0–11). */
export const QUICK_MESSAGES = [
  'Hallo zusammen!',
  'Gut gemacht!',
  'Danke!',
  'Auf geht’s, Wochenziel!',
  'Ich spende heute Anteile.',
  'Ich spende heute Rezeptpunkte.',
  'Ich spende heute Kronen.',
  'Ich habe einen Manager übrig.',
  'Fast geschafft!',
  'Willkommen in der Holding!',
  'Ich bin ein paar Tage weg.',
  'Gute Nacht!',
] as const;

/** Resource of the week that starts on Monday `week` (YYYY-MM-DD). */
export function weekResource(week: string): WeekResource {
  const n = Math.round((Date.parse(`${week}T00:00:00Z`) - FIRST_MONDAY) / (7 * 86_400_000));
  return WEEK_RESOURCES[((n % 4) + 4) % 4];
}

export function weekTargets(res: WeekResource, members: number): [number, number, number] {
  const m = Math.max(WEEK_MIN_MEMBERS, members);
  const t = WEEK_TARGETS[res];
  return [t[0] * m, t[1] * m, t[2] * m];
}

/** Rewards for a list of medals (1 = Bronze … 3 = Gold). */
export function rewardsFor(tiers: number[]): { giftBoosts: number; goldenBeans: number; freeHires: number } {
  const sum = { giftBoosts: 0, goldenBeans: 0, freeHires: 0 };
  for (const t of tiers) {
    const r = WEEK_REWARDS[t - 1];
    if (!r) continue;
    sum.giftBoosts += r.giftBoosts;
    sum.goldenBeans += r.goldenBeans;
    sum.freeHires += r.freeHires;
  }
  return sum;
}
