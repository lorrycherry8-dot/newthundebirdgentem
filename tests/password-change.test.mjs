import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const folder = path.dirname(fileURLToPath(import.meta.url));
const originalAuth = await fs.readFile(path.join(folder, '../netlify/functions/auth.mjs'), 'utf8');
const originalPassword = await fs.readFile(path.join(folder, '../netlify/functions/password.mjs'), 'utf8');
const originalData = await fs.readFile(path.join(folder, '../netlify/functions/data.mjs'), 'utf8');
const originalSales = await fs.readFile(path.join(folder, '../netlify/functions/sales.mjs'), 'utf8');
const blobStores = new Map();
function mockStore({name, consistency}) {
  assert.equal(consistency, 'strong');
  if (!blobStores.has(name)) blobStores.set(name, new Map());
  const contents = blobStores.get(name);
  return {
    async get(key, opts) {
      if (!contents.has(key)) return null;
      const value = contents.get(key);
      return opts?.type === 'json' ? JSON.parse(value) : value;
    },
    async set(key, value) { contents.set(key, value); },
    async setJSON(key, value) { contents.set(key, JSON.stringify(value)); },
  };
}
globalThis.__passwordTestGetStore = mockStore;
function codedHash(value, salt) { return `${salt}:${scryptSync(value,salt,64).toString('hex')}`; }
const oldAdmin = 'old-Admin-Password-2026-xy';
const oldSales = 'old-Sales-Password-2026-xy';
const newAdmin = 'new-Admin-Password-2027-xy';
const newSales = 'new-Sales-Password-2027-xy';
const hashA = codedHash(oldAdmin, '0'.repeat(48));
const hashS = codedHash(oldSales, '1'.repeat(48));
function importDataUrl(code) { return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64'); }
const authCode = originalAuth
  .replace("import { getStore } from '@netlify/blobs';", 'const getStore = globalThis.__passwordTestGetStore;')
  .replace(/admin: "[a-f0-9:]+"/, `admin: "${hashA}"`)
  .replace(/sales: "[a-f0-9:]+"/, `sales: "${hashS}"`);
const authUrl = importDataUrl(authCode);
const password = (await import(importDataUrl(originalPassword.replace("from './auth.mjs'", `from '${authUrl}'`)))).default;
const data = (await import(importDataUrl(originalData
  .replace("import { getStore } from '@netlify/blobs';", 'const getStore = globalThis.__passwordTestGetStore;')
  .replace("from './auth.mjs'", `from '${authUrl}'`)))).default;
const sales = (await import(importDataUrl(originalSales
  .replace("import { getStore } from '@netlify/blobs';", 'const getStore = globalThis.__passwordTestGetStore;')
  .replace("from './auth.mjs'", `from '${authUrl}'`)))).default;
const passwordUrl = 'https://example.netlify.app/.netlify/functions/password';
const dataVerify = 'https://example.netlify.app/.netlify/functions/data?action=verify';
const salesUrl = 'https://example.netlify.app/.netlify/functions/sales';
function change(role, adminHeader, currentPassword, newPassword) {
  return password(new Request(passwordUrl, {
    method:'POST', headers:{'content-type':'application/json', 'x-admin-password':adminHeader},
    body:JSON.stringify({role,currentPassword,newPassword}),
  }));
}
function adminLogin(pass) { return data(new Request(dataVerify, {method:'POST', headers:{'x-admin-password':pass}})); }
function salesLogin(pass) { return sales(new Request(salesUrl, {method:'POST', headers:{'x-admin-password':pass,'content-type':'application/json'}, body:'{"action":"verify"}'})); }

test('original separate roles authenticate before password changes', async () => {
  assert.equal((await adminLogin(oldAdmin)).status,200);
  assert.equal((await salesLogin(oldSales)).status,200);
  assert.equal((await salesLogin(oldAdmin)).status,401);
  assert.equal((await adminLogin(oldSales)).status,401);
});
test('Admin password change requires correct current Admin password, strong distinct new password', async () => {
  assert.equal((await change('admin',oldSales,oldAdmin,newAdmin)).status,401);
  assert.equal((await change('admin',oldAdmin,oldSales,newAdmin)).status,401);
  assert.equal((await change('admin',oldAdmin,oldAdmin,'abc')).status,400);
  assert.equal((await change('admin',oldAdmin,oldAdmin,oldSales)).status,400);
  assert.equal((await change('admin',oldAdmin,oldAdmin,oldAdmin)).status,400);
  assert.equal((await change('admin',oldAdmin,oldAdmin,newAdmin)).status,200);
  assert.equal((await adminLogin(oldAdmin)).status,401);
  assert.equal((await adminLogin(newAdmin)).status,200);
  assert.equal((await salesLogin(oldSales)).status,200);
  assert.match(blobStores.get('simpliaxis-auth-v1').get('password-hash-admin'), /^[a-f0-9]{48}:[a-f0-9]{128}$/);
  assert.equal(blobStores.get('simpliaxis-auth-v1').get('password-hash-admin').includes(newAdmin),false);
});
test('Sales password change requires Admin authority AND the current Sales password', async () => {
  assert.equal((await change('sales',oldAdmin,oldSales,newSales)).status,401);
  assert.equal((await change('sales',newAdmin,'wrong-current-password',newSales)).status,401);
  assert.equal((await change('sales',newAdmin,oldSales,newAdmin)).status,400);
  assert.equal((await change('sales',newAdmin,oldSales,newSales)).status,200);
  assert.equal((await salesLogin(oldSales)).status,401);
  assert.equal((await salesLogin(newSales)).status,200);
  assert.equal((await adminLogin(newAdmin)).status,200);
  assert.equal((await salesLogin(newAdmin)).status,401);
});
test('changed hashes survive independent handler imports and cannot be read by public data API', async () => {
  const separateAuth = await import(authUrl + '#second-module');
  assert.equal(await separateAuth.verifySecret(oldAdmin,'admin'),false);
  assert.equal(await separateAuth.verifySecret(newAdmin,'admin'),true);
  assert.equal(await separateAuth.verifySecret(oldSales,'sales'),false);
  assert.equal(await separateAuth.verifySecret(newSales,'sales'),true);
  assert.equal((await data(new Request('https://example.netlify.app/.netlify/functions/data?key=password-hash-admin'))).status,400);
  assert.equal((await password(new Request(passwordUrl))).status,405);
});
test('missing or malformed stored hashes fail closed rather than re-enable old code passwords', async () => {
  const store = blobStores.get('simpliaxis-auth-v1');
  const previous = store.get('password-hash-admin');
  store.set('password-hash-admin','malformed');
  await assert.rejects(adminLogin(oldAdmin), /Stored password hash invalid/);
  await assert.rejects(adminLogin(newAdmin), /Stored password hash invalid/);
  store.set('password-hash-admin', previous);
  assert.equal((await adminLogin(newAdmin)).status,200);
});


test('8-character custom passwords are accepted for both roles, but 7 characters are rejected', async () => {
  const shortAdmin = 'Abcd1234';
  const shortSales = 'Sales123';
  assert.equal((await change('admin',newAdmin,newAdmin,'Abc1234')).status,400);
  assert.equal((await change('admin',newAdmin,newAdmin,'NoDigits')).status,400);
  assert.equal((await change('admin',newAdmin,newAdmin,shortAdmin)).status,200);
  assert.equal((await adminLogin(shortAdmin)).status,200);
  assert.equal((await adminLogin(newAdmin)).status,401);
  assert.equal((await change('sales',shortAdmin,newSales,'Abc1234')).status,400);
  assert.equal((await change('sales',shortAdmin,newSales,shortSales)).status,200);
  assert.equal((await salesLogin(shortSales)).status,200);
  assert.equal((await salesLogin(newSales)).status,401);
  assert.equal((await adminLogin(shortSales)).status,401);
  assert.equal((await salesLogin(shortAdmin)).status,401);
});
