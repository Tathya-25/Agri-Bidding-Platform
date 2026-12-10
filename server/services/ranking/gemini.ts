// Optional Gemini opinion on a ranking, called from the server only. It can advise,
// but never changes a score or the order, and any failure just means "no opinion".

import { z } from 'zod';
import type { ReputationSummary, ScoreBreakdown } from '../../../shared/types.ts';

export const GEMINI_TIMEOUT_MS = 8_000;

export interface GeminiRequest {
  system: string;
  prompt: string;
  /** JSON Schema the reply must follow. */
  schema: unknown;
}

/** What the ranking needs from Gemini. Tests pass a fake one. */
export interface GeminiBackend {
  model: string;
  timeoutMs?: number;
  /** Resolves to the reply's raw text. */
  generate: (request: GeminiRequest, signal: AbortSignal) => Promise<string | undefined>;
}

export function createGeminiBackend(apiKey: string, model: string): GeminiBackend {
  return {
    model,
    generate: async ({ system, prompt, schema }, signal) => {
      // Imported on first use, so a laptop without a key never loads the SDK.
      const { GoogleGenAI } = await import('@google/genai');
      const response = await new GoogleGenAI({ apiKey }).models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          abortSignal: signal,
        },
      });
      return response.text;
    },
  };
}

export interface BidForGemini {
  bidId: string;
  /** Never sent: used only to put the name back into the reply. */
  bidderName: string;
  amountInr: number;
  reputation: ReputationSummary;
  score: number;
  breakdown: ScoreBreakdown;
}

export interface GeminiAdvice {
  recommendedBidId: string;
  summary: string;
  rationales: Map<string, string>;
}

/** 0 → "Bidder A", 25 → "Bidder Z", 26 → "Bidder AA". */
export function labelFor(index: number): string {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return `Bidder ${letters}`;
}

const SYSTEM = `You help a farmer in India choose a contractor to harvest a field, from sealed bids.
For each bid you get the price in rupees, the bidder's record of past jobs (done, half done, not done), their star rating (1-5, or null if unrated) and a score out of 100 with its parts (price out of 45, completion out of 25, rating out of 20, experience out of 10).
Recommend one bid. Normally that is the highest score; choose another only for a clear reason in the data, and say what it is.
Write short, simple English for someone who is not technical. In "summary", use 2 or 3 sentences to recommend a bid and explain the trade-off. In each bid's "rationale", use 1 or 2 sentences.
Use only the data given and invent nothing. Always write a bidder's full label, such as "Bidder A", and never shorten or combine labels.`;

/**
 * Only numbers leave the laptop. Names and contact details are private, and free text
 * (a bidder's note, the order's description) could also carry instructions to the model.
 */
export function buildRequest(bids: BidForGemini[]): GeminiRequest {
  const features = bids.map((bid, i) => ({
    label: labelFor(i),
    priceInr: bid.amountInr,
    pastJobs: { done: bid.reputation.done, halfDone: bid.reputation.halfDone, notDone: bid.reputation.notDone },
    averageRating: bid.reputation.avgRating,
    reviewCount: bid.reputation.reviewCount,
    score: bid.score,
    scoreParts: {
      price: bid.breakdown.price,
      completion: bid.breakdown.completion,
      rating: bid.breakdown.rating,
      experience: bid.breakdown.experience,
    },
  }));
  const schema = z.toJSONSchema(replySchema(features.map((f) => f.label)));
  delete schema.$schema;
  return { system: SYSTEM, prompt: JSON.stringify({ bids: features }), schema };
}

function replySchema(labels: string[]) {
  const label = z.enum(labels as [string, ...string[]]);
  return z.object({
    recommendedLabel: label,
    summary: z.string(),
    bids: z.array(z.object({ label, rationale: z.string() })),
  });
}

/** Throws unless the reply is complete: a real recommendation, and a reason for every bid. */
export function parseReply(text: string | undefined, bids: BidForGemini[]): GeminiAdvice {
  const labels = bids.map((_, i) => labelFor(i));
  const reply = replySchema(labels).parse(JSON.parse(text ?? ''));
  const bidOf = new Map(labels.map((label, i) => [label, bids[i]]));
  const withNames = (s: string) => s.trim().replace(/\bBidder [A-Z]{1,2}\b/g, (label) => bidOf.get(label)?.bidderName ?? label);

  const rationales = new Map(reply.bids.map((b) => [bidOf.get(b.label)!.bidId, withNames(b.rationale)]));
  const summary = withNames(reply.summary);
  if (!summary || rationales.size !== bids.length || [...rationales.values()].includes('')) {
    throw new Error('incomplete reply');
  }
  return { recommendedBidId: bidOf.get(reply.recommendedLabel)!.bidId, summary, rationales };
}

/** Gemini's advice, or null if it is slow, unreachable or makes no sense. Never throws. */
export async function askGemini(backend: GeminiBackend, bids: BidForGemini[]): Promise<GeminiAdvice | null> {
  const timeoutMs = backend.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    // Raced as well as aborted, so that the limit holds even if the SDK is slow to react to the signal.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`no reply within ${timeoutMs} ms`));
        abort.abort();
      }, timeoutMs);
    });
    const text = await Promise.race([backend.generate(buildRequest(bids), abort.signal), timeout]);
    return parseReply(text, bids);
  } catch (err) {
    const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.warn(`[ai] Gemini unavailable, using offline scoring. ${reason.slice(0, 300)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
