/**
 * Server-side role authentication and persisted password rotations.
 * The original code-based scrypt hashes are INITIAL DEFAULTS only.
 * When a role's password is changed, its replacement hash is stored in
 * a STRONG consistency site-wide Netlify Blobs store. This survives deploys
 * on the same Netlify site and immediately overrides the initial hash.
 *
 * Do not add plaintext credentials to this module, index.html, or Git.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const INITIAL_HASHES = Object.freeze({
  admin: "da4baa1e3d0e69033f5ca1da28122612dc9d9e6d9bf3f1cf:61c9e79d2829b6b937243690dd265b955761eb5045915f97d0e8faf738ecc3659d3915d9d7711e9a21374088c7e48817325c271364698ee7d54c2cc90efaf53b",
  sales: "a3c4f026601291b852252ee8550136de3642aa3300f34bdb:b3987196ce5ff4e5d1e1b02cf4d94c5383623e63dc844a32019751388f7a0f55a95fbf921cd77cef1a54fa8fbddf532766a5340cde9b412770d239db98c3b58b"
});
const VALID_ROLES = new Set(['admin', 'sales']);
const STORE_NAME = 'simpliaxis-auth-v1';
export function getCredentialStore() {
  return getStore({ name: STORE_NAME, consistency: 'strong' });
}
function roleKey(role) {
  if (!VALID_ROLES.has(role)) throw new Error('Unknown role');
  return `password-hash-${role}`;
}
export async function getPasswordRecord(role, db = getCredentialStore()) {
  const saved = await db.get(roleKey(role));
  if (saved === null) return INITIAL_HASHES[role];
  // Reject corrupt records instead of silently falling back to an old password.
  if (typeof saved !== 'string' || !/^[a-f0-9]{48}:[a-f0-9]{128}$/.test(saved)) {
    throw new Error('Stored password hash invalid');
  }
  return saved;
}
export function verifyHash(password, record) {
  if (typeof password !== 'string' || password.length < 1 || password.length > 256 || typeof record !== 'string') return false;
  const [salt, encoded] = record.split(':');
  if (!/^[a-f0-9]{48}$/.test(salt || '') || !/^[a-f0-9]{128}$/.test(encoded || '')) return false;
  try {
    const expected = Buffer.from(encoded, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    return timingSafeEqual(expected, actual);
  } catch { return false; }
}
export async function verifySecret(password, role, db = getCredentialStore()) {
  const record = await getPasswordRecord(role, db);
  return verifyHash(password, record);
}
export async function verifyPassword(request, role) {
  const password = request.headers.get('x-admin-password') || '';
  if (password.length < 8 || password.length > 256) return false;
  return verifySecret(password, role);
}
export function validateNewPassword(newPassword) {
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    return 'Use a password between 8 and 128 characters';
  }
  if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    return 'Password must include at least one letter and one number';
  }
  return null;
}
export function hashPassword(password) {
  const salt = randomBytes(24).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
