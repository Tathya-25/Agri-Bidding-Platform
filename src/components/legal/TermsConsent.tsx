import React, { useEffect, useId, useState } from 'react';
import { errorMessage, legalApi } from '../../services/api';
import { PolicyText } from './PolicyText';
import type { LegalPolicy, PolicyKey } from '@/shared/types';

interface TermsConsentProps {
  policyKey: PolicyKey;
  /** The accepted version, or null while the box is unticked. */
  value: string | null;
  onChange: (version: string | null) => void;
  /** What ticking the box commits the user to, shown after "I agree to the ... Terms." */
  children: React.ReactNode;
}

/**
 * Terms checkbox for a single action. It yields the version of the text it actually
 * loaded, so what gets recorded is what was on screen. The text expands in place
 * rather than in a modal, because this is also used inside one.
 *
 * After a TERMS_VERSION_MISMATCH, remount it (change its `key`) to load the new text.
 */
export const TermsConsent: React.FC<TermsConsentProps> = ({ policyKey, value, onChange, children }) => {
  const id = useId();
  const [policy, setPolicy] = useState<LegalPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    legalApi
      .get(policyKey)
      .then((p) => !cancelled && setPolicy(p))
      .catch((err) => !cancelled && setError(errorMessage(err, 'Could not load the Terms & Conditions.')));
    return () => {
      cancelled = true;
    };
  }, [policyKey]);

  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : !policy ? (
        <p className="text-sm text-neutral-500">Loading Terms & Conditions…</p>
      ) : (
        <>
          <div className="flex items-start gap-2.5">
            <input
              id={id}
              type="checkbox"
              checked={value !== null}
              onChange={(e) => onChange(e.target.checked ? policy.version : null)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 accent-emerald-600"
            />
            <label htmlFor={id} className="text-sm leading-snug text-neutral-700">
              I agree to the {policy.title} ({policy.version}). {children}
            </label>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="ml-6.5 mt-1.5 text-sm font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
          >
            {expanded ? 'Hide the terms' : 'Read the terms'}
          </button>
          {expanded && (
            <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-4">
              <PolicyText policy={policy} />
            </div>
          )}
        </>
      )}
    </div>
  );
};
