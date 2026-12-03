import type { CloudProvider } from '../config/cloud';
import type { SocialBackend } from './social';

export interface CloudUser {
  id: string;
  name: string;
  provider: CloudProvider | string;
}

/** What the conflict dialog shows of a save without decoding it. */
export interface CloudSummary {
  app: string;
  savedAt: number;
  playSeconds: number;
  city: string;
  floors: number;
  crowns: number;
  stars: number;
  cities: number;
}

/**
 * What friends and holding members see of a player's progress (0.17.0: only
 * what the lists show, no app version and no save time).
 */
export type SharedSummary = Pick<CloudSummary, 'city' | 'cities' | 'floors' | 'crowns' | 'stars' | 'playSeconds'>;

export function sharedSummary(s: CloudSummary): SharedSummary {
  return { city: s.city, cities: s.cities, floors: s.floors, crowns: s.crowns, stars: s.stars, playSeconds: s.playSeconds };
}

export interface RemoteSave {
  data: string;
  summary: CloudSummary;
  /** Server timestamp of the last write, used as revision marker. */
  updatedAt: string;
}

/** Everything the sync logic needs from the server; the Supabase backend and a fake for tests implement it. */
export interface CloudBackend {
  /** True if signIn leaves the page (real OAuth); the fake signs in on the spot. */
  readonly redirects: boolean;
  /** Restores a session from storage or from an OAuth redirect in the URL. */
  session(): Promise<CloudUser | null>;
  /** Leaves the page for the provider's sign-in. */
  signIn(provider: CloudProvider, redirectTo: string): Promise<void>;
  signOut(): Promise<void>;
  fetch(userId: string): Promise<RemoteSave | null>;
  /** Creates the row; resolves to its updatedAt, or null if a row already exists. */
  insert(userId: string, data: string, summary: CloudSummary): Promise<string | null>;
  /** Writes only if the row is still at `ifUpdatedAt`; resolves to the new updatedAt, or null on a conflict. */
  update(userId: string, data: string, summary: CloudSummary, ifUpdatedAt: string): Promise<string | null>;
  remove(userId: string): Promise<void>;
  /**
   * Deletes the account with everything the server stores about it and ends
   * the session on this device (0.17.0, DSGVO Art. 17).
   */
  deleteAccount(): Promise<void>;
  /** Everything the server stores about the signed-in player (0.17.0, DSGVO Art. 15 and 20). */
  exportAccount(): Promise<Record<string, unknown>>;
  /** Friends functions (0.14.0). */
  readonly social?: SocialBackend;
}
