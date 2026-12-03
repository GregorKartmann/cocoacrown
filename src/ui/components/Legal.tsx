import { LEGAL } from '../../config/legal';

/** Shown next to every sign-in button: what happens to the data, with the link to the full text (DSGVO Art. 13). */
export function SignInNotice() {
  return (
    <p className="cloud-small" data-testid="signin-notice">
      Bei der Anmeldung erhält Cocoa Crown von Google bzw. Discord deinen Namen, deine E-Mail-Adresse und eine Konto-Kennung. Gespeichert werden sie mit deinem Spielstand, deinem
      Spielernamen, Freunden und Holding beim Dienstleister Supabase. Du kannst dein Konto jederzeit in den Einstellungen löschen. Mehr dazu in der{' '}
      <a href={LEGAL.privacy} target="_blank" rel="noopener">
        Datenschutzerklärung
      </a>
      . Ohne Anmeldung bleibt alles nur auf diesem Gerät.
    </p>
  );
}

/** Links to Datenschutzerklärung and Impressum, in the settings. */
export function LegalLinks() {
  return (
    <div className="legal-links" data-testid="legal-links">
      <a className="btn small" href={LEGAL.privacy} target="_blank" rel="noopener">
        Datenschutz
      </a>
      <a className="btn small" href={LEGAL.imprint} target="_blank" rel="noopener">
        Impressum
      </a>
    </div>
  );
}
