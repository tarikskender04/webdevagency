import type { APIRoute } from 'astro';
import { RESEND_API_KEY } from 'astro:env/server';
import { env } from 'cloudflare:workers';
import { feedbackEmail, parseFeedback } from '../../lib/lupo-feedback';

export const prerender = false;

const maximumBodySize = 24_000;
/** Feedback emails per day. Anyone can post here, and project briefs share the same Resend allowance (100 a day on its
 *  free plan), so feedback can't use it all up. Over the limit, Lupo offers to send the message as an email instead. */
const dailyLimit = 40;

function reply(status: number, error?: string): Response {
  return Response.json(error ? { error } : { ok: true }, { status, headers: { 'cache-control': 'no-store' } });
}

/** Feedback from Lupo's Send Feedback window. The message goes to the studio inbox through Resend; D1 keeps only the
 *  rating, the version and the time. */
export const POST: APIRoute = async ({ request, url }) => {
  // Lupo is an app and sends no Origin; another website's page would.
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return reply(403, 'forbidden');
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, 'unsupported');
  const raw = await request.text();
  if (raw.length > maximumBodySize) return reply(413, 'too-large');
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return reply(400, 'invalid'); }
  const feedback = parseFeedback(body);
  if (!feedback) return reply(400, 'invalid');
  if (!RESEND_API_KEY) return reply(503, 'unavailable');

  const database = env.DB;
  if (!database) return reply(503, 'unavailable');
  // Without the count there is no limit, so a database problem stops feedback rather than the briefs.
  try {
    const row = await database.prepare("SELECT COUNT(*) AS today FROM lupo_feedback WHERE received_at >= strftime('%Y-%m-%d', 'now')").first<{ today: number }>();
    if (!row) throw new Error('No count');
    if (row.today >= dailyLimit) return reply(429, 'busy');
  } catch (error) {
    console.error('Lupo feedback count unavailable', error);
    return reply(503, 'unavailable');
  }

  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': `lupo-feedback-${feedback.id}` },
    body: JSON.stringify(feedbackEmail(feedback)),
  }).catch(() => null);
  if (!sent?.ok) {
    console.error('Lupo feedback delivery failed', sent?.status ?? 'network error');
    return reply(502, 'delivery');
  }
  try {
    await database.prepare('INSERT OR IGNORE INTO lupo_feedback (id, rating, version) VALUES (?, ?, ?)').bind(feedback.id, feedback.rating, feedback.version).run();
  } catch (error) {
    // The message arrived, which is what the sender cares about.
    console.error('Lupo rating not recorded', error);
  }
  return reply(200);
};

export const ALL: APIRoute = () => new Response(null, { status: 405, headers: { allow: 'POST' } });
