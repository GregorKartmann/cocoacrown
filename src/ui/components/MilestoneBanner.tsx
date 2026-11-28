import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, BADGE_ART, BADGE_NAME, GOAL_ICON, type Achievement } from '../../config/goals';
import { artUrl } from '../../render/assets';

const SHOW_MS = 3600;

/**
 * Festive notice when an achievement tier is reached (0.11.0): the medal on a
 * slowly turning ray crown, a ribbon with the tier and the title below.
 * Several at once queue up; more than three are folded into one notice.
 */
export function MilestoneBanner({ queue, onDone, onOpen }: { queue: string[]; onDone: (n: number) => void; onOpen: () => void }) {
  const [shownAt, setShownAt] = useState(0);
  const head = queue[0];
  const many = queue.length > 3;
  useEffect(() => {
    if (!head) return;
    setShownAt(performance.now());
    const t = setTimeout(() => onDone(many ? queue.length : 1), SHOW_MS);
    return () => clearTimeout(t);
    // a new head (or a folded batch) restarts the timer
  }, [head, many]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!head) return null;
  const list = many ? queue.map((id) => ACHIEVEMENTS.find((a) => a.id === id)).filter((a): a is Achievement => !!a) : [];
  const a = many ? best(list) : ACHIEVEMENTS.find((x) => x.id === head);
  if (!a) return null;
  const ribbon = many ? `${queue.length} Erfolge erreicht` : `${BADGE_NAME[a.badge]} erreicht`;
  return (
    <button
      key={`${head}-${shownAt}`}
      className={`milestone tier-${a.badge}`}
      onClick={() => {
        onDone(many ? queue.length : 1);
        onOpen();
      }}
      data-testid="milestone-banner"
      aria-live="polite"
    >
      <span className="ms-medal">
        <img className="ms-rays" src={artUrl('meldungen/strahlenkranz')} alt="" draggable={false} />
        <img className="ms-badge" src={artUrl(BADGE_ART[a.badge])} alt="" draggable={false} />
        <img className="ms-symbol" src={artUrl(GOAL_ICON[a.icon])} alt="" draggable={false} />
      </span>
      <span className="ms-text">
        <span className="ms-ribbon" style={{ backgroundImage: `url(${artUrl('meldungen/banderole')})` }}>
          {ribbon}
        </span>
        <span className="ms-title">{many ? 'Tippe, um sie abzuholen' : a.title}</span>
      </span>
    </button>
  );
}

const RANK = ['bronze', 'silver', 'gold', 'cup', 'platin', 'crown', 'diamant'];
function best(list: Achievement[]): Achievement {
  return list.reduce((b, a) => (RANK.indexOf(a.badge) > RANK.indexOf(b.badge) ? a : b), list[0]);
}
