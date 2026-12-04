/**
 * Friends (0.18.0): gifts and the Schaufenster. The daily limits are enforced
 * by the server (supabase/006_freunde_besuch.sql); the numbers here are what
 * the game shows and what a gift does.
 */
export const GIFT = {
  /** Speed factor for floors, lift and delivery vans. */
  factor: 2,
  /** Seconds per gift; starting another while one runs adds this much. */
  duration: 15 * 60,
  /** Gifts a player can receive per day (German calendar day). */
  dailyReceive: 10,
  /** Days the server keeps gifts and thumbs. */
  keepDays: 7,
} as const;
