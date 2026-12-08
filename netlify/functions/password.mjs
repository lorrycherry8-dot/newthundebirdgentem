/**
 * POST /.netlify/functions/password
 * { role: "admin"|"sales", currentPassword, newPassword }
 * Admin verification is ALWAYS required. Changing Sales additionally requires
 * the current Sales password so each role remains independent.
 * Only salted hashes are persisted. No plaintext password is logged or saved.
 */
import { getCredentialStore, verifySecret, verifyPassword, validateNewPassword, hashPassword } from './auth.mjs';

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
export default async function handler(request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const contentLength = Number(request.headers.get('content-length'));
  if (contentLength > 4096) return json({ error: 'Request too large' }, 413);
  try {
    // No outsider who knows only the Sales password may change any password.
    if (!(await verifyPassword(request, 'admin'))) {
      return json({ error: 'Admin password is incorrect or no longer valid' }, 401);
    }
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: 'Request too large' }, 413);
    let payload;
    try { payload = JSON.parse(raw); } catch { return json({ error: 'Invalid request' }, 400); }
    const { role, currentPassword, newPassword } = payload || {};
    if (role !== 'admin' && role !== 'sales') return json({ error: 'Invalid role' }, 400);
    if (typeof currentPassword !== 'string' || currentPassword.length > 256) {
      return json({ error: 'Enter the current password' }, 400);
    }
    const validation = validateNewPassword(newPassword);
    if (validation) return json({ error: validation }, 400);

    const db = getCredentialStore();
    if (!(await verifySecret(currentPassword, role, db))) {
      return json({ error: `Current ${role === 'admin' ? 'Admin' : 'Sales'} password is incorrect` }, 401);
    }
    if (await verifySecret(newPassword, role, db)) {
      return json({ error: 'New password must be different from the current password' }, 400);
    }
    // Ensure Admin and Sales do not end up sharing the same password.
    const otherRole = role === 'admin' ? 'sales' : 'admin';
    if (await verifySecret(newPassword, otherRole, db)) {
      return json({ error: 'Admin and Sales passwords must be different' }, 400);
    }

    await db.set(`password-hash-${role}`, hashPassword(newPassword));
    return json({ ok: true, role, message: `${role === 'admin' ? 'Admin' : 'Sales'} password updated` });
  } catch (error) {
    console.error('Password update failed:', error?.message || 'Unknown storage error');
    return json({ error: 'Password storage is unavailable. Check Netlify Functions logs.' }, 500);
  }
}
