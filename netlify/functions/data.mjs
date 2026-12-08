import { getStore } from '@netlify/blobs';
import { verifyPassword } from './auth.mjs';

const ALLOWED_READ = new Set(['courses', 'courseCatalogVersion', 'simpliaxisCombos', 'simpliaxisLastSync']);
const ALLOWED_WRITE = new Set(['courses']); // Other data is not writable from visitors.

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
async function authorized(req) { return verifyPassword(req, 'admin'); }
export default async function handler(req) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key');
  // Admin-only verification for the Admin panel (does not write to storage).
  if (req.method === 'POST' && searchParams.get('action') === 'verify') {
    if (!(await authorized(req))) return json({ error: 'Incorrect Admin password' }, 401);
    return json({ ok: true });
  }
  const db = getStore({ name: 'simpliaxis-shared-v1', consistency: 'strong' });
  if (!key || !ALLOWED_READ.has(key)) return json({ error: 'Invalid key' }, 400);
  try {
    if (req.method === 'GET') {
      const value = await db.get(key);
      return new Response(value === null ? 'null' : value, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
    if (req.method === 'POST') {
      if (!ALLOWED_WRITE.has(key)) return json({ error: 'This key is read-only' }, 403);
      if (!(await authorized(req))) return json({ error: 'Incorrect Admin password' }, 401);
      const body = await req.text();
      if (body.length > 300_000) return json({ error: 'Course list too large' }, 413);
      let parsed;
      try { parsed = JSON.parse(body); } catch (_) { return json({ error: 'Invalid JSON' }, 400); }
      if (!Array.isArray(parsed) || parsed.some(x => typeof x !== 'string' || x.length > 350)) return json({ error: 'Invalid course list' }, 400);
      await db.set(key, JSON.stringify(parsed));
      return json({ ok: true });
    }
    return json({ error: 'Method not allowed' }, 405);
  } catch (e) {
    console.error('data endpoint error:', e);
    return json({ error: 'Shared storage is unavailable. Check Netlify Functions logs.' }, 500);
  }
}
