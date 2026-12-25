import { site } from '../config/site';
import { emailPattern } from './enquiry';

/** What Lupo's Send Feedback window posts to /lupo/feedback/. Installed copies send this shape, so it only grows
 *  (docs/lupo-releases.md). */
export interface LupoFeedback {
  id: string;
  /** 1 to 5; null when the sender only wrote something. */
  rating: number | null;
  message: string;
  /** Empty unless the sender wants a reply. */
  email: string;
  /** Whether the message may be quoted on the website, without a name. */
  quotable: boolean;
  version: string;
  system: string;
}

export const feedbackLimits = { message: 4000, email: 254 } as const;

const idPattern = /^[0-9a-f-]{36}$/i;
const versionPattern = /^\d{1,4}(\.\d{1,4}){0,3}$/;
// Line breaks and tabs are part of a message; other control characters aren't.
const controlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f]+/g;

/** Validates an untrusted request body. Returns null unless every field is well formed and there is a rating or a message. */
export function parseFeedback(body: unknown): LupoFeedback | null {
  if (!body || typeof body !== 'object') return null;
  const { id, rating = null, message = '', email = '', quotable = false, version, system } = body as Record<string, unknown>;
  if (typeof id !== 'string' || !idPattern.test(id)) return null;
  if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 5)) return null;
  if (typeof message !== 'string' || typeof email !== 'string' || typeof quotable !== 'boolean') return null;
  if (typeof version !== 'string' || !versionPattern.test(version) || typeof system !== 'string' || !versionPattern.test(system)) return null;
  const text = message.replace(/\r\n?/g, '\n').replace(controlCharacters, ' ').trim();
  const address = email.trim();
  if (text.length > feedbackLimits.message || address.length > feedbackLimits.email) return null;
  if (address && !emailPattern.test(address)) return null;
  if (rating === null && !text) return null;
  return { id: id.toLowerCase(), rating: rating as number | null, message: text, email: address, quotable, version, system };
}

/** The email to our inbox, as Resend's API takes it. */
export function feedbackEmail(feedback: LupoFeedback) {
  const stars = feedback.rating === null ? 'no rating' : '★'.repeat(feedback.rating) + '☆'.repeat(5 - feedback.rating);
  const facts = [
    `Rating: ${feedback.rating === null ? 'none' : `${feedback.rating} of 5`}`,
    `Lupo ${feedback.version} on macOS ${feedback.system}`,
    `May be quoted on the website: ${feedback.quotable ? 'yes, without a name' : 'no'}`,
    feedback.email ? `Reply to this email to answer ${feedback.email}.` : 'No email given, so there is no one to reply to.',
  ];
  return {
    from: site.enquiry.from,
    to: [site.email],
    ...(feedback.email ? { reply_to: feedback.email } : {}),
    subject: `Lupo feedback: ${stars} · ${feedback.version}`,
    text: `${feedback.message || '(No message.)'}\n\n--\n${facts.join('\n')}\n`,
  };
}
