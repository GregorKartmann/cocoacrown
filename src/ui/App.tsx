import { useCallback, useEffect, useRef, useState } from 'react';
import { BONUS_INFO } from '../config/content';
import { BALANCE } from '../config/balance';
import { formatMoney } from '../core/format';
import { audio, haptic } from '../audio/audio';
import type { GameStore, UiEvent } from '../game/GameStore';
import { World } from '../render/World';
import type { StationId } from '../sim/types';
import { GameContext } from './useGame';
import { BottomNav, OfflineDialog, QuestCard, Toasts, TopBar, type ToastItem } from './components/Hud';
import { StationSheet, UnlockSheet } from './components/StationSheet';
import { HireReveal, ManagerSheet, stationName } from './components/ManagerSheet';
import { OverviewSheet, SettingsSheet, StatsSheet } from './components/MenuSheets';
import { CloudConflictDialog } from './components/CloudPanel';
import { FriendsSheet } from './components/FriendsSheet';
import { getCloud, getFriends } from '../cloud';
import { GoalsSheet } from './components/GoalsSheet';
import { MilestoneBanner } from './components/MilestoneBanner';
import { CITY_BY_ID, STAR_BONUS_BY_ID } from '../config/filialen';
import { QUESTS } from '../config/quests';
import { ACHIEVEMENTS, DAILY_BY_ID } from '../config/goals';
import { rewardText } from '../sim/goals';
import { BrandSoldDialog, PrestigeSheet } from './components/PrestigeSheet';
import { ResearchSheet } from './components/ResearchSheet';
import { LAB_FLOOR, RESEARCH_BY_ID } from '../config/research';
import { isMaster, labName } from '../config/master';
import { WinterSheet } from './components/WinterSheet';
import { SeasonButton, SilvesterSheet } from './components/SilvesterSheet';
import { KontorIntro, RohstoffChip, RohstoffSheet, WerkButton } from './components/KontorUi';
import { ROHSTOFF } from '../config/kontor';
import { CHARMS, SILVESTER_SHOP, SILVESTER_STATIONS } from '../config/silvester';
import { ContractStrip, ContractsSheet } from './components/ContractsSheet';
import { CONTRACTS, CUSTOMER_BY_ID } from '../config/contracts';
import { TREASURY_BY_ID } from '../config/treasury';
import { DOORS, SHOP, WINTER_FLOORS } from '../config/winter';
import { formatNumber } from '../core/format';
import { setEventDate } from '../game/clock';
import { PATCH_NOTES, type PatchNote } from '../config/patchnotes';
import { PatchNotesDialog, markNotesSeen, pendingNotes } from './components/PatchNotes';

type SheetState =
  | { kind: 'station'; id: StationId }
  | { kind: 'unlock'; floor: number }
  | { kind: 'managers'; target?: StationId }
  | { kind: 'overview' }
  | { kind: 'quests'; tab?: 'daily' | 'achievements' | 'quests' }
  | { kind: 'stats' }
  | { kind: 'prestige'; tab?: 'sale' | 'treasury' | 'filialen' }
  | { kind: 'research' }
  | { kind: 'winter' }
  | { kind: 'silvester' }
  | { kind: 'rohstoff' }
  | { kind: 'contracts' }
  | { kind: 'settings' }
  | { kind: 'friends' };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function App({ store, updateAvailable, onUpdate }: { store: GameStore; updateAvailable: boolean; onUpdate: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [milestones, setMilestones] = useState<string[]>([]);
  const [bump, setBump] = useState(0);
  const [reveal, setReveal] = useState<string | null>(null);
  const [sold, setSold] = useState<number | null>(null);
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [winterPos, setWinterPos] = useState<{ top: number; right: number; left: number } | null>(null);
  const [kontorIntro, setKontorIntro] = useState(false);
  // what's new: once after an update, or from the settings (history)
  const [notes, setNotes] = useState<{ list: PatchNote[]; history: boolean } | null>(() => {
    const list = pendingNotes(store);
    return list.length ? { list, history: false } : null;
  });
  const toastId = useRef(0);

  const toast = useCallback((text: string, tone?: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2900);
  }, []);

  // Pixi world
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const world = new World();
    worldRef.current = world;
    void world.init(host, store, {
      openStation: (id) => setSheet({ kind: 'station', id }),
      openManagers: (id) => setSheet({ kind: 'managers', target: id }),
      openUnlock: (floor) => setSheet({ kind: 'unlock', floor }),
      feedback: (k) => {
        const hap = store.state.settings.haptics;
        if (k === 'tap') {
          audio.play('tap');
          haptic(hap, 6);
        } else if (k === 'fail') {
          audio.play('fail');
          haptic(hap, 20);
        } else if (k === 'skill') {
          audio.play('skill');
          haptic(hap, 25);
        } else if (k === 'sale') audio.play('sale');
        else if (k === 'batch') audio.play('batch');
      },
      moneyAnchor: () => {
        const el = document.getElementById('money-anchor');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      moneyBump: () => setBump((b) => b + 1),
      insets: () => {
        const top = topRef.current?.getBoundingClientRect().bottom ?? 120;
        const bottomTop = bottomRef.current?.getBoundingClientRect().top ?? window.innerHeight - 150;
        return { top, bottom: window.innerHeight - bottomTop };
      },
    });
    if (location.search.includes('debug')) {
      (window as unknown as { __cc: unknown }).__cc = {
        store,
        cloud: getCloud,
        friends: getFriends,
        positions: () => world.debugPositions(),
        give: (v: number) => {
          store.state.money = store.state.money.add(v);
          store.notify(true);
        },
        focus: (id: StationId) => world.focus(id),
        world,
        advent: (date: string) => {
          const ok = setEventDate(date);
          store.refreshAdvent();
          store.notify(true);
          return ok;
        },
      };
    }
    return () => {
      world.destroy();
      worldRef.current = null;
    };
  }, [store]);

  // UI events → sound, toasts
  useEffect(() => {
    return store.onUiEvent((e: UiEvent) => {
      const n = store.state.settings.notation;
      const hap = store.state.settings.haptics;
      switch (e.type) {
        case 'toast':
          toast(e.text, e.tone);
          break;
        case 'unlock':
          audio.play('unlock');
          haptic(hap, 40);
          toast(`Neue Etage gebaut: ${stationName(`f${e.floor}` as StationId, e.werk === 'kontor')}!`, 'gold');
          setTimeout(() => worldRef.current?.focus(`f${e.floor}` as StationId), 150);
          break;
        case 'upgrade':
          audio.play(e.milestone ? 'milestone' : 'upgrade');
          haptic(hap, e.milestone ? 30 : 10);
          if (e.milestone) toast(`Meilenstein erreicht: ${stationName(e.station, e.werk === 'kontor')}!`, 'gold');
          break;
        case 'werk':
          audio.play('upgrade');
          haptic(hap, 15);
          if (e.werk === 'kontor' && !store.state.kontorInfo.seen) setKontorIntro(true);
          break;
        case 'rohstoff':
          audio.play('milestone');
          haptic(hap, 30);
          toast(`Rohstoffbonus Stufe ${e.level}: +${Math.round(e.level * ROHSTOFF.perLevel * 100)} % Produktion in der Manufaktur`, 'gold');
          break;
        case 'golden':
          audio.play('golden');
          haptic(hap, 30);
          if (e.reward.kind === 'cash') toast(`Geldregen: +${formatMoney(e.reward.amount, n)}`, 'gold');
          else if (e.reward.kind === 'rush') toast(`Goldrausch! Alle Etagen ×${e.reward.factor} Tempo für ${e.reward.duration} s`, 'gold');
          else toast(`Express! Aufzug und Lieferwagen ×${e.reward.factor} Tempo für ${e.reward.duration} s`, 'gold');
          break;
        case 'achievement': {
          audio.play('milestone');
          haptic(hap, 25);
          if (ACHIEVEMENTS.some((x) => x.id === e.id)) setMilestones((q) => [...q, e.id]);
          break;
        }
        case 'dailyGoal': {
          const t = DAILY_BY_ID[e.id];
          audio.play('upgrade');
          if (t) toast(`Tagesziel erfüllt – hol dir die Rezeptpunkte ab.`, 'good');
          break;
        }
        case 'dailyDay':
          audio.play('milestone');
          haptic(hap, 40);
          toast(
            `Alle Tagesziele geschafft! Serie: ${e.streak} ${e.streak === 1 ? 'Tag' : 'Tage'}${e.rewards.length ? ` · ${e.rewards.map(rewardText).join(' + ')}` : ''}`,
            'gold',
          );
          break;
        case 'filialeOpened':
        case 'citySwitched': {
          audio.play('milestone');
          haptic(hap, 50);
          const where = CITY_BY_ID[e.city].name;
          const stars = e.stars > 0 ? ` · +${e.stars} ${e.stars === 1 ? 'Filialstern' : 'Filialsterne'}` : '';
          toast(`${e.type === 'filialeOpened' ? `Filiale in ${where} eröffnet` : `Willkommen zurück in ${where}`}${stars}`, 'gold');
          setBump((b) => b + 1);
          break;
        }
        case 'starBought':
          audio.play('milestone');
          haptic(hap, 30);
          toast(`${STAR_BONUS_BY_ID[e.id].name} Rang ${e.rank}`, 'gold');
          break;
        case 'claimedAll':
          audio.play('claim');
          haptic(hap, 20);
          toast(`${e.count} Erfolge abgeholt: ${e.text}`, 'good');
          setBump((b) => b + 1);
          break;
        case 'claimed':
          audio.play('claim');
          haptic(hap, 15);
          toast(`+${rewardText(e.reward)}`, 'good');
          setBump((b) => b + 1);
          break;
        case 'newDay':
          toast('Neue Tagesziele sind da.', 'info');
          break;
        case 'quest':
          audio.play('claim');
          haptic(hap, 20);
          toast(`Auftrag erledigt: +${formatMoney(e.reward, n)}`, 'good');
          setBump((b) => b + 1);
          break;
        case 'hire':
          audio.play('hire');
          break;
        case 'skillAll':
          toast(`${e.count} ${e.count === 1 ? 'Fähigkeit' : 'Fähigkeiten'} gleichzeitig aktiv`, 'gold');
          audio.play('skill');
          haptic(store.state.settings.haptics, 25);
          break;
        case 'skill': {
          const m = store.view.managers.find((x) => x.id === e.managerId) ?? store.state.managers.find((x) => x.id === e.managerId);
          if (m) {
            const r = BALANCE.managers.rarities[m.rarity];
            toast(`${BONUS_INFO[m.bonus].active} aktiv für ${r.duration} s`, 'gold');
          }
          audio.play('skill');
          break;
        }
        case 'contractsOpen':
          audio.play('unlock');
          toast('Neu: Lieferverträge! Kunden bestellen jetzt Ware mit Frist.', 'gold');
          break;
        case 'contractAccepted':
          audio.play('upgrade');
          haptic(hap, 15);
          toast(`Vertrag angenommen: ${CUSTOMER_BY_ID[e.customer].name}`, 'good');
          break;
        case 'contractDelivered':
          audio.play('milestone');
          haptic(hap, 40);
          toast(`Pünktlich geliefert an ${CUSTOMER_BY_ID[e.customer].name}! Bezahlung abholen.`, 'gold');
          break;
        case 'contractFailed':
          audio.play('fail');
          toast(`Frist abgelaufen: ${CUSTOMER_BY_ID[e.customer].name}`, 'warn');
          break;
        case 'contractClosed':
          if (e.payout) {
            audio.play('claim');
            haptic(hap, 30);
            const p = e.payout;
            toast(`+${formatMoney(p.pay, n)} und +${p.ruf} Ruf${p.bonus ? ` · ${rewardText(p.bonus)}` : ''}`, 'gold');
            if (p.unlocked) toast(`Neuer Kunde: ${p.unlocked.name}`, 'gold');
            setBump((b) => b + 1);
          }
          break;
        case 'treasuryBought':
          audio.play('milestone');
          haptic(hap, 30);
          toast(`Schatzkammer: ${TREASURY_BY_ID[e.id].name} Rang ${e.rank}`, 'gold');
          break;
        case 'researchDone':
          audio.play('milestone');
          haptic(hap, 30);
          toast(`${isMaster(e.id) ? 'Meisterrezept' : 'Forschung'} abgeschlossen: ${labName(e.id, RESEARCH_BY_ID)} (Rang ${e.rank})`, 'gold');
          break;
        case 'researchStarted':
          audio.play('upgrade');
          haptic(hap, 12);
          break;
        case 'brandSold':
          audio.play('milestone');
          haptic(hap, 60);
          setSheet(null);
          setSold(e.crowns);
          if (store.state.prestige.runs === 1) setTimeout(() => toast('Neu: Das Hafen-Kontor hat geöffnet! Oben links geht es hin.', 'gold'), 1200);
          break;
        case 'winterTap':
          if (e.result !== 'nothing') {
            audio.play('tap');
            haptic(hap, 6);
          }
          break;
        case 'winterUpgrade':
          audio.play(e.milestone ? 'milestone' : 'upgrade');
          haptic(hap, e.milestone ? 30 : 10);
          if (e.milestone) toast(`${WINTER_FLOORS[e.floor].name}: doppelte Zimtsterne!`, 'gold');
          break;
        case 'winterBuilt':
          audio.play('unlock');
          haptic(hap, 40);
          toast(`Neue Etage: ${WINTER_FLOORS[e.floor].name}!`, 'gold');
          break;
        case 'doorOpened':
          audio.play('golden');
          haptic(hap, 25);
          break;
        case 'doorClaimed': {
          audio.play('claim');
          haptic(hap, 30);
          const d = DOORS.find((x) => x.day === e.day);
          if (d) toast(`Türchen ${e.day}: ${d.title}`, 'gold');
          setBump((b) => b + 1);
          break;
        }
        case 'winterBought': {
          audio.play('claim');
          haptic(hap, 15);
          const it = SHOP.find((x) => x.id === e.id);
          if (it) toast(`Wintermarkt: ${it.name}`, 'good');
          break;
        }
        case 'winterStars':
          toast(
            e.reason === 'daily'
              ? `Tagesziel: +${formatNumber(e.amount, n, 0)} Zimtsterne`
              : `Lebkuchen-Manufaktur: +${formatNumber(e.amount, n, 0)} Zimtsterne, während du weg warst`,
            'gold',
          );
          break;
        case 'adventDay':
          audio.play('milestone');
          toast(e.day <= 24 ? `Türchen ${e.day} ist offen!` : `Bonus-Türchen ${e.day} ist offen!`, 'gold');
          break;
        case 'silvesterTap':
          if (e.result !== 'nothing') {
            audio.play('tap');
            haptic(hap, 6);
          }
          break;
        case 'silvesterUpgrade':
          audio.play(e.milestone ? 'milestone' : 'upgrade');
          haptic(hap, e.milestone ? 30 : 10);
          if (e.milestone) toast(`${SILVESTER_STATIONS[e.station].name}: doppelte Funken!`, 'gold');
          break;
        case 'silvesterBuilt':
          audio.play('unlock');
          haptic(hap, 40);
          toast(`Neue Station: ${SILVESTER_STATIONS[e.station].name}!`, 'gold');
          break;
        case 'charmOpened':
          audio.play('golden');
          haptic(hap, 25);
          break;
        case 'charmClaimed': {
          audio.play('claim');
          haptic(hap, 30);
          const c = CHARMS.find((x) => x.day === e.day);
          if (c) toast(`${c.name}: ${c.title}`, 'gold');
          setBump((b) => b + 1);
          break;
        }
        case 'sparkBought': {
          audio.play('claim');
          haptic(hap, 15);
          const it = SILVESTER_SHOP.find((x) => x.id === e.id);
          if (it) toast(`Funkenmarkt: ${it.name}`, 'good');
          break;
        }
        case 'sparks':
          toast(
            e.reason === 'daily'
              ? `Tagesziel: +${formatNumber(e.amount, n, 0)} Funken`
              : `Feuerwerk-Werkstatt: +${formatNumber(e.amount, n, 0)} Funken, während du weg warst`,
            'gold',
          );
          break;
        case 'silvesterDay':
          audio.play('milestone');
          toast(e.day === 6 ? 'Frohes neues Jahr! Der Neujahrs-Glücksbringer wartet.' : 'Ein neuer Glücksbringer wartet!', 'gold');
          break;
        case 'fail':
          audio.play('fail');
          haptic(hap, 20);
          break;
        default:
          break;
      }
    });
  }, [store, toast]);

  // settings → audio
  useEffect(() => {
    const apply = () => {
      audio.setSfx(store.state.settings.sound);
      audio.setMusic(store.state.settings.music);
    };
    apply();
    return store.subscribe(apply);
  }, [store]);

  // first gesture unlocks audio (autoplay policies, iOS)
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // visibility / lifecycle
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        store.onHidden();
        worldRef.current?.pause(true);
        audio.suspend();
      } else {
        store.handleAbsence();
        worldRef.current?.pause(false);
        audio.resume();
      }
    };
    const onHide = () => store.onHidden();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
    };
  }, [store]);

  // install prompt (Android/desktop Chrome)
  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  // block pinch / double-tap zoom on iOS
  useEffect(() => {
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', prevent);
    document.addEventListener('dblclick', prevent);
    return () => {
      document.removeEventListener('gesturestart', prevent);
      document.removeEventListener('dblclick', prevent);
    };
  }, []);

  // event button sits under the top bar, at its right edge
  useEffect(() => {
    const el = topRef.current;
    if (!el) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      setWinterPos({ top: r.bottom + 8, right: Math.max(4, window.innerWidth - r.right), left: Math.max(4, r.left) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, []);

  const close = useCallback(() => setSheet(null), []);
  const openStation = useCallback((id: StationId) => {
    setSheet({ kind: 'station', id });
    worldRef.current?.focus(id);
  }, []);

  return (
    <GameContext.Provider value={store}>
      <div className="app">
        <div className="world-host" ref={hostRef} data-testid="world" />
        <TopBar onSettings={() => setSheet({ kind: 'settings' })} onStation={openStation} onPrestige={() => setSheet({ kind: 'prestige' })} bump={bump} refEl={topRef} />
        {winterPos && (
          <>
            <WerkButton style={{ top: winterPos.top, left: winterPos.left }} onLocked={() => toast('Das Hafen-Kontor öffnet nach deinem ersten Markenverkauf.', 'info')} />
            <RohstoffChip style={{ top: winterPos.top + 80, left: winterPos.left }} onOpen={() => setSheet({ kind: 'rohstoff' })} />
          </>
        )}
        {winterPos && (
          <SeasonButton
            onWinter={() => setSheet({ kind: 'winter' })}
            onSilvester={() => setSheet({ kind: 'silvester' })}
            style={{ top: winterPos.top, right: winterPos.right }}
          />
        )}
        <div className="bottom-ui" ref={bottomRef}>
          <ContractStrip onOpen={() => setSheet({ kind: 'contracts' })} />
          <QuestCard onFocus={(id) => worldRef.current?.focus(id)} onClaim={() => store.claimQuest()} onOpenGoals={() => setSheet({ kind: 'quests' })} />
          <BottomNav
            onOpen={(w) => {
              if (w === 'research' && !store.state.research.open) {
                toast(`Das Rezeptlabor öffnet mit der ${LAB_FLOOR + 1}. Etage.`, 'info');
                return;
              }
              if (w === 'contracts' && !store.state.contracts.open) {
                toast(`Lieferverträge gibt es ab der ${CONTRACTS.openFloor + 1}. Etage.`, 'info');
                return;
              }
              setSheet({ kind: w } as SheetState);
            }}
            refEl={null}
          />
        </div>
        <Toasts items={toasts} />
        <MilestoneBanner
          queue={milestones}
          onDone={(k) => setMilestones((q) => q.slice(k))}
          onOpen={() => setSheet({ kind: 'quests', tab: 'achievements' })}
        />
        {updateAvailable && (
          <div className="toasts" style={{ top: 'auto', bottom: 'calc(var(--safe-bottom) + 170px)', pointerEvents: 'auto' }}>
            <div className="toast gold" style={{ animation: 'toastIn 0.3s ease' }}>
              Neue Version verfügbar{' '}
              <button className="btn small gold" onClick={onUpdate} style={{ marginLeft: 8, minHeight: 30 }}>
                Aktualisieren
              </button>
            </div>
          </div>
        )}

        {sheet?.kind === 'station' && <StationSheet id={sheet.id} onClose={close} onManagers={(id) => setSheet({ kind: 'managers', target: id })} />}
        {sheet?.kind === 'unlock' && <UnlockSheet floor={sheet.floor} onClose={close} />}
        {sheet?.kind === 'managers' && <ManagerSheet target={sheet.target} onClose={close} onHired={(id) => setReveal(id)} />}
        {sheet?.kind === 'overview' && <OverviewSheet onClose={close} onStation={openStation} />}
        {sheet?.kind === 'quests' && <GoalsSheet onClose={close} initial={sheet.tab ?? (store.state.quest.index < QUESTS.length ? 'quests' : 'daily')} />}
        {sheet?.kind === 'stats' && <StatsSheet onClose={close} onPrestige={() => setSheet({ kind: 'prestige' })} />}
        {sheet?.kind === 'prestige' && <PrestigeSheet onClose={close} initial={sheet.tab} />}
        {sheet?.kind === 'contracts' && <ContractsSheet onClose={close} />}
        {sheet?.kind === 'research' && <ResearchSheet onClose={close} />}
        {sheet?.kind === 'winter' && <WinterSheet onClose={close} />}
        {sheet?.kind === 'silvester' && <SilvesterSheet onClose={close} />}
        {sheet?.kind === 'rohstoff' && <RohstoffSheet onClose={close} />}
        {kontorIntro && <KontorIntro onClose={() => setKontorIntro(false)} />}
        {sheet?.kind === 'friends' && <FriendsSheet onClose={close} />}
        {sheet?.kind === 'settings' && (
          <SettingsSheet
            onClose={close}
            onWhatsNew={() => setNotes({ list: PATCH_NOTES, history: true })}
            installPrompt={!!installEvt}
            onInstall={() => {
              void installEvt?.prompt();
              setInstallEvt(null);
            }}
          />
        )}
        {reveal && <HireReveal managerId={reveal} onClose={() => setReveal(null)} />}
        {sold !== null && (
          <BrandSoldDialog
            crowns={sold}
            onClose={() => {
              setSold(null);
              worldRef.current?.focus('f0');
            }}
            onTreasury={() => {
              setSold(null);
              setSheet({ kind: 'prestige', tab: 'treasury' });
            }}
          />
        )}
        <OfflineDialog
          onCollect={() => {
            store.dismissOffline();
            audio.unlock();
            audio.play('claim');
            setBump((b) => b + 1);
          }}
        />
        <CloudConflictDialog />
        {notes && (
          <PatchNotesDialog
            notes={notes.list}
            history={notes.history}
            onClose={() => {
              if (!notes.history) markNotesSeen();
              setNotes(null);
            }}
          />
        )}
        {store.blockedByOtherTab && (
          <div className="dialog-wrap">
            <div className="dialog panel">
              <h2>Schon geöffnet</h2>
              <p>Cocoa Crown läuft bereits in einem anderen Tab oder Fenster. Damit kein Fortschritt doppelt gezählt wird, spielst du bitte dort weiter.</p>
            </div>
          </div>
        )}
      </div>
    </GameContext.Provider>
  );
}
