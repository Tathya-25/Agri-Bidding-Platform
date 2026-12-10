// Values used by both the server's validation and the client's forms.

import type { VerificationOutcome } from './types.ts';

export const CROP_TYPES = [
  'Wheat', 'Paddy', 'Maize', 'Mustard', 'Cotton', 'Sugarcane', 'Soybean', 'Bajra', 'Gram', 'Groundnut',
] as const;

/** States and union territories, for the location picker. */
export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const;

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Proof photos per completion submission: at least one, at most this many. */
export const MAX_PROOF_PHOTOS = 5;
export const MAX_PROOF_NOTE_LENGTH = 1000;
export const MAX_REVIEW_LENGTH = 1000;
export const MAX_COMMENT_LENGTH = 2000;

export const OUTCOME_LABELS: Record<VerificationOutcome, string> = { done: 'Done', half_done: 'Half Done', not_done: 'Not Done' };

/** ₹10 crore: far above any real job, so it only catches typing mistakes. */
export const MAX_BID_INR = 100_000_000;
export const MAX_AREA_ACRES = 10_000;
/** Bidding may stay open for at most this long. */
export const MAX_BIDDING_DAYS = 90;

/** Points each part of a bid's AI Assist score can earn, 100 in all. */
export const RANKING_WEIGHTS = { price: 45, completion: 25, rating: 20, experience: 10 } as const;
