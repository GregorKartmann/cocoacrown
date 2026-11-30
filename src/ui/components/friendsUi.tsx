import { useSyncExternalStore } from 'react';
import { artUrl } from '../../render/assets';
import { getFriends } from '../../cloud';
import type { Friends } from '../../cloud/friends';

const noop = () => () => undefined;
const zero = () => 0;

/** Friends of the page, re-rendering on every change. */
export function useFriends(): Friends | null {
  const f = getFriends();
  useSyncExternalStore(f?.subscribe ?? noop, f?.getVersion ?? zero, f?.getVersion ?? zero);
  return f;
}

/** Two overlapping painted portraits as the menu icon. */
export function FriendsIcon({ size = 28 }: { size?: number }) {
  return (
    <span className="friends-icon" style={{ width: size, height: size }}>
      <img src={artUrl('portraits/meisterin')} alt="" draggable={false} />
      <img src={artUrl('portraits/inhaber')} alt="" draggable={false} />
    </span>
  );
}

/** Menu icon of the holding (0.16.0 art). */
export function HoldingIcon({ size = 28 }: { size?: number }) {
  return <img className="icon-img holding-icon" src={artUrl('holding/navigation')} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}

/** The holding's crest, for headers. */
export function HoldingCrest({ size = 56 }: { size?: number }) {
  return <img className="icon-img holding-crest" src={artUrl('holding/wappen')} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}

/** Painted role badge: Gründer, Vize, Mitglied. */
export function RoleBadge({ role, size = 18 }: { role: 'gruender' | 'vize' | 'mitglied'; size?: number }) {
  return <img className="icon-img role-badge" src={artUrl(`holding/rollen/${role}`)} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}
