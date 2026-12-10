# Cocoa Crown – Idle-Schokoladen-Imperium

**Spielen:** https://gregorkartmann.github.io/cocoacrown/ (auf dem iPhone in Safari öffnen, „Teilen“ → „Zum Home-Bildschirm“).

Der Branch `gh-pages` enthält den fertigen Build (`npm run build` → `dist/`).

Idle-Tycoon-Spiel als Webapp und installierbare PWA. Version 0.21.1 mit gemaltem Asset-Pack, Prestige („Marke verkaufen“ gegen Kronen) samt Kronen-Schatzkammer, Lieferverträgen, Rezeptlabor (Forschung) mit Meisterbuch, Filialen in Brüssel, Zürich und Wien als zweiter Prestige-Ebene (jede Stadt behält ihre eigene Fabrik, Wechseln jederzeit), 114 Erfolgen in fünf Medaillenstufen bis Platin und Diamant, Tageszielen dem Advent-Event „Lebkuchen-Manufaktur“ und dem Silvester-Event „Feuerwerk-Werkstatt“: die Manufaktur mit zehn Produktionsetagen (Etage 9 und 10 öffnen sich erst mit genug Kronen), Lastenaufzug, Lieferwagen, Managern, Aufträgen, Goldener Kakaobohne, Offline-Progression, lokalen Spielständen und optionalem Cloud-Spielstand (Login mit Google oder Discord über Supabase) sowie Freunden (Fabrik besuchen, Daumen hoch, tägliche Geschenk-Boosts) und Holdings mit gemeinsamen Stufen. Datenschutzerklärung und Impressum liegen unter `datenschutz.html` und `impressum.html`; angemeldete Spieler können ihre Daten herunterladen und ihr Konto selbst löschen.

## Starten

```bash
npm install
npm run dev        # Entwicklungsserver
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal ansehen (http://localhost:4173)
```

Für PWA-Installation und Offline-Betrieb `dist/` über HTTPS ausliefern (z. B. Netlify, Vercel, GitHub Pages, eigener Server). Der Build nutzt relative Pfade und läuft auch in einem Unterordner.

## Tests

```bash
npm test                 # Vitest: Ökonomie, Simulation, Offline, Spielstände, Formatierung, Balancing-Bots
npx playwright test      # Browser-Tests gegen den Build (nutzt installiertes Chrome)
```

`tests/balance.report.test.ts` lässt zwei simulierte Spieler (aufmerksam / gelegentlich) zwei Stunden spielen und prüft das Tempo gegen die Design-Ziele. Die Zeitleisten stehen im Testlog.

Für das Spätspiel gibt es eine lange Kampagne über viele Markenverkäufe (mit Verträgen, Labor und Schatzkammer). Sie läuft nur auf Wunsch:

```bash
LONG_CAMPAIGN=1 CAMPAIGN_HOURS=30 SELL_RULE=short npx vitest run tests/campaign.long.test.ts
```

`TUNE='prestige.tailRoot=5,floors.8.crowns=600'` überschreibt Balancing-Werte für einen Probelauf. Stand 0.9.0 (aufmerksam): Etage 8 nach etwa 3 h, Etage 9 nach etwa 8 h, Etage 10 nach etwa 20 h.

## Architektur

| Ordner | Aufgabe |
| --- | --- |
| `src/config` | Balancing (`balance.ts`), Texte, Aufträge – alle Zahlen an einer Stelle |
| `src/core` | Big Numbers (break_infinity.js), deutsche Zahlenformatierung |
| `src/sim` | Wirtschaftssimulation: fester Zeitschritt, Formeln, Aktionen, Offline-Nachberechnung, deterministischer Zufall |
| `src/save` | Serialisierung, Prüfsumme, Validierung, Migrationen, IndexedDB + Sicherungs- und Notfallkopie |
| `src/game` | `GameStore`: Spielschleife, Speichern, Ereignisse, Aktionen |
| `src/render` | PixiJS-Spielwelt: Sprites aus dem Asset-Pack, Animationen, Partikel – liest nur, rechnet nichts |
| `src/assets/art` | Aufbereitete Grafiken (WebP), erzeugt mit `scripts/prepare-assets.py` aus dem Original-Pack |
| `src/ui` | React-Oberfläche: Statusleiste, Menüs, Dialoge |
| `src/audio` | Synthetisierte Soundeffekte und Musik (Web Audio, keine Dateien) |
| `src/pwa` | Service-Worker-Registrierung mit Update-Hinweis |

Die Simulation läuft mit 20 Schritten pro Sekunde unabhängig von der Bildrate. Offline-Zeit wird mit derselben Schrittfunktion nachgerechnet (adaptive Schrittweite, höchstens 20.000 Schritte, Abweichung zur Live-Simulation < 0,1 %).

## Debug

`?debug=1` an die URL hängen: `window.__cc` bietet `store`, `positions()`, `give(betrag)`, `focus(station)` und `advent('2026-12-06')` für Tests.

Advent-Event testen: `?debug=1&advent=2026-12-06` (optional mit Uhrzeit `2026-12-06T23:59`) stellt die Event-Uhr auf dieses lokale Datum. Ohne Debug gilt immer die Uhr des Geräts in seiner Ortszeit: November Vorschau, 1.–24. Dezember je ein neues Türchen um Mitternacht, 25./26. Bonus-Türchen, ab 27. Dezember beendet. Logik in `src/sim/winter.ts`, Zahlen und Türchen in `src/config/winter.ts`.

Silvester-Event testen: `?debug=1&advent=2026-12-31T23:58` oder `2027-01-01`. Vom 27. Dezember bis 6. Januar läuft die Feuerwerk-Werkstatt (Tag 1–11, die Saison trägt das Jahr des Dezembers), bis 10. Januar bleibt der Knopf als Rückblick sichtbar. Logik in `src/sim/silvester.ts`, Zahlen und Glücksbringer in `src/config/silvester.ts`.

## Notfall: zurück auf 0.20

Vor dem zweiten Werk (0.21.0) ist der Stand von 0.20.0 gesichert:

- `backup-0.20.0`: Quellcode von 0.20.0, `backup-deploy-0.20.0`: die veröffentlichten Dateien von 0.20.0 (gh-pages).
- `notfall-0.20.1`: 0.20.0 plus eine Änderung beim Laden. Ein Spielstand der Version 15 (0.21) wird wie Version 14 gelesen; der neueste davon bleibt in `localStorage` (`cocoa-crown:save-v15`) liegen, damit der Kontor-Fortschritt mit dem nächsten Update zurückkommen kann. Ein einfacher Rücksprung auf 0.20.0 würde dagegen alle Spielstände ablehnen, die schon mit 0.21 gespeichert wurden.

Rückkehr: `notfall-0.20.1` auschecken, `npm ci && npm run build`, den Inhalt von `dist/` wie bei jeder Veröffentlichung auf `gh-pages` legen (`.nojekyll` dazu, committen, pushen; kein Force-Push nötig). Eine Datenbank-Änderung gibt es mit 0.21 nicht.

Damit das funktioniert, ändert 0.21 den Spielstand nur additiv (neue Schlüssel `kontor`, `kontorInfo`, in pausierten Städten `kontor`); die Kontor-Manager stehen in `kontor.managers`, nicht bei denen der Manufaktur.

## Grafiken aktualisieren

```bash
python3 -I scripts/prepare-assets.py <Pfad/zum/Cocoa_Crown_Assets> .
```

Das Skript beschneidet Transparenz, skaliert pro Gruppe, schreibt WebP nach `src/assets/art/` und kopiert die App-Icons nach `public/`.

Danach die Erweiterungspakete (Etagen 6–8 mit Rezeptlabor, Etagen 9 und 10) ergänzen – es schreibt in dieselben Ordner und erweitert `manifest.json`:

```bash
python3 -I scripts/prepare-expansion.py <Pfad/zu/Cocoa_Crown_Erweiterung> .
python3 -I scripts/prepare-goals.py <Pfad/zu/Cocoa_Crown_Erfolge> .
python3 -I scripts/prepare-winter.py <Pfad/zu/Cocoa_Crown_Winter_Pack> .
python3 -I scripts/prepare-contracts.py <Pfad/zu/Cocoa_Crown_Vertraege_und_Schatzkammer> .
python3 -I scripts/prepare-floors910.py <Pfad/zu/Cocoa_Crown_Etagen_09_10> .
python3 -I scripts/prepare-medals.py <medaille_platin.png> <medaille_diamant.png> .
python3 -I scripts/prepare-011.py <Pfad/zu/Cocoa_Crown_0_11> .
python3 -I scripts/prepare-silvester.py <Pfad/zu/Cocoa_Crown_Silvester> .
python3 -I scripts/prepare-kontor.py <Pfad/zu/Cocoa_Crown_Hafenkontor> .
```

## Cloud-Spielstand (ab 0.13.0)

Login und Cloud-Spielstand laufen über Supabase (`src/config/cloud.ts`: Projekt-URL und Publishable Key, beide für den Browser bestimmt). Die Tabelle `public.saves` hat je Konto eine Zeile; Row Level Security erlaubt nur den Zugriff auf die eigene Zeile. Secret Key und die Client-Secrets von Google und Discord stehen nur im Supabase-Dashboard.

- Der Spielstand im Gerät bleibt die Hauptkopie; die Cloud wird alle 2 Minuten und beim Schließen aktualisiert.
- Konflikte erkennt das Spiel über `updated_at`: Ein Upload geht nur durch, wenn seit dem letzten Abgleich niemand anderes geschrieben hat. Sonst wählt der Spieler zwischen Gerät und Cloud.
- Die Supabase-Bibliothek wird nur geladen, wenn eine Sitzung besteht oder jemand sich anmeldet.
- Für Tests: `?debug&cloudfake` ersetzt den Server durch einen Testserver im Browser-Speicher.

## Freunde (ab 0.14.0) und Supabase-SQL

Die SQL-Dateien in `supabase/` werden der Reihe nach einmal im SQL-Editor von Supabase ausgeführt (`001_saves.sql` bis `007_holding_woche.sql`). `tests/sql.test.ts` führt sie gegen eine lokale Postgres-Datenbank (PGlite) mit nachgebautem `auth`-Schema und den Standardrechten von Supabase aus und prüft Funktionen und Row Level Security.

- `profiles`: Spielername je Konto. Discord-Spieler bekommen ihren Discord-Namen (`full_name` aus den Anmeldedaten), Google-Spieler wählen 3–20 Zeichen.
- `friendships`: Anfragen und Freundschaften. Gelesen und geschrieben wird nur über die Funktionen `cc_social`, `cc_claim_name`, `cc_friend_request`, `cc_friend_answer`, `cc_friend_remove`, `cc_profile_delete`.
- Freunde und Holding-Mitglieder sehen Spielername und Fortschritt (Stadt, Zahl der Städte, Etagen, Kronen, Sterne, Spielzeit; seit 0.17.0 ohne App-Version und Speicherzeit, `sharedSummary` in `src/cloud/backend.ts`), nie die E-Mail-Adresse.

## Holding (ab 0.15.0)

`supabase/003_holding.sql`: Tabellen `holdings`, `holding_members` (ein Spieler in höchstens einer Holding) und `holding_invites`. Gründer, bis zu 3 Vize, Mitglieder; höchstens 15 Mitglieder. Einladen dürfen Gründer und Vize, und zwar nur eigene Freunde. Verlässt der Gründer die Holding, übernimmt der dienstälteste Vize (sonst das dienstälteste Mitglied); der Letzte löst sie auf. Alles läuft über die Funktionen `cc_holding*`.

## Holding-Stufen (ab 0.16.0)

Vier Kategorien mit je 10 Stufen (`src/config/holding.ts`, auf dem Server `public.holding_stages`; `tests/sql.test.ts` prüft, dass beide übereinstimmen):

| Kategorie | Bonus je Stufe | Beiträge |
|---|---|---|
| Produktion | +2 % Produktionstempo | Anteile, Manager-Punkte |
| Logistik | +2 % Ladung Aufzug und Lieferwagen | Anteile, Goldene Bohnen (ab Stufe 3) |
| Vertrieb | +2 % Verkaufspreis | Anteile, Kronen |
| Forschung | −3 % Forschungsdauer | Rezeptpunkte, Goldene Bohnen (ab Stufe 3) |

- 1 Anteil kostet eine Minute des besten Einkommens (mindestens 100 €/s), damit niemand über eine frische Stadt billig spendet.
- Manager zählen nach Seltenheit 1/2/4/8 Punkte und verlassen das eigene Spiel.
- `cc_holding_contribute` bucht Beiträge, nimmt höchstens, was die Stufe noch braucht (Manager ganz), und prüft Tageslimits je Spieler (600 Anteile, 40 Manager-Punkte, 800 Rezeptpunkte, 10 Bohnen, 400 Kronen in 24 Stunden). Das Spiel zieht erst nach der Bestätigung genau die angenommene Menge ab.
- Die Stufen stehen im Spielstand (Version 12), damit die Boni auch offline wirken.

## Holding-Woche und Pinnwand (ab 0.19.0)

- **Wochenziel** (`src/config/holdingWeek.ts`, `supabase/007_holding_woche.sql`): Montag bis Sonntag nach deutscher Zeit; jede Woche zählt eine Ressource, reihum Rezeptpunkte, Anteile, Kronen, Manager-Punkte (ab der Woche vom 7.12.2026). Bronze, Silber, Gold je Mitglied (mindestens 3 gerechnet): Rezeptpunkte 80/250/600, Anteile 60/200/500, Kronen 30/100/250, Manager-Punkte 4/12/30. Beiträge laufen über `cc_week_contribute`, werden in `holding_contributions` mit Kategorie `woche` gebucht und zählen gegen dieselben Tageslimits wie die Stufen.
- **Belohnungen** für jedes Mitglied, das vor dem Erreichen der Medaille beigetreten ist: Bronze 1 Geschenk-Boost, Silber 1 Goldene Bohne + 1 Boost, Gold 1 kostenloser Manager + 1 Bohne + 1 Boost. `cc_week_claim` merkt sich je Spieler, Woche und Medaille die Abholung (auch über Holding-Wechsel hinweg); abholbar bis Ende der Folgewoche. Das Spiel schreibt die Belohnungen gut (`addHoldingRewards`).
- **Pinnwand** (`cc_holding_say`): nur die 12 Sätze aus `QUICK_MESSAGES`, der Server speichert die Nummer; höchstens eine Nachricht alle 10 Sekunden und 20 pro Stunde, gelöscht nach 7 Tagen.
- Server und Spiel rechnen Ressource und Ziele gleich; `tests/sql_woche.test.ts` prüft das. Solange `007` nicht eingespielt ist, blendet das Spiel Wochenziel und Pinnwand aus.

## Patch Notes (ab 0.18.0)

Jede Version bekommt einen Eintrag ganz oben in `src/config/patchnotes.ts` (Titel, Datum, Punkte mit Bild). `tests/patchnotes.test.ts` schlägt fehl, wenn der neueste Eintrag nicht zur Version in `APP_VERSION` passt, also kann kein Update ohne Patch Notes veröffentlicht werden. Das Spiel merkt sich je Gerät, welche Version es zuletzt erklärt hat (`cocoa-crown:patchnotes`), und zeigt nach einem Update die Neuerungen seitdem (höchstens drei Versionen), sobald Willkommen-zurück-Bericht und Cloud-Auswahl erledigt sind. Neue Spieler sehen nichts; in den Einstellungen öffnet „Was ist neu?“ die letzten Updates.

## Freunde besuchen und beschenken (ab 0.18.0)

- **Schaufenster** (`src/cloud/showcase.ts`): Stadt, eröffnete Städte und jede Station der aktuellen Stadt mit Level und Manager. Das Spiel schickt es mit jedem Abgleich der Freundesliste (`cc_social(p_summary, p_showcase)`); Freunde lesen es über `cc_friend_visit`. Fremde Daten prüft `parseShowcase`, bevor sie angezeigt werden. Besuche selbst werden nicht gespeichert.
- **Daumen hoch** (`cc_friend_like`): einmal pro Freund und Tag; der Besuchte sieht oben in der Freundesliste, wer heute einen dagelassen hat.
- **Geschenke** (`cc_gift_send`, `cc_gift_claim`, `GIFT` in `src/config/friends.ts`): einmal pro Freund und Tag, höchstens 10 empfangene am Tag. Abgeholte Geschenke kommen in den Vorrat (`rewards.giftBoosts`, Spielstand Version 13); jedes bringt 15 Minuten doppeltes Tempo für Etagen, Aufzug und Lieferwagen, ein weiteres verlängert den laufenden Boost. Er läuft beim Markenverkauf und Stadtwechsel weiter.
- Ein Tag ist der deutsche Kalendertag; Geschenke und Daumen löscht der Server nach 7 Tagen. Beides hängt am Spielernamen und verschwindet mit ihm und mit dem Konto. Tests: `tests/sql_besuch.test.ts`, `tests/gift.test.ts`, Browser-Test „Freunde: Geschenk abholen …“.
- Solange `006_freunde_besuch.sql` nicht eingespielt ist, fällt das Spiel auf die alte Freundesliste zurück und blendet Besuchen und Schenken aus.

## Datenschutz (ab 0.17.0)

- `public/datenschutz.html` und `public/impressum.html`: statische Seiten ohne Skripte und ohne Inhalte von anderen Servern, im Service-Worker-Cache auch offline. Verlinkt in den Einstellungen unter „Rechtliches“ und neben jedem Anmelde-Knopf (`src/ui/components/Legal.tsx`). `tests/legal.test.ts` prüft Pflichtinhalte und dass keine Platzhalter `[[…]]` mehr stehen.
- `supabase/005_konto.sql`: `cc_account_export()` liefert alles, was der Server zum Konto speichert (Konto, Anmeldungen, Sitzungen, Profil, Cloud-Spielstand, Freundschaften, Holding, Einladungen, Beiträge), ohne Token-Spalten. `cc_account_delete()` verlässt die Holding (Übergabe an den dienstältesten Vize) und löscht den Eintrag in `auth.users`; alles andere hängt mit `on delete cascade` daran. Einträge im Auth-Audit-Log werden mitgelöscht, soweit Supabase das erlaubt. `tests/sql_konto.test.ts` prüft beides gegen PGlite.
- Im Spiel: Einstellungen → Konto & Cloud-Spielstand → „Meine Daten herunterladen“ (JSON-Datei) und „Konto löschen“ (wahlweise auch den Spielstand auf dem Gerät).
- Ohne Anmeldung stellt die App nur Anfragen an die eigene Adresse; der Browser-Test „Datenschutz“ prüft das.
- Im Supabase-Dashboard: Authentication → Audit Logs → „Disable writing auth audit logs to project database“ einschalten, damit IP-Adressen nicht dauerhaft in der Datenbank liegen.

## Hafen-Kontor (ab 0.21.0)

Das zweite Werk. Es öffnet nach dem ersten Markenverkauf; oben links wechselt man zwischen Manufaktur und Kontor (die App startet immer in der Manufaktur).

- **Technik:** Das Kontor läuft auf derselben Simulation wie die Manufaktur. `kontorView(s)` (`src/sim/kontor.ts`) ist eine Sicht auf den Spielstand, in der Etagen, Winde (Aufzug), Züge (Versand), Manager und das Geld die des Kontors sind (`s.kontor`, das Geld ist die Kontor-Kasse `s.kontor.taler`); Boosts, Belohnungen und Statistik bleiben gemeinsam. Formeln, Simulation und Aktionen prüfen `s.werk === 'kontor'`: eigene Zahlen (`src/config/kontor.ts`), keine Boni aus Labor, Städten und Schatzkammer, keine Lieferverträge und Rekorde.
- **Kontor-Kasse (ab 0.21.1):** Die Züge zahlen Taler in die Kontor-Kasse (Warenwert × Preis-Bonus des Zug-Managers); damit werden Upgrades, Etagen und Manager des Kontors bezahlt. Dazu bringt jede Ladung Geld für die Manufaktur (Taler × Kronenbonus). In 0.21.0 kostete das Kontor Geld der Manufaktur: in späteren Durchläufen war es dadurch fast geschenkt (Stufe 100–200 und +120 % in wenigen Minuten).
- **Darstellung:** Die Szene nimmt die Grafiken aus `src/render/werkArt.ts` (`MANUFAKTUR_ART`, `KONTOR_WERK_ART`) und wird beim Wechsel neu aufgebaut.
- **Rohstoffbonus:** zählt den Warenwert, den die Züge im laufenden Durchlauf geliefert haben. Stufe n ab 15.000 · 10^(n−1), je Stufe +15 % Menge auf allen Etagen der Manufaktur. Erfolgsreihe „Rohstoffbonus“ (Stufe 1/3/5/7/10).
- **Markenverkauf und Städte:** Das Kontor beginnt neu, seine Manager bleiben (die der Etagen 2–5 kehren zurück, wenn die Etage wieder steht). Jede Stadt hat ihr eigenes Kontor; eine neue Stadt beginnt mit einem frischen, dahin kommen so viele der besten Kontor-Manager mit wie bei der Manufaktur.
- **Balancing (0.21.1):** Ein Bot, der jeden Taler ausgibt (Entscheidung alle 2 oder alle 15 Sekunden), baut Etage 2 nach 8–15 min, Etage 3 nach 18–26, Etage 4 nach 38–43 und Etage 5 nach 72–74 min; der Rohstoffbonus erreicht +60 % nach 26–34 min und +105 % (Stufe 7) nach 123–130 min. Das Tempo hängt nicht mehr davon ab, wie reich die Manufaktur ist.
- **Spielstand:** Version 15, nur neue Schlüssel (`kontor`, `kontorInfo`, in pausierten Städten `kontor`), siehe „Notfall: zurück auf 0.20“.
- **Grafiken:** 46 Bilder unter `src/assets/art/kontor/`, vorbereitet mit `python3 -I scripts/prepare-kontor.py <Pfad/zu/Cocoa_Crown_Hafenkontor> .`

## Feuerwerk-Werkstatt (ab 0.20.0)

- **Zeitraum:** 27. Dezember bis 6. Januar nach Ortszeit des Geräts, ein Glücksbringer je Tag (`CHARMS`), verpasste lassen sich bis zum 6. Januar nachholen. Der Event-Knopf ersetzt ab dem 27. Dezember den Adventskalender und verschwindet am 11. Januar. Spielstand ab Version 14 (`silvester` in `GameState`, Migration 13→14).
- **Werkstatt:** drei Stationen (Pulvermühle, Raketenwerkstatt, Batterie-Atelier) mit denselben Zahlen wie die ersten drei Winter-Etagen; Station 2 und 3 werden mit dem Hufeisen (29.12.) und der Neujahrsbrezel (1.1.) baubar, Helfer kommen mit Schornsteinfeger, Glücksschwein und Kleeblatt. Offline zählen 2 Stunden, mit der Sternschnuppe 8.
- **Stella Funkenflug** (31.12.): legendäre Aufzugs-Managerin mit Tempo-Bonus; wer sie schon hat, bekommt einen kostenlosen Manager. Ab dann bringen Tagesziele zusätzlich Funken.
- **Funkenmarkt:** ab dem ersten Glücksbringer, je Ware einmal am Tag (Goldene Bohne bis 6×, Rezeptpunkte bis 4×, Manager bis 2×). **Zündautomat** (`IGNITER`): fünf Stufen für 60.000, 1,5 Mio., 12 Mio., 80 Mio. und 500 Mio. Funken, 1–5 Tipps pro Sekunde auf jede Station. Simulation mit zwei Sitzungen à 1 h pro Tag: Stufen am 27.12., 29.12., 30.12., 1.1. und 5.1.
- **Grafiken:** 37 Bilder unter `src/assets/art/silvester/`, vorbereitet mit `python3 -I scripts/prepare-silvester.py <Pfad/zu/Cocoa_Crown_Silvester> .`

## Autoklicker (ab 0.16.1)

Auf dem Wintermarkt gibt es einen Autoklicker für die Lebkuchen-Manufaktur (`CLICKER` in `src/config/winter.ts`): fünf Stufen für 100.000, 3 Mio., 25 Mio., 200 Mio. und 1,5 Mrd. Zimtsterne (seit 0.16.3; vorher 10.000–100.000, was aktive Spieler in der ersten Stunde schafften), ohne Tageslimit. In einer Simulation mit zwei Sitzungen à 1 h pro Tag kommen die Stufen am 2., 4., 10., 17. und 21. Dezember. Er tippt 1–5× pro Sekunde auf jede gebaute Etage (jeder Tipp +15 % einer Charge), startet stehende Chargen und läuft auch in der angerechneten Offline-Zeit der Manufaktur. Er gilt für die laufende Saison.
