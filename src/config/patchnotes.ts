/**
 * Patch notes (since 0.18.0): shown once after an update, newest first.
 * Every release adds an entry here; tests/patchnotes.test.ts fails if the
 * newest entry is not the version in APP_VERSION.
 */
export interface PatchNote {
  version: string;
  /** Release day, YYYY-MM-DD. */
  date: string;
  title: string;
  items: { title: string; text: string; /** Painted art key. */ icon?: string }[];
}

export const PATCH_NOTES: PatchNote[] = [
  {
    version: '0.21.1',
    date: '2026-12-10',
    title: 'Die Kontor-Kasse',
    items: [
      {
        title: 'Das Kontor zahlt mit Talern',
        text: 'Upgrades, Etagen und Manager im Hafen-Kontor kosten jetzt Taler aus der Kontor-Kasse, die nur die Güterzüge füllen. Das Geld der Manufaktur bleibt dafür unangetastet. Jede Ladung bringt außerdem weiter Geld für die Manufaktur, mit deinem Kronenbonus.',
        icon: 'kontor/oberflaeche/kontor',
      },
      {
        title: 'Rohstoffbonus im neuen Tempo',
        text: 'Bisher war das Kontor in späteren Durchläufen fast geschenkt. Jetzt geht es für alle gleich schnell: etwa +60 % nach einer halben Stunde, +105 % nach rund zwei Stunden. Was du schon gebaut hast, bleibt bis zum nächsten Markenverkauf.',
        icon: 'kontor/oberflaeche/rohstoffbonus',
      },
    ],
  },
  {
    version: '0.21.0',
    date: '2026-12-10',
    title: 'Das Hafen-Kontor',
    items: [
      {
        title: 'Dein zweites Werk',
        text: 'Nach dem ersten Markenverkauf öffnet das Hafen-Kontor. Fünf Etagen nehmen den Rohkakao von den Schiffen, reinigen, sortieren, lagern und mischen ihn. Oben links wechselst du zwischen Manufaktur und Kontor.',
        icon: 'kontor/oberflaeche/kontor',
      },
      {
        title: 'Rohstoffbonus',
        text: 'Güterzüge bringen den Rohkakao zur Manufaktur. Jede Ladung bringt Geld, und bei jedem Zehnfachen der Liefermenge steigt der Rohstoffbonus: +15 % Produktion auf allen Etagen der Manufaktur je Stufe.',
        icon: 'kontor/oberflaeche/rohstoffbonus',
      },
      {
        title: 'Eigene Kontor-Manager',
        text: 'Das Kontor hat eigene Manager mit eigenen Preisen. Beim Markenverkauf beginnt es neu wie die Manufaktur, die Manager bleiben.',
        icon: 'kontor/figuren/kontorvorsteherin_portrait',
      },
      {
        title: 'Fünf neue Erfolge',
        text: 'Für den Rohstoffbonus gibt es eine neue Erfolgsreihe von Bronze bis Diamant.',
        icon: 'kontor/oberflaeche/rohkakao',
      },
    ],
  },
  {
    version: '0.20.0',
    date: '2026-12-08',
    title: 'Feuerwerk-Werkstatt',
    items: [
      {
        title: 'Silvester-Event vom 27. Dezember bis 6. Januar',
        text: 'Nach dem Advent öffnet die Feuerwerk-Werkstatt: In Pulvermühle, Raketenwerkstatt und Batterie-Atelier stellst du Funken her. Der Knopf erscheint dann an der Stelle des Adventskalenders.',
        icon: 'silvester/oberflaeche/werkstatt',
      },
      {
        title: '11 Glücksbringer',
        text: 'Jeden Tag wartet ein Glücksbringer, vom Glückspfennig bis zum Dreikönigsstern. Sie schalten Helfer und Stationen frei und bringen Funken, Rezeptpunkte und Goldene Bohnen. Verpasste holst du bis zum 6. Januar nach.',
        icon: 'silvester/gluecksbringer/kleeblatt',
      },
      {
        title: 'Feuerwerksmeisterin und Neujahr',
        text: 'Am 31. Dezember kommt Stella Funkenflug als legendäre Aufzugs-Managerin. Um Mitternacht gibt es ein Feuerwerk und den Neujahrs-Glücksbringer.',
        icon: 'silvester/figuren/feuerwerksmeisterin_portrait',
      },
      {
        title: 'Funkenmarkt und Zündautomat',
        text: 'Für Funken gibt es Goldene Bohnen, Rezeptpunkte und Manager. Der Zündautomat tippt in fünf Stufen von allein auf jede Station.',
        icon: 'silvester/oberflaeche/zuendautomat',
      },
    ],
  },
  {
    version: '0.19.0',
    date: '2026-12-08',
    title: 'Holding-Woche',
    items: [
      {
        title: 'Wochenziel mit Medaillen',
        text: 'Jede Woche sammelt eure Holding gemeinsam eine Ressource: diese Woche Rezeptpunkte, danach Anteile, Kronen und Manager-Punkte. Für Bronze, Silber und Gold bekommt jedes Mitglied eine Belohnung.',
        icon: 'abzeichen/medaille_gold',
      },
      {
        title: 'Belohnungen',
        text: 'Bronze bringt einen Geschenk-Boost, Silber dazu eine Goldene Bohne, Gold zusätzlich einen kostenlosen Manager. Abholen kannst du sie bis Ende der folgenden Woche.',
        icon: 'oberflaeche/belohnung',
      },
      {
        title: 'Pinnwand',
        text: 'Grüßt euch in der Holding mit kurzen Nachrichten wie „Gut gemacht!“ oder „Ich spende heute Anteile.“',
        icon: 'holding/wappen',
      },
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-05',
    title: 'Freunde besuchen und beschenken',
    items: [
      {
        title: 'Fabrik besuchen',
        text: 'Unter Holding → Freunde gibt es bei jedem Freund „Besuchen“. Du siehst seine Stadt und jede Etage mit Level und Manager.',
        icon: 'oberflaeche/werk',
      },
      {
        title: 'Daumen hoch',
        text: 'Lass beim Besuch einmal am Tag einen Daumen da. Oben in deiner Freundesliste steht, wer heute bei dir war.',
        icon: 'oberflaeche/bestaetigen',
      },
      {
        title: 'Geschenke',
        text: 'Schenke jedem Freund einmal am Tag einen Boost. Abgeholte Geschenke kommen in deinen Vorrat; jeder bringt 15 Minuten doppeltes Tempo für Etagen, Aufzug und Lieferwagen.',
        icon: 'oberflaeche/belohnung',
      },
      {
        title: 'Was ist neu?',
        text: 'Nach jedem Update erklärt dir diese Mitteilung die Neuerungen. In den Einstellungen findest du sie jederzeit wieder.',
        icon: 'oberflaeche/auftraege',
      },
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-04',
    title: 'Datenschutz',
    items: [
      {
        title: 'Datenschutzerklärung und Impressum',
        text: 'Beides findest du in den Einstellungen unter „Rechtliches“ und neben jedem Anmelde-Knopf.',
        icon: 'oberflaeche/einstellungen',
      },
      {
        title: 'Deine Daten, deine Entscheidung',
        text: 'Angemeldet kannst du unter „Konto & Cloud-Spielstand“ alle gespeicherten Daten herunterladen oder dein Konto mit allen Daten selbst löschen.',
        icon: 'oberflaeche/gesperrt',
      },
    ],
  },
  {
    version: '0.16.3',
    date: '2026-12-01',
    title: 'Autoklicker neu ausbalanciert',
    items: [
      {
        title: 'Autoklicker',
        text: 'Die Stufen auf dem Wintermarkt kosten jetzt 100.000 bis 1,5 Mrd. Zimtsterne, damit er über den ganzen Advent spannend bleibt.',
        icon: 'oberflaeche/boost',
      },
    ],
  },
  {
    version: '0.16.1',
    date: '2026-11-30',
    title: 'Autoklicker im Advent',
    items: [
      {
        title: 'Autoklicker',
        text: 'Auf dem Wintermarkt gibt es einen Autoklicker für die Lebkuchen-Manufaktur in fünf Stufen. Er tippt bis zu fünfmal pro Sekunde auf jede Etage.',
        icon: 'oberflaeche/boost',
      },
    ],
  },
  {
    version: '0.16.0',
    date: '2026-11-29',
    title: 'Holding-Stufen',
    items: [
      {
        title: 'Gemeinsam ausbauen',
        text: 'Baut eure Holding in vier Kategorien mit je zehn Stufen aus. Jede erreichte Stufe gibt allen Mitgliedern einen Bonus.',
        icon: 'holding/wappen',
      },
    ],
  },
];

/** -1, 0 or 1 for two versions like "0.18.0". */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** How many versions the pop-up shows at most after a long break. */
export const PATCH_NOTES_MAX = 3;

/**
 * Notes to show after starting `current`. `seen` is the last version whose
 * notes the device showed (null: none yet). Without a mark, a new player sees
 * nothing; someone who played before patch notes existed sees this version.
 */
export function notesToShow(seen: string | null, current: string, newPlayer: boolean): PatchNote[] {
  if (seen === null) return newPlayer ? [] : PATCH_NOTES.filter((n) => n.version === current);
  return PATCH_NOTES.filter((n) => compareVersions(n.version, seen) > 0 && compareVersions(n.version, current) <= 0).slice(0, PATCH_NOTES_MAX);
}
