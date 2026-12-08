import type { CloudSummary, SharedSummary } from './backend';
import type { Showcase } from './showcase';
import type { WeekResource } from '../config/holdingWeek';
import type { HoldingCategory, HoldingLevels, HoldingResource } from '../config/holding';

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
  /** 0.18.0 (missing while the server still runs 0.17): gifts waiting to be picked up. */
  gifts?: { from: string; at: string }[];
  /** Gifts received today, picked up or not (at most GIFT.dailyReceive). */
  received_today?: number;
  /** Friends (user ids) the player gave a gift today. */
  sent_today?: string[];
  /** Friends (user ids) the player gave a thumbs up today. */
  liked_today?: string[];
  /** Who gave the player a thumbs up today. */
  likes_today?: { username: string; at: string }[];
}

/** A friend's Schaufenster (0.18.0); showcase is unchecked server data, see parseShowcase. */
export type VisitResult =
  | { ok: true; username: string; summary: Partial<CloudSummary>; showcase: unknown; seen: string; liked: boolean; gifted: boolean; likes_today: number }
  | { ok: false; error: 'not_friend' };

export type FriendActionResult = { ok: true } | { ok: false; error: 'not_friend' | 'already' | 'full' };

export type ClaimGiftsResult = { ok: true; count: number; from: string[] };

export type ClaimResult =
  | { ok: true; username: string; provider: string; locked: boolean }
  | { ok: false; error: 'invalid' | 'taken' | 'missing' | 'discord_taken'; discord?: string | null };

export type RequestResult =
  | { ok: true; accepted: boolean }
  | { ok: false; error: 'no_profile' | 'not_found' | 'self' | 'already_friends' | 'already_sent' | 'too_many_pending' | 'too_many_friends' };

export type HoldingRole = 'gruender' | 'vize' | 'mitglied';

export interface HoldingMember extends SocialPlayer {
  role: HoldingRole;
  joined_at: string;
  summary: Partial<CloudSummary>;
  seen: string | null;
}

export interface HoldingInfo {
  id: string;
  name: string;
  created_at: string;
  /** The caller's role. */
  role: HoldingRole;
  members: HoldingMember[];
  invited: { user_id: string; username: string; at: string }[];
  /** Friends of the caller that can be invited (founder and deputies only). */
  invitable: { user_id: string; username: string }[];
  /** 0.16.0: levels, progress of the running stages, gifts. Missing if the server still runs 0.15.0. */
  levels?: HoldingLevels;
  progress?: Partial<Record<HoldingCategory, Partial<Record<HoldingResource, number>>>>;
  totals?: { user_id: string; username: string; given: Partial<Record<HoldingResource, number>> }[];
  /** The caller's gifts within the last 24 hours. */
  today?: Partial<Record<HoldingResource, number>>;
  /** category "woche": a gift to the weekly goal (0.19.0). */
  log?: { username: string; category: HoldingCategory | 'woche'; resource: HoldingResource; amount: number; at: string }[];
}

/** Holding-Woche (0.19.0): the weekly goal of the caller's holding and its Pinnwand. */
export interface HoldingWeekInfo {
  ok: true;
  /** Monday, YYYY-MM-DD. */
  week: string;
  ends: string;
  resource: WeekResource;
  next_resource: WeekResource;
  members: number;
  targets: [number, number, number];
  progress: number;
  /** When Bronze, Silber, Gold were reached (null: not yet). */
  reached: (string | null)[];
  /** Medals of this and last week the caller can still take. */
  claimable: { week: string; tier: number }[];
  /** Newest first, at most 30, at most 7 days old. */
  messages: { username: string; code: number; at: string }[];
}

export type HoldingWeekResult = HoldingWeekInfo | { ok: false; error: 'not_member' };

export type WeekContributeResult =
  | { ok: true; accepted: number; progress: number; up: number }
  | { ok: false; error: 'not_member' | 'invalid_amount' | 'wrong_resource' | 'week_full' | 'daily_limit'; left?: number; resource?: string };

export type WeekClaimResult = { ok: true; claimed: { week: string; tier: number }[] } | { ok: false; error: 'not_member' };

export type SayResult = { ok: true } | { ok: false; error: 'not_member' | 'invalid_code' | 'too_fast' };

export type ContributeError = 'not_member' | 'invalid_amount' | 'invalid_category' | 'max_level' | 'not_needed' | 'stage_full' | 'daily_limit';

export type ContributeResult = { ok: true; accepted: number; level: number; up: boolean } | { ok: false; error: ContributeError; left?: number };

export function contributeError(r: Extract<ContributeResult, { ok: false }>, resource: string): string {
  return {
    not_member: 'Du bist in keiner Holding.',
    invalid_amount: 'Ungültige Menge.',
    invalid_category: 'Diese Kategorie gibt es nicht. Ist das SQL für 0.16.0 eingespielt?',
    max_level: 'Diese Kategorie hat schon die höchste Stufe.',
    not_needed: `${resource} braucht diese Stufe nicht.`,
    stage_full: `Für diese Stufe ist genug ${resource} da.`,
    daily_limit: `Dein Tageslimit für ${resource} ist erreicht${r.left ? ` (noch ${r.left} in den nächsten 24 Stunden)` : ''}.`,
  }[r.error];
}

export interface HoldingInvite {
  holding_id: string;
  name: string;
  members: number;
  by: string | null;
  at: string;
}

export interface HoldingData {
  holding: HoldingInfo | null;
  invites: HoldingInvite[];
}

export type HoldingError =
  | 'no_profile'
  | 'in_holding'
  | 'invalid'
  | 'taken'
  | 'not_allowed'
  | 'not_friend'
  | 'already_invited'
  | 'full'
  | 'too_many_invites'
  | 'no_invite'
  | 'not_member'
  | 'too_many_vize';

export type HoldingResult = { ok: true; heir?: string | null; name?: string } | { ok: false; error: HoldingError };

export const HOLDING_MAX = 15;
export const VIZE_MAX = 3;
export const HOLDING_NAME_RULE = /^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 .&'-]*$/;

export function holdingError(e: HoldingError): string {
  return {
    no_profile: 'Lege zuerst im Reiter „Freunde“ deinen Spielernamen fest.',
    in_holding: 'Du bist schon in einer Holding.',
    invalid: '3 bis 24 Zeichen: Buchstaben, Ziffern, Leerzeichen sowie . & \' -',
    taken: 'Diesen Namen trägt schon eine Holding.',
    not_allowed: 'Das darf nur der Gründer (oder ein Vize).',
    not_friend: 'Einladen kannst du nur deine Freunde.',
    already_invited: 'Ist schon eingeladen.',
    full: `Die Holding ist voll (${HOLDING_MAX} Mitglieder).`,
    too_many_invites: 'Zu viele offene Einladungen.',
    no_invite: 'Diese Einladung gibt es nicht mehr.',
    not_member: 'Du bist in keiner Holding.',
    too_many_vize: `Höchstens ${VIZE_MAX} Vize.`,
  }[e];
}

export const ROLE_NAME: Record<HoldingRole, string> = { gruender: 'Gründer', vize: 'Vize', mitglied: 'Mitglied' };

/** The friends functions of the server (Supabase RPCs, or the fake for tests). */
export interface SocialBackend {
  holding(): Promise<HoldingData>;
  found(name: string): Promise<HoldingResult>;
  rename(name: string): Promise<HoldingResult>;
  invite(userId: string): Promise<HoldingResult>;
  withdraw(userId: string): Promise<HoldingResult>;
  answerInvite(holdingId: string, accept: boolean): Promise<HoldingResult>;
  leave(): Promise<HoldingResult>;
  kick(userId: string): Promise<HoldingResult>;
  setRole(userId: string, role: 'vize' | 'mitglied'): Promise<HoldingResult>;
  transfer(userId: string): Promise<HoldingResult>;
  disband(): Promise<HoldingResult>;
  contribute(category: HoldingCategory, resource: HoldingResource, amount: number): Promise<ContributeResult>;
  social(summary: SharedSummary | null, showcase?: Showcase | null): Promise<SocialData>;
  visit(userId: string): Promise<VisitResult>;
  like(userId: string): Promise<FriendActionResult>;
  sendGift(userId: string): Promise<FriendActionResult>;
  claimGifts(): Promise<ClaimGiftsResult>;
  /** 0.19.0; null while the server still runs 0.18 (supabase/007 not run yet). */
  holdingWeek(): Promise<HoldingWeekResult | null>;
  weekContribute(res: WeekResource, amount: number): Promise<WeekContributeResult>;
  weekClaim(): Promise<WeekClaimResult>;
  say(code: number): Promise<SayResult>;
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
