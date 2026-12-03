/**
 * Datenschutzerklärung and Impressum (0.17.0): static pages in public/, so
 * they open without the game, before any sign-in and offline from the
 * service worker cache. Relative paths work under /cocoacrown/ and in the
 * Claude preview alike.
 */
export const LEGAL = {
  privacy: 'datenschutz.html',
  imprint: 'impressum.html',
} as const;
