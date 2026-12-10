// Versioned Terms & Conditions, shared by the server (source of truth, served at
// GET /api/legal/:policyKey and checked on every acceptance) and the client.
//
// Changing any text here means bumping that policy's `version`, so that every
// stored legal_acceptances row still points at the exact wording the user saw.
// Drafted as an academic template; the wording is subject to faculty review.

import type { LegalPolicy, LegalSection, LiabilitySummary, PolicyKey, TermsVersions, UserRole } from './types.ts';

const EFFECTIVE_DATE = '2026-12-09';

/** Sections that apply identically to both parties. */
const commonSections = {
  platformRole: {
    heading: '1. What AgriBids is (and is not)',
    body: [
      'AgriBids is a technology platform that acts only as an intermediary and facilitator. It lets Producers (farmland owners) publish harvesting work orders and lets Bidders (harvesting service providers) submit sealed price bids on them.',
      'AgriBids is not a party to any agreement between a Producer and a Contractor. It does not employ, supervise, insure, certify or guarantee any user, machine, crop or job, and it does not act as an agent of either party.',
      'When a Producer accepts a bid, a direct agreement is formed between the Producer and the selected Bidder (the "Contractor") on the terms shown in the work order and the bid. AgriBids only records that agreement.',
    ],
  },
  aiAssist: {
    heading: 'AI-assisted ranking',
    body: [
      'The platform may show an automated ranking of bids based on price and past platform reputation. It is advisory only. It may be incomplete or wrong, and the Producer alone decides which bid, if any, to accept.',
    ],
  },
  payment: {
    heading: 'Payment is settled offline, directly between the parties',
    body: [
      'AgriBids does not collect, hold, escrow, transfer or guarantee any money. The agreed amount in Indian Rupees (₹) is recorded on the platform for reference only.',
      'The Producer and the Contractor settle payment directly with each other, outside the platform, in whatever form and on whatever schedule they agree. Any taxes, levies, receipts or invoices are the responsibility of the parties.',
    ],
  },
  risk: {
    heading: 'Crop, weather and equipment risk',
    body: [
      'Agricultural work is exposed to risks outside anyone\'s control, including weather, rain, flooding, drought, pests, crop lodging, crop condition, field access, fuel availability, and machine breakdown.',
      'These risks rest with the Producer and the Contractor as between themselves, as they agree. AgriBids bears none of them and is not responsible for crop loss, yield loss, delay, damage to fields or property, or damage to or loss of machinery.',
      'Each party is responsible for its own safety practices, operator licences, insurance, and compliance with applicable law.',
    ],
  },
  disputes: {
    heading: 'Disputes',
    body: [
      'If a disagreement arises, the parties agree to resolve it in this order: (a) discuss it in the contract\'s comment thread on the platform; (b) negotiate in good faith, directly, for at least seven days; (c) if still unresolved, refer it to local mediation (for example the village panchayat, a farmer producer organisation, or another mutually agreed mediator); and (d) only after that, pursue remedies under applicable Indian law before courts of competent jurisdiction.',
      'AgriBids is not an arbitrator or mediator. It may, on lawful request, provide the records it holds (work order, bid, timestamps, comments, photos, verification and review).',
    ],
  },
  liability: {
    heading: 'Limitation of platform liability',
    body: [
      'The platform is provided "as is" and "as available", for a self-hosted academic deployment, without warranties of any kind, including uptime, accuracy, or fitness for a particular purpose.',
      'To the maximum extent permitted by law, AgriBids and its operators are not liable for any indirect, incidental or consequential loss, or for any loss arising from the acts or omissions of any user, the quality or completion of any work, or any payment between users.',
      'Nothing in these terms excludes liability that cannot be excluded under applicable law.',
    ],
  },
  data: {
    heading: 'Your data',
    body: [
      'The platform stores the account details you provide, the work orders, bids, contracts, comments, photos, verifications and reviews you create, and a record of each Terms acceptance (version, time, IP address and browser).',
      'This information is visible only as needed to run the marketplace. For example, a Producer sees a Bidder\'s name and reputation on bids for the Producer\'s own orders, and Bidders never see each other\'s bid amounts. It is stored on the self-hosted server operated for this deployment.',
    ],
  },
  versioning: {
    heading: 'Changes to these terms',
    body: [
      'These terms are versioned. If they change, you will be asked to accept the new version before your next action that relies on them. Your acceptance of each version is recorded with a timestamp.',
    ],
  },
} satisfies Record<string, LegalSection>;

function numbered(sections: LegalSection[]): LegalSection[] {
  return sections.map((s, i) => ({ ...s, heading: `${i + 1}. ${s.heading.replace(/^\d+\.\s*/, '')}` }));
}

const producerTerms: LegalPolicy = {
  key: 'producer_terms',
  version: 'v1',
  title: 'Producer Terms & Conditions',
  effectiveDate: EFFECTIVE_DATE,
  summary: [
    'AgriBids only connects you with harvesting contractors. It is not a party to your agreement.',
    'You pay the Contractor directly, offline. The platform never handles money.',
    'Crop, weather and equipment risks are shared between you and the Contractor, never with AgriBids.',
    'Your verification (Done / Half Done / Not Done) and review are final and affect the Contractor\'s reputation, so be honest and fair.',
    'Disputes: comment thread → good-faith talks → local mediation → applicable law.',
  ],
  sections: numbered([
    commonSections.platformRole,
    {
      heading: 'Your obligations as a Producer',
      body: [
        'You confirm that you own or lawfully manage the land in each work order and are entitled to engage a contractor for it.',
        'Work orders must describe the crop, area, location, harvest window and access conditions accurately and honestly. Photos must be of the actual field or a clearly marked placeholder.',
        'You will give the Contractor reasonable access to the field during the agreed window.',
        'Accepting a bid is a commitment. Once accepted, the work order is assigned to that Contractor and the other bids are rejected.',
      ],
    },
    {
      heading: 'Verification and reviews are final',
      body: [
        'After the Contractor submits proof of completion, you verify the work as Done, Half Done or Not Done and leave a rating and review. If the Contractor never turns up, you may mark the contract Not Done (No-Show / Incomplete).',
        'Your verdict is final on the platform. There is no rework loop. It is recorded permanently and counts towards the Contractor\'s reputation. You must base it honestly on the actual work performed. Malicious, false or retaliatory reviews are prohibited.',
      ],
    },
    commonSections.aiAssist,
    commonSections.payment,
    commonSections.risk,
    commonSections.disputes,
    commonSections.liability,
    commonSections.data,
    commonSections.versioning,
  ]),
};

const bidderTerms: LegalPolicy = {
  key: 'bidder_terms',
  version: 'v1',
  title: 'Bidder / Contractor Terms & Conditions',
  effectiveDate: EFFECTIVE_DATE,
  summary: [
    'AgriBids only connects you with Producers. It is not a party to your agreement and does not guarantee work or payment.',
    'Bids are sealed and binding: if your bid is accepted, you become the Contractor and must do the job at that price.',
    'The Producer pays you directly, offline. The platform never handles money.',
    'Crop, weather and equipment risks are shared between you and the Producer, never with AgriBids.',
    'The Producer\'s verification and review are final and form your public reputation.',
    'Disputes: comment thread → good-faith talks → local mediation → applicable law.',
  ],
  sections: numbered([
    commonSections.platformRole,
    {
      heading: 'Bids are sealed and binding',
      body: [
        'Each bid is a firm offer to perform the work order at the stated amount in ₹ within the stated harvest window. Other Bidders cannot see your amount.',
        'You may place one bid per work order. You must have, or be able to arrange, suitable machinery, fuel and trained operators before bidding.',
        'If the Producer accepts your bid, you become the Contractor for that work order and are expected to complete it. Accepted status does not stop you from bidding on other open work orders, provided you can honour all your commitments.',
      ],
    },
    {
      heading: 'Your obligations as a Contractor',
      body: [
        'Perform the work with reasonable skill and care, safely, within the agreed window, and in compliance with applicable law (including road, machinery and labour rules).',
        'When finished, submit honest proof of completion (a note and photos of the actual field and work). Submitting false or misleading proof is prohibited.',
        'You are responsible for your machinery, operators, fuel, transport, insurance and any damage you cause.',
      ],
    },
    {
      heading: 'Verification, reviews and reputation',
      body: [
        'The Producer verifies your work as Done, Half Done or Not Done and leaves a rating and review. If you do not turn up or do not complete the work, the Producer may mark it Not Done (No-Show / Incomplete).',
        'The verdict is final on the platform. There is no rework loop. It forms part of your reputation, which Producers and the AI-assisted ranking may consider when choosing future bids.',
      ],
    },
    commonSections.aiAssist,
    commonSections.payment,
    commonSections.risk,
    commonSections.disputes,
    commonSections.liability,
    commonSections.data,
    commonSections.versioning,
  ]),
};

export const LEGAL_POLICIES: Record<PolicyKey, LegalPolicy> = {
  producer_terms: producerTerms,
  bidder_terms: bidderTerms,
};

/** Shown on every contract. It only restates the Terms above, so keep it in step with them. */
export const PLATFORM_LIABILITY_SUMMARY: LiabilitySummary = {
  heading: 'AgriBids is only an intermediary',
  points: [
    'This contract is a direct agreement between the Producer and the Contractor. AgriBids records it but is not a party to it, and does not guarantee the work or the payment.',
    'The Producer pays the Contractor directly, outside the platform. AgriBids never handles money.',
    'Crop, weather, equipment and safety risks rest with the two parties, never with AgriBids.',
    'If you disagree: use the comments on this page, then good-faith talks, then local mediation, then applicable law.',
  ],
};

export const CURRENT_TERMS_VERSIONS: TermsVersions = {
  producer_terms: producerTerms.version,
  bidder_terms: bidderTerms.version,
};

export function isPolicyKey(value: string): value is PolicyKey {
  return Object.prototype.hasOwnProperty.call(LEGAL_POLICIES, value);
}

/** The Terms a user accepts are always derived from their role, never chosen by the client. */
export function policyKeyForRole(role: UserRole): PolicyKey {
  return role === 'producer' ? 'producer_terms' : 'bidder_terms';
}
