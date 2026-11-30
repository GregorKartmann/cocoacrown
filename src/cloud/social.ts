import type { CloudSummary } from './backend';

/** A player as friends see them. */
export interface SocialPlayer {
  user_id: string;
  username: string;
  provider: string;
}

export interface SocialFriend extends SocialPlayer {
  summary: Partial<CloudSummary>;
  /** Last time the friend's game reported in. */
  seen: string;
  since: string;
}

export interface SocialRequest extends SocialPlayer {
  id: number;
  at: string;
}

export interface SocialData {
  me: { username: string; provider: string } | null;
  provider: string;
  /** Discord name the server would assign (only before a name exists). */
  discord?: string | null;
  friends: SocialFriend[];
  incoming: SocialRequest[];
  outgoing: SocialRequest[];
}

export type ClaimResult =
  | { ok: true; username: string; provider: string; locked: boolean }
  | { ok: false; error: 'invalid' | 'taken' | 'missing' | 'discord_taken'; discord?: string | null };

export type RequestResult =
  | { ok: true; accepted: boolean }
  | { ok: false; error: 'no_profile' | 'not_found' | 'self' | 'already_friends' | 'already_sent' | 'too_many_pending' | 'too_many_friends' };

/** The friends functions of the server (Supabase RPCs, or the fake for tests). */
export interface SocialBackend {
  social(summary: CloudSummary | null): Promise<SocialData>;
  claimName(name: string | null): Promise<ClaimResult>;
  request(username: string): Promise<RequestResult>;
  answer(id: number, accept: boolean): Promise<boolean>;
  remove(userId: string): Promise<boolean>;
  deleteProfile(): Promise<void>;
}

export const NAME_RULE = /^[a-z0-9_.]{3,20}$/;

export function claimError(r: Exclude<ClaimResult, { ok: true }>): string {
  switch (r.error) {
    case 'invalid':
      return '3 bis 20 Zeichen: Kleinbuchstaben a–z, Ziffern, Punkt und Unterstrich.';
    case 'taken':
      return 'Diesen Namen hat schon jemand.';
    case 'discord_taken':
      return `Dein Discord-Name „${r.discord}“ ist schon vergeben. Wähle bitte einen anderen Spielernamen.`;
    default:
      return 'Bitte wähle einen Spielernamen.';
  }
}

export function requestMessage(r: RequestResult, name: string): { text: string; good: boolean } {
  if (r.ok) return r.accepted ? { text: `Du und ${name} seid jetzt befreundet.`, good: true } : { text: `Anfrage an ${name} gesendet.`, good: true };
  const text = {
    no_profile: 'Lege zuerst deinen Spielernamen fest.',
    not_found: `Niemand heißt „${name}“. Prüfe die Schreibweise (Discord-Name oder Spielername).`,
    self: 'Das bist du selbst.',
    already_friends: `Du bist mit ${name} schon befreundet.`,
    already_sent: `Deine Anfrage an ${name} wartet noch auf Antwort.`,
    too_many_pending: 'Du hast schon 20 offene Anfragen. Warte auf Antworten oder ziehe welche zurück.',
    too_many_friends: 'Mehr als 200 Freunde gehen nicht.',
  }[r.error];
  return { text, good: false };
}
