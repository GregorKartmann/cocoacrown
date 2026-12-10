/**
 * The painted look of a works (0.21.0): the Manufaktur's art or the
 * Hafen-Kontor's. The views take one of these, so both works share the same
 * scene code (floors, ground floor, lift, roof, vehicles, landscape).
 */
import { FLOOR_ART, type FloorArt } from '../config/content';

export type V2 = [number, number];
export interface MachineFx {
  /** Separate moving part painted on top (0.9.0 machines): position, width share, motion. */
  part?: { key: string; at: V2; width: number; motion: 'turn' | 'press' };
  /** Cold mist frames that puff out of an outlet while the machine runs. */
  fog?: { at: V2; frames: string[] };
  /** Where the tier plaques sit (defaults fit the base machines). */
  tierAt?: { gauge?: V2; plaque?: V2; pilot?: V2 };
  steam?: V2;
  lamp: V2;
  batch: string;
  batchAt: V2;
  drips?: V2[];
  dust?: V2[];
  swirl?: V2;
  glow?: V2;
}

const MANUFAKTUR_FX: MachineFx[] = [
  { steam: [0.78, 0.05], lamp: [0.73, 0.66], batch: 'effekte/bohnenwurf', batchAt: [0.4, 0.7], glow: [0.4, 0.49] },
  { steam: [0.21, 0.04], lamp: [0.67, 0.19], batch: 'effekte/schokospritzer', batchAt: [0.45, 0.36], swirl: [0.45, 0.38] },
  { steam: [0.86, 0.09], lamp: [0.88, 0.58], batch: 'effekte/schokospritzer', batchAt: [0.48, 0.74], drips: [[0.37, 0.56], [0.485, 0.56], [0.6, 0.56]] },
  { steam: [0.5, 0.03], lamp: [0.64, 0.86], batch: 'effekte/schokospritzer', batchAt: [0.5, 0.6] },
  { steam: [0.83, 0.08], lamp: [0.86, 0.53], batch: 'effekte/goldglanz', batchAt: [0.4, 0.58], dust: [[0.27, 0.5], [0.4, 0.5], [0.53, 0.5]] },
  // 6 Nougat-Mélangeur: glowing heater vents, turning stones, nuts flying from the hopper
  { lamp: [0.86, 0.83], batch: 'effekte/haselnuss_wurf', batchAt: [0.6, 0.12], glow: [0.86, 0.8], swirl: [0.38, 0.42] },
  // 7 Ruby-Temperieranlage: steam from the lid, swirl in the glass tank, ruby splash at the tap
  { steam: [0.38, 0.04], lamp: [0.8, 0.46], batch: 'effekte/ruby_spritzer', batchAt: [0.36, 0.7], swirl: [0.38, 0.42], drips: [[0.36, 0.72]] },
  // 8 Geschenkbox-Presse: press light on the base, golden seal shine on the box
  { lamp: [0.55, 0.9], batch: 'effekte/siegel_glanz', batchAt: [0.55, 0.55], dust: [[0.45, 0.62], [0.55, 0.62], [0.65, 0.62]] },
  // 9 Gießformen-Karussell: the mould plate turns, cold mist leaves the cooling tunnel, the porthole glows
  {
    part: { key: 'maschinen/teile/formteller', at: [0.425, 0.5], width: 0.49, motion: 'turn' },
    fog: { at: [0.8, 0.57], frames: ['effekte/kaeltenebel_01', 'effekte/kaeltenebel_02', 'effekte/kaeltenebel_03'] },
    lamp: [0.86, 0.3],
    batch: 'effekte/goldglanz',
    batchAt: [0.43, 0.42],
    tierAt: { gauge: [0.06, 0.62], plaque: [0.42, 0.88], pilot: [0.93, 0.62] },
  },
  // 10 Prägeanlage: the roller presses, the base lamp glows, a golden glint on the new relief
  {
    part: { key: 'maschinen/teile/praegewalze', at: [0.5, 0.41], width: 0.52, motion: 'press' },
    lamp: [0.5, 0.86],
    batch: 'effekte/galerie_glanz',
    batchAt: [0.5, 0.62],
    tierAt: { gauge: [0.12, 0.52], plaque: [0.5, 0.12], pilot: [0.88, 0.52] },
  },
];


export interface WerkArt {
  id: 'manufaktur' | 'kontor';
  floors: FloorArt[];
  machineFx: MachineFx[];
  /** Short floor names for the name plates. */
  short: string[];
  /** Walk-cycle prefixes of the two carriers (frames _01 … _03). */
  walkers: [string, string];
  roof: {
    key: string;
    /** Snow-covered version for the winter decoration. */
    snow?: string;
    /** Height the painted roof is drawn at (its width follows). */
    height: number;
    title: string;
    sub: string;
    /** The crown above the lettering and the city crests beside it. */
    crown: boolean;
    /** Chimneys as share of the roof's width from its left edge (smoke while machines run). */
    chimneys: number[];
  };
  ground: {
    bg: string;
    floorLine: number;
    name: string;
    shipCap: string;
    liftCap: string;
    /** Goods stacked in the depot, and the parcel that leaves the lift. */
    crates: string;
    parcel: string;
    driver: string;
    /** Clock, chain hoist and wall lamp of the Manufaktur's Versandlager. */
    props: boolean;
  };
  lift: { cabin: string; cabinW: number; cabinH: number; winch: string; shaft: string; cargo: string };
  vehicle: { key: string; w: number; h: number; shadow: number };
  landscape: { key: string; bandTop: number; bandBottom: number; furniture: string; furnitureH: number };
}

export const FLOOR_SHORT = ['Röstnibs', 'Trinkkakao', 'Tafeln', 'Pralinen', 'Trüffel', 'Nougat', 'Ruby', 'Signature', 'Skulpturen', 'Galerie'];

export const MANUFAKTUR_ART: WerkArt = {
  id: 'manufaktur',
  floors: FLOOR_ART,
  machineFx: MANUFAKTUR_FX,
  short: FLOOR_SHORT,
  walkers: ['figuren/laufposen/arbeiter', 'figuren/laufposen/arbeiterin'],
  roof: { key: 'gebaeude/fabrikdach', snow: 'winter/deko/fabrikdach_schnee', height: 0, title: 'COCOA CROWN', sub: 'Schokoladen-Manufaktur', crown: true, chimneys: [0.27, 0.69] },
  ground: {
    bg: 'hintergruende/etage_versand',
    floorLine: 446,
    name: 'Versandlager',
    shipCap: 'VERSAND',
    liftCap: 'AUFZUG',
    crates: 'logistik/versandkisten',
    parcel: 'produkte/lieferpaket',
    driver: 'figuren/fahrer',
    props: true,
  },
  lift: { cabin: 'logistik/lastenaufzug', cabinW: 58, cabinH: 86, winch: 'logistik/winde', shaft: 'gebaeude/aufzugsschacht', cargo: 'produkte/lieferpaket' },
  vehicle: { key: 'logistik/lieferwagen', w: 86, h: 52, shadow: 80 },
  landscape: { key: 'hintergruende/stadt_und_strasse', bandTop: 0.48, bandBottom: 0.86, furniture: 'gebaeude/strassenmobiliar', furnitureH: 78 },
};

/** Hafen-Kontor: machines from the Kontor pack, their lamps, steam and batch effects. */
const KONTOR_FX: MachineFx[] = [
  // 1 Dampfkran: smoke from the boiler stack, the firebox glows, dust from the sack net
  { steam: [0.1, 0.04], lamp: [0.36, 0.3], glow: [0.14, 0.78], batch: 'kontor/effekte/staubwolke', batchAt: [0.84, 0.68] },
  // 2 Rüttelsieb: chaff flies off the sieve, beans trickle through
  { lamp: [0.84, 0.5], batch: 'kontor/effekte/spreuflug', batchAt: [0.42, 0.22], dust: [[0.32, 0.52], [0.45, 0.56], [0.58, 0.6]] },
  // 3 Sortierband: beans pour from the hopper
  { lamp: [0.5, 0.62], batch: 'kontor/effekte/bohnenstrom', batchAt: [0.2, 0.32], dust: [[0.55, 0.62], [0.7, 0.62]] },
  // 4 Klimasilos: vents breathe, beans run from the outlets
  { steam: [0.5, 0.02], lamp: [0.5, 0.7], batch: 'kontor/effekte/staubwolke', batchAt: [0.5, 0.9], dust: [[0.26, 0.9], [0.74, 0.9]] },
  // 5 Mischtrommel: beans tumble behind the window, steam from the valve, a stream at the outlet
  { steam: [0.48, 0.02], lamp: [0.88, 0.14], batch: 'kontor/effekte/bohnenstrom', batchAt: [0.5, 0.78], swirl: [0.48, 0.42] },
];

export const KONTOR_SHORT = ['Anlandung', 'Reinigung', 'Sortierung', 'Klimaspeicher', 'Mischkammer'];

export const KONTOR_WERK_ART: WerkArt = {
  id: 'kontor',
  floors: [
    { bg: 'kontor/hintergruende/anlandung', floorLine: 455, machine: 'kontor/maschinen/dampfkran', prop: 'kontor/requisiten/sackstapel', product: 'kontor/produkte/rohkakao_jutesack', operator: 'kontor/figuren/hafenarbeiter' },
    { bg: 'kontor/hintergruende/reinigung', floorLine: 450, machine: 'kontor/maschinen/ruettelsieb', prop: 'kontor/requisiten/spreukoerbe', product: 'kontor/produkte/gereinigte_bohnen', operator: 'kontor/figuren/sortiererin' },
    { bg: 'kontor/hintergruende/sortierung', floorLine: 450, machine: 'kontor/maschinen/sortierband', prop: 'kontor/requisiten/probenschale', product: 'kontor/produkte/edelbohnen', operator: 'kontor/figuren/sortiererin' },
    { bg: 'kontor/hintergruende/klimaspeicher', floorLine: 462, machine: 'kontor/maschinen/holzsilos', prop: 'kontor/requisiten/messinstrumente', product: 'kontor/produkte/gereifte_bohnen', operator: 'kontor/figuren/hafenarbeiter' },
    { bg: 'kontor/hintergruende/mischkammer', floorLine: 455, machine: 'kontor/maschinen/mischtrommel', prop: 'kontor/requisiten/rezeptpult', product: 'kontor/produkte/fass_hausmischung', operator: 'kontor/figuren/sortiererin' },
  ],
  machineFx: KONTOR_FX,
  short: KONTOR_SHORT,
  walkers: ['kontor/figuren/laufposen/hafenarbeiter', 'kontor/figuren/laufposen/sortiererin'],
  roof: { key: 'kontor/gebaeude/speicher_giebel', height: 196, title: 'HAFEN-KONTOR', sub: 'Rohkakao für die Manufaktur', crown: false, chimneys: [] },
  ground: {
    bg: 'kontor/hintergruende/verladehalle',
    floorLine: 460,
    name: 'Verladehalle',
    shipCap: 'ZUG',
    liftCap: 'WINDE',
    crates: 'kontor/requisiten/sackstapel',
    parcel: 'kontor/produkte/rohkakao_jutesack',
    driver: 'kontor/figuren/hafenarbeiter',
    props: false,
  },
  lift: { cabin: 'kontor/gebaeude/lastplattform', cabinW: 70, cabinH: 60, winch: 'kontor/gebaeude/winde', shaft: 'kontor/gebaeude/windenerker', cargo: 'kontor/produkte/rohkakao_jutesack' },
  vehicle: { key: 'kontor/gebaeude/dampflok_gueterwagen', w: 92, h: 40, shadow: 86 },
  landscape: { key: 'kontor/gebaeude/hafenkulisse', bandTop: 0.38, bandBottom: 0.905, furniture: 'kontor/gebaeude/vordergrund_deko', furnitureH: 62 },
};
