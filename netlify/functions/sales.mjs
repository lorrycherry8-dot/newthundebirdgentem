import { getStore } from '@netlify/blobs';
import { randomUUID } from 'node:crypto';
import { verifyPassword } from './auth.mjs';

const STORE = 'simpliaxis-shared-v1';
const KEY = 'salesPersons';
const DEFAULT_NAMES = [
  { id: 1, name: 'Vidya', region: 'india' },
  { id: 2, name: 'Yash', region: 'india' },
  { id: 3, name: 'Sunil', region: 'india' },
  { id: 4, name: 'Abhishek', region: 'india' },
  { id: 5, name: 'Akhilesh', region: 'mea' },
  { id: 6, name: 'Sampoorna', region: 'usa' },
  { id: 7, name: 'Ahamed', region: 'usa' },
  { id: 8, name: 'Vaibhav', region: 'usa' },
  { id: 9, name: 'Debendra', region: 'usa' },
];
const VALID_REGIONS = new Set(['india', 'mea', 'europe', 'usa']);

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
async function isAdmin(request) { return verifyPassword(request, 'sales'); }
function store() { return getStore({ name: STORE, consistency: 'strong' }); }
async function getSavedList(db) {
  const value = await db.get(KEY, { type: 'json' });
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return parsed; } catch (_) {}
  }
  if (value !== null) throw new Error('Invalid saved sales data');
  // Defaults are installed only once in the site-wide database.
  await db.setJSON(KEY, DEFAULT_NAMES);
  return DEFAULT_NAMES;
}

export default async function handler(request) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (method === 'POST' && !(await isAdmin(request))) return json({ error: 'Incorrect Sales password' }, 401);
  try {
    const db = store();
    let salesPersons = await getSavedList(db);
    if (method === 'GET') return json({ salesPersons, updatedAt: null });
    const length = Number(request.headers.get('content-length'));
    if (length > 8000) return json({ error: 'Request is too large' }, 413);
    let body;
    try { body = await request.json(); } catch (_) { return json({ error: 'Invalid JSON' }, 400); }
    const action = body?.action;
    if (action === 'add') {
      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      const region = body.region;
      if (name.length < 2 || name.length > 90 || !/^[\p{L}\p{N} .'-]+$/u.test(name)) return json({ error: 'Enter a valid name (2–90 characters)' }, 400);
      if (!VALID_REGIONS.has(region)) return json({ error: 'Invalid region' }, 400);
      if (salesPersons.some(p => p.name.trim().toLocaleLowerCase('en') === name.toLocaleLowerCase('en') && p.region === region)) return json({ error: 'This salesperson is already assigned to this region. Choose a different region.' }, 409);
      if (salesPersons.length >= 500) return json({ error: 'Maximum 500 names' }, 400);
      salesPersons = [...salesPersons, { id: randomUUID(), name, region }];
    } else if (action === 'delete') {
      if (typeof body.id !== 'string' && typeof body.id !== 'number') return json({ error: 'Missing id' }, 400);
      const found = salesPersons.some(p => String(p.id) === String(body.id));
      if (!found) return json({ error: 'Sales person not found, please refresh' }, 404);
      salesPersons = salesPersons.filter(p => String(p.id) !== String(body.id));
    } else if (action === 'verify') {
      return json({ ok: true });
    } else {
      return json({ error: 'Unsupported action' }, 400);
    }
    await db.setJSON(KEY, salesPersons);
    return json({ salesPersons, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('sales endpoint error:', err);
    return json({ error: 'Shared sales storage error. Check Netlify Functions logs.' }, 500);
  }
}
