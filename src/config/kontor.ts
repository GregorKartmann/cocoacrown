/**
 * Hafen-Kontor (0.21.0): the second works. A warehouse at the harbour takes in
 * raw cocoa from the ships, cleans, sorts, stores and blends it on five floors;
 * a winch hauls the goods down and freight trains take them to the
 * Manufaktur. Every delivery pays money and counts towards the Rohstoffbonus,
 * which raises the Manufaktur's production.
 *
 * Opens after the first brand sale and starts over with every sale and in
 * every new city, like the Manufaktur; its managers are its own and stay.
 * The engine is the Manufaktur's (sim.ts on a view of the state, see
 * sim/kontor.ts); only the numbers below differ.
 */
import { BALANCE, type FloorDef, type LiftConfig, type ShippingConfig } from './balance';

/**
 * Balancing (0.21.0, bot campaigns of run 2 with 7 crowns, two hours): a
 * player who gives the Kontor 10–25 % of the income reaches floor 2 after
 * 7–10 min, floor 3 after 16–21, floor 4 after 25–58, floor 5 after 65–80;
 * the Kontor brings 8–10 % of the income, the Rohstoffbonus reaches level 7
 * (+105 %), and the run earns about 35–40 % more than without the Kontor.
 * The 5th Manufaktur floor comes as early as without it.
 */
export const KONTOR_FLOORS: FloorDef[] = [
  { id: 'anlandung', product: 'Rohkakao-Sack', productPlural: 'Rohkakao-Säcke', machine: 'Dampfkran', unitValue: 8, baseUnits: 3, baseCycle: 4, unlockCost: 0, baseCost: 60, costGrowth: 1.15 },
  { id: 'reinigung', product: 'Gereinigte Bohnen', productPlural: 'Gereinigte Bohnen', machine: 'Rüttelsieb', unitValue: 200, baseUnits: 3, baseCycle: 5, unlockCost: 60_000, baseCost: 6_000, costGrowth: 1.15 },
  { id: 'sortierung', product: 'Edelbohnen', productPlural: 'Edelbohnen', machine: 'Sortierband', unitValue: 4_000, baseUnits: 3, baseCycle: 6, unlockCost: 1.5e6, baseCost: 2.5e5, costGrowth: 1.15 },
  { id: 'klima', product: 'Gereifte Bohnen', productPlural: 'Gereifte Bohnen', machine: 'Klimasilos', unitValue: 80_000, baseUnits: 3, baseCycle: 8, unlockCost: 4e7, baseCost: 5e6, costGrowth: 1.15 },
  { id: 'mischung', product: 'Hausmischung', productPlural: 'Hausmischungen', machine: 'Mischtrommel', unitValue: 1.6e6, baseUnits: 3, baseCycle: 10, unlockCost: 1e9, baseCost: 1e8, costGrowth: 1.15 },
];

/** Speicherwinde: the Manufaktur's lift numbers with a bigger platform, a little more expensive to start. */
export const KONTOR_LIFT: LiftConfig = { ...BALANCE.lift, baseCapacity: 80, baseCost: 80 };

/** Güterzug: the Manufaktur's vans as trains (up to five), bigger loads, a slower round trip. */
export const KONTOR_SHIPPING: ShippingConfig = { ...BALANCE.shipping, baseCapacity: 112, roundTrip: 8, baseCost: 100 };

/** Hiring Kontor managers: own count and prices (the Kontor opens with a run's money). */
export const KONTOR_HIRE = {
  baseCost: { floor: 2_000, lift: 5_000, ship: 6_000 },
  growth: BALANCE.managers.hireCostGrowth,
};

/** Brand sales needed before the Kontor opens. */
export const KONTOR_UNLOCK_RUNS = 1;

/**
 * Rohstoffbonus: goods value delivered to the Manufaktur in the current run.
 * Level n is reached at firstAt · step^(n−1); each level adds `perLevel` to the
 * yield of every Manufaktur floor (additive: level 4 = +60 %).
 */
export const ROHSTOFF = {
  firstAt: 4_000,
  /** Each level needs this many times the delivery of the one before. */
  step: 10,
  perLevel: 0.15,
  maxLevel: 40,
};


/** Pictures the interface uses (the scene's art is in render/werkArt.ts). */
export const KONTOR_ART = {
  host: 'kontor/figuren/kontorvorsteherin',
  hostPortrait: 'kontor/figuren/kontorvorsteherin_portrait',
  icon: 'kontor/oberflaeche/kontor',
  rohkakao: 'kontor/oberflaeche/rohkakao',
  opening: 'kontor/oberflaeche/eroeffnung',
  seal: 'kontor/oberflaeche/rohstoffbonus',
} as const;

export const KONTOR_HOST_NAME = 'Johanna Speicher';

/** One line per Kontor floor for its sheet. */
export const KONTOR_FLAVOR = [
  'Der Dampfkran hebt die Jutesäcke aus den Schiffen. Hier beginnt jede Tafel der Manufaktur.',
  'Das Rüttelsieb schüttelt Steinchen, Spreu und Staub aus den Bohnen.',
  'Am Sortierband lesen geübte Hände die besten Bohnen aus: Edelkakao.',
  'In den Klimasilos reifen die Bohnen bei genau der richtigen Luftfeuchte.',
  'Die Mischtrommel verbindet Bohnen aus aller Welt zur Hausmischung der Manufaktur.',
];
