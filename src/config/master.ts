/**
 * Meisterrezepte (0.11.0): once every node of the Rezeptlabor is at its top
 * rank, the Meisterbuch opens for good. Its five recipes have no top rank;
 * each rank costs more Rezeptpunkte and takes longer. Ranks survive the brand
 * sale and the move to a new Filiale.
 */
export type MasterId = 'edelkakao' | 'feinconche' | 'doppelform' | 'kuehlkette' | 'meistersiegel';

export interface MasterRecipe {
  id: MasterId;
  name: string;
  icon: string;
  /** Effect of one rank (share). */
  per: number;
  perRank: string;
  effect: (rank: number) => string;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

export const MASTER: MasterRecipe[] = [
  { id: 'edelkakao', name: 'Edelkakao', icon: 'meisterrezepte/symbole/edelkakao', per: 0.03, perRank: '+3 % Verkaufspreis', effect: (r) => `+${pct(0.03 * r)} Verkaufspreis` },
  { id: 'feinconche', name: 'Feinconche', icon: 'meisterrezepte/symbole/feinconche', per: 0.03, perRank: '+3 % Tempo aller Etagen', effect: (r) => `+${pct(0.03 * r)} Tempo aller Etagen` },
  { id: 'doppelform', name: 'Doppelform', icon: 'meisterrezepte/symbole/doppelform', per: 0.03, perRank: '+3 % Ware pro Zyklus', effect: (r) => `+${pct(0.03 * r)} Ware pro Zyklus` },
  { id: 'kuehlkette', name: 'Kühlkette', icon: 'meisterrezepte/symbole/kuehlkette', per: 0.04, perRank: '+4 % Ladung für Aufzug und Lieferwagen', effect: (r) => `+${pct(0.04 * r)} Ladung für Aufzug und Lieferwagen` },
  { id: 'meistersiegel', name: 'Meistersiegel', icon: 'meisterrezepte/symbole/meistersiegel', per: 0.05, perRank: '+5 % Lohn für Lieferverträge', effect: (r) => `+${pct(0.05 * r)} Lohn für Lieferverträge` },
];

export const MASTER_IDS = MASTER.map((m) => m.id);
export const MASTER_BY_ID = Object.fromEntries(MASTER.map((m) => [m.id, m])) as Record<MasterId, MasterRecipe>;

/** Rezeptpunkte for the next rank when `rank` ranks are done. */
export function masterCost(rank: number): number {
  return Math.round(8 * Math.pow(1.25, rank));
}

/** Seconds for the next rank (before Rezeptentwicklung). */
export function masterDuration(rank: number): number {
  return 1800 + 600 * rank;
}

export function isMaster(id: string): id is MasterId {
  return id in MASTER_BY_ID;
}

/** Display name of a lab node or Meisterrezept. */
export function labName(id: string, researchNames: Record<string, { name: string }>): string {
  return MASTER_BY_ID[id as MasterId]?.name ?? researchNames[id]?.name ?? id;
}
