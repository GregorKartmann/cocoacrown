/**
 * Silvester-Event „Feuerwerk-Werkstatt“ (0.20.0).
 *
 * Calendar: the device's local clock decides. From 27 December 00:00 to the
 * end of 6 January one Glücksbringer per day can be collected (11 in all);
 * missed ones can be picked up later while the event runs. From 7 to 10
 * January the results stay visible, then the event button goes away.
 *
 * Same building blocks as the Advent: a mini factory with three stations
 * that make Funken, daily rewards that unlock stations, helpers and bonuses,
 * a market and an automatic igniter. Art under `silvester/` comes from the
 * Silvester pack (scripts/prepare-silvester.py).
 */
import type { DoorReward } from './winter';

/** Days 1 … 11 = 27 December … 6 January. */
export const SILVESTER_DAYS = 11;
/** First event day in December. */
export const SILVESTER_START_DAY = 27;
/** Last day the results stay visible in January (no production, no collecting). */
export const SILVESTER_VISIBLE_UNTIL = 10;

export const FUNKE = 'silvester/oberflaeche/funke';

export interface SilvesterStationDef {
  id: 'pulvermuehle' | 'raketen' | 'batterien';
  name: string;
  product: string;
  machine: string;
  bg: string;
  machineArt: string;
  prop: string;
  productArt: string;
  /** What the helper does, for "Helfer mahlt". */
  helperVerb: string;
  /** Seconds per batch. */
  cycle: number;
  /** Funken per batch and level. */
  base: number;
  cost: number;
  growth: number;
  /** Funken to build (after its Glücksbringer). */
  build: number;
}

/** Same numbers as the Lebkuchen-Manufaktur (balanced over the Advent), on a shorter calendar. */
export const SILVESTER_STATIONS: SilvesterStationDef[] = [
  {
    id: 'pulvermuehle',
    name: 'Pulvermühle',
    product: 'Schwarzpulver',
    machine: 'Kugelmühle',
    bg: 'silvester/hintergruende/pulvermuehle',
    machineArt: 'silvester/maschinen/pulvermuehle',
    prop: 'silvester/requisiten/pulverfaesser',
    productArt: 'silvester/produkte/schwarzpulver',
    helperVerb: 'mahlt',
    cycle: 3,
    base: 1,
    cost: 6,
    growth: 1.2,
    build: 0,
  },
  {
    id: 'raketen',
    name: 'Raketenwerkstatt',
    product: 'Raketen',
    machine: 'Hülsenwickler',
    bg: 'silvester/hintergruende/raketenwerkstatt',
    machineArt: 'silvester/maschinen/huelsenwickler',
    prop: 'silvester/requisiten/huelsenregal',
    productArt: 'silvester/produkte/rakete',
    helperVerb: 'wickelt',
    cycle: 5,
    base: 8,
    cost: 80,
    growth: 1.2,
    build: 400,
  },
  {
    id: 'batterien',
    name: 'Batterie-Atelier',
    product: 'Feuerwerksbatterien',
    machine: 'Zündtisch',
    bg: 'silvester/hintergruende/batterie_atelier',
    machineArt: 'silvester/maschinen/zuendtisch',
    prop: 'silvester/requisiten/luntenrollen',
    productArt: 'silvester/produkte/batterie',
    helperVerb: 'verdrahtet',
    cycle: 8,
    base: 50,
    cost: 900,
    growth: 1.2,
    build: 6000,
  },
];

export type SilvesterPerk =
  | 'markt' // Funkenmarkt opens
  | 'auto0' // Schornsteinfeger: the Pulvermühle runs by itself
  | 'auto1'
  | 'auto2'
  | 'station1' // Raketenwerkstatt can be built
  | 'station2' // Batterie-Atelier can be built
  | 'mehr25'
  | 'mehr50'
  | 'offline' // event offline time 8 h
  | 'tagesziele'; // daily goals give Funken too

/** Rewards of a Glücksbringer: the Advent's kinds (stars = Funken here), perks and the Feuerwerksmeisterin. */
export type CharmReward = Exclude<DoorReward, { kind: 'perk' } | { kind: 'decor' } | { kind: 'weihnachtsmanager' }> | { kind: 'perk'; perk: SilvesterPerk } | { kind: 'meisterin' };

export interface Charm {
  day: number;
  /** The lucky charm itself. */
  name: string;
  icon: string;
  title: string;
  text: string;
  rewards: CharmReward[];
}

export const CHARMS: Charm[] = [
  {
    day: 1,
    name: 'Glückspfennig',
    icon: 'silvester/gluecksbringer/glueckspfennig',
    title: 'Der Funkenmarkt öffnet',
    text: 'Tausche Funken gegen Goldene Bohnen, Rezeptpunkte und Manager.',
    rewards: [{ kind: 'perk', perk: 'markt' }, { kind: 'stars', amount: 50 }],
  },
  { day: 2, name: 'Schornsteinfeger', icon: 'silvester/gluecksbringer/schornsteinfeger', title: 'Der Schornsteinfeger hilft', text: 'Die Pulvermühle mahlt von allein weiter.', rewards: [{ kind: 'perk', perk: 'auto0' }] },
  {
    day: 3,
    name: 'Hufeisen',
    icon: 'silvester/gluecksbringer/hufeisen',
    title: 'Raketenwerkstatt',
    text: 'Die zweite Station der Feuerwerk-Werkstatt kann gebaut werden.',
    rewards: [{ kind: 'perk', perk: 'station1' }, { kind: 'stars', amount: 150 }],
  },
  {
    day: 4,
    name: 'Marienkäfer',
    icon: 'silvester/gluecksbringer/marienkaefer',
    title: 'Glück im Pulverfass',
    text: '+25 % Funken in allen Stationen und drei Rezeptpunkte.',
    rewards: [{ kind: 'perk', perk: 'mehr25' }, { kind: 'recipePoints', amount: 3 }],
  },
  {
    day: 5,
    name: 'Silvester',
    icon: 'silvester/figuren/feuerwerksmeisterin_portrait',
    title: 'Die Feuerwerksmeisterin',
    text: 'Stella Funkenflug tritt als legendäre Aufzugs-Managerin in deine Kakao-Manufaktur ein. Bis zum 6. Januar bringt jedes Tagesziel zusätzlich Funken.',
    rewards: [{ kind: 'meisterin' }, { kind: 'perk', perk: 'tagesziele' }],
  },
  {
    day: 6,
    name: 'Neujahrsbrezel',
    icon: 'silvester/gluecksbringer/neujahrsbrezel',
    title: 'Frohes neues Jahr!',
    text: 'Das Batterie-Atelier kann gebaut werden. Dazu 500 Funken und eine Goldene Bohne.',
    rewards: [{ kind: 'perk', perk: 'station2' }, { kind: 'stars', amount: 500 }, { kind: 'goldenBean', amount: 1 }],
  },
  { day: 7, name: 'Glücksschwein', icon: 'silvester/gluecksbringer/gluecksschwein', title: 'Schwein gehabt', text: 'Die Raketenwerkstatt wickelt von allein weiter.', rewards: [{ kind: 'perk', perk: 'auto1' }] },
  {
    day: 8,
    name: 'Fliegenpilz',
    icon: 'silvester/gluecksbringer/fliegenpilz',
    title: 'Doppelte Ladung',
    text: '+50 % Funken in allen Stationen und ein Manager kostenlos.',
    rewards: [{ kind: 'perk', perk: 'mehr50' }, { kind: 'managerHireCredit', amount: 1 }],
  },
  { day: 9, name: 'Kleeblatt', icon: 'silvester/gluecksbringer/kleeblatt', title: 'Vierblättriges Glück', text: 'Das Batterie-Atelier verdrahtet von allein weiter.', rewards: [{ kind: 'perk', perk: 'auto2' }] },
  {
    day: 10,
    name: 'Sternschnuppe',
    icon: 'silvester/gluecksbringer/sternschnuppe',
    title: 'Lange Nacht',
    text: 'Die Feuerwerk-Werkstatt arbeitet bis zu 8 Stunden ohne dich. Dazu fünf Rezeptpunkte.',
    rewards: [{ kind: 'perk', perk: 'offline' }, { kind: 'recipePoints', amount: 5 }],
  },
  {
    day: 11,
    name: 'Dreikönigsstern',
    icon: 'silvester/gluecksbringer/dreikoenigsstern',
    title: 'Heilige Drei Könige',
    text: 'Das große Finale: drei Goldene Bohnen, zehn Rezeptpunkte und 2.000 Funken.',
    rewards: [
      { kind: 'goldenBean', amount: 3 },
      { kind: 'recipePoints', amount: 10 },
      { kind: 'stars', amount: 2000 },
    ],
  },
];

/** Day of the fireworks show (Neujahr). */
export const NEUJAHR_DAY = 6;

export interface SilvesterShopItem {
  id: 'bean' | 'rp' | 'hire';
  name: string;
  text: string;
  icon: string;
  price: number;
  growth: number;
  max: number;
  reward: CharmReward;
}

/** Every item once per calendar day; fewer in total than on the Wintermarkt, the event is shorter. */
export const SILVESTER_SHOP: SilvesterShopItem[] = [
  { id: 'bean', name: 'Goldene Bohne', text: 'Geld oder Tempo-Bonus in der Kakao-Manufaktur', icon: 'produkte/goldene_kakaobohne', price: 1000, growth: 3, max: 6, reward: { kind: 'goldenBean', amount: 1 } },
  { id: 'rp', name: '3 Rezeptpunkte', text: 'Für dein Rezeptlabor', icon: 'forschung/forschungsmarke', price: 800, growth: 3.5, max: 4, reward: { kind: 'recipePoints', amount: 3 } },
  { id: 'hire', name: 'Manager kostenlos', text: 'Eine Einstellung in der Kakao-Manufaktur', icon: 'oberflaeche/manager', price: 5000, growth: 4, max: 2, reward: { kind: 'managerHireCredit', amount: 1 } },
];

/**
 * Zündautomat: the Silvester Autoklicker. Taps every built station, like the
 * Advent one. Prices for the 11-day calendar: in a simulation with two daily
 * sessions of 1 h (3 h) the levels arrive on 27.12./29.12./30.12./1.1./5.1.
 * (27.12./28.12./30.12./1.1./5.1.).
 */
export const IGNITER = {
  prices: [60_000, 1_500_000, 12_000_000, 80_000_000, 500_000_000],
  perSecond: [1, 2, 3, 4, 5],
  icon: 'silvester/oberflaeche/zuendautomat',
};

/** Legendary lift manager of the event (portrait from the Silvester pack). */
export const SILVESTER_MANAGER_NAME = 'Stella Funkenflug';

export const SILVESTER_PERK_LABEL: Record<SilvesterPerk, string> = {
  markt: 'Funkenmarkt',
  auto0: 'Mühle automatisch',
  auto1: 'Werkstatt automatisch',
  auto2: 'Atelier automatisch',
  station1: 'Neue Station',
  station2: 'Neue Station',
  mehr25: '+25 % Funken',
  mehr50: '+50 % Funken',
  offline: 'Offline bis 8 h',
  tagesziele: 'Funken für Tagesziele',
};
