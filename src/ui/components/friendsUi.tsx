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

/** Placeholder crest of a holding until it has painted art of its own. */
export function HoldingIcon({ size = 28 }: { size?: number }) {
  return <img className="icon-img holding-icon" src={artUrl('vertraege/symbole/ruf')} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}
