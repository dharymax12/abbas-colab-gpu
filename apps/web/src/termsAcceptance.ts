// Tracks the visitor's acceptance of the Terms of Service & Privacy Policy
// on the welcome (landing) page. Stored locally so returning visitors skip
// the acceptance step and go straight to the dashboard.

export const TERMS_ACCEPTANCE_KEY = 'abbas-colab-gpu:terms-accepted';
// Matches the "Effective Date" of /terms.html — bump when the terms change
// so already-accepted visitors are asked to agree again.
export const TERMS_VERSION = '2026-12-05';

export interface TermsAcceptance {
  version: string;
  acceptedAt: string;
}

export function acceptTerms(): TermsAcceptance {
  const record: TermsAcceptance = {
    version: TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(TERMS_ACCEPTANCE_KEY, JSON.stringify(record));
  } catch {
    // Storage unavailable (private mode, etc.) — acceptance still applies
    // for this session via the in-memory fallback below.
    memoryAcceptance = record;
  }
  return record;
}

let memoryAcceptance: TermsAcceptance | null = null;

export function getTermsAcceptance(): TermsAcceptance | null {
  try {
    const raw = localStorage.getItem(TERMS_ACCEPTANCE_KEY);
    if (!raw) return memoryAcceptance;
    const parsed = JSON.parse(raw) as TermsAcceptance;
    if (!parsed || parsed.version !== TERMS_VERSION || !parsed.acceptedAt) return null;
    return parsed;
  } catch {
    return memoryAcceptance?.version === TERMS_VERSION ? memoryAcceptance : null;
  }
}

export function hasAcceptedTerms(): boolean {
  return getTermsAcceptance() !== null;
}
