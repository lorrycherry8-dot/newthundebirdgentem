import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const folder = path.dirname(fileURLToPath(import.meta.url));
const blobs = new Map();
const stores = {
  getStore({name, consistency}) {
    assert.equal(name, 'simpliaxis-shared-v1');
    assert.equal(consistency, 'strong');
    return {
      async get(k, opts) {
        const value = blobs.get(k);
        if (value === undefined) return null;
        return opts?.type === 'json' ? JSON.parse(value) : value;
      },
      async set(k, v) { blobs.set(k, v); },
      async setJSON(k, v) { blobs.set(k, JSON.stringify(v)); }
    };
  }
};
globalThis.__mockStore = stores.getStore;
async function importHandler(filename) {
  const src = await fs.readFile(path.join(folder, '../netlify/functions', filename), 'utf8');
  const patched = src.replace("import { getStore } from '@netlify/blobs';", 'const getStore = globalThis.__mockStore;').replace("import { verifyPassword } from './auth.mjs';", "const verifyPassword = (req, role) => req.headers.get('x-admin-password') === (role === 'admin' ? 'admin-test-secret' : 'sales-test-secret');");
  return (await import('data:text/javascript;base64,'+Buffer.from(patched).toString('base64'))).default;
}
const sales = await importHandler('sales.mjs');
const data = await importHandler('data.mjs');
const url = 'https://example.netlify.app/.netlify/functions/sales';
const request = (method, payload, pw) => new Request(url, {
  method,
  headers: {'content-type':'application/json', ...(pw ? {'x-admin-password':pw} : {})},
  ...(payload ? {body: JSON.stringify(payload)} : {})
});

test('all visitors see the same initial list, including persisted changes', async () => {
  let r = await sales(request('GET'));
  assert.equal(r.status, 200);
  let j = await r.json();
  assert.equal(j.salesPersons.length, 9);
  assert.deepEqual(JSON.parse(blobs.get('salesPersons')), j.salesPersons);
  r = await sales(request('POST',{action:'add',name:'Nisha',region:'mea'},'sales-test-secret'));
  assert.equal(r.status, 200);
  j = await r.json();
  assert.equal(j.salesPersons.length, 10);
  const nisha = j.salesPersons.find(p=>p.name==='Nisha');
  assert.equal(nisha.region, 'mea');
  assert.match(nisha.id, /^[\da-f-]{36}$/);
  // Represents another visitor with no knowledge of the editing browser.
  const another = await (await sales(request('GET'))).json();
  assert.ok(another.salesPersons.some(p=>p.id===nisha.id));
  r = await sales(request('POST',{action:'delete',id:nisha.id},'sales-test-secret'));
  assert.equal(r.status, 200);
  const later = await (await sales(request('GET'))).json();
  assert.equal(later.salesPersons.some(p=>p.id===nisha.id), false);
});

test('read is public, but unauthorized edits rejected', async () => {
  assert.equal((await sales(request('POST',{action:'add',name:'Mallory',region:'india'}))).status, 401);
  assert.equal((await sales(request('POST',{action:'delete',id:1},'wrong'))).status, 401);
  const current = await (await sales(request('GET'))).json();
  assert.equal(current.salesPersons.some(p=>p.name==='Mallory'),false);
  assert.equal(current.salesPersons.some(p=>p.name==='Vidya'),true);
});

test('validation checks region, name, duplicate', async () => {
  assert.equal((await sales(request('POST',{action:'add',name:'x',region:'india'},'sales-test-secret'))).status,400);
  assert.equal((await sales(request('POST',{action:'add',name:'New Name',region:'mars'},'sales-test-secret'))).status,400);
  assert.equal((await sales(request('POST',{action:'add',name:'VIDYA',region:'india'},'sales-test-secret'))).status,409);
});

test('same salesperson may be independently assigned to India/APAC, MEA/Europe and USA', async () => {
  const ids = [];
  for (const region of ['india', 'mea', 'europe', 'usa']) {
    const r = await sales(request('POST', {action:'add', name:'Ajay', region}, 'sales-test-secret'));
    assert.equal(r.status, 200);
    const matching = (await r.json()).salesPersons.filter(p => p.name === 'Ajay');
    assert.equal(matching.length, ids.length + 1);
    ids.push(matching.find(p => p.region === region).id);
  }
  assert.equal(new Set(ids).size, 4);
  // Case-insensitive identical name in the SAME region must still be rejected.
  assert.equal((await sales(request('POST', {action:'add', name:'AJAY', region:'mea'}, 'sales-test-secret'))).status, 409);
  // Deleting one region assignment leaves the other regions in place.
  assert.equal((await sales(request('POST', {action:'delete', id:ids[1]}, 'sales-test-secret'))).status, 200);
  const remaining = (await (await sales(request('GET'))).json()).salesPersons.filter(p => p.name === 'Ajay');
  assert.deepEqual(remaining.map(p => p.region).sort(), ['europe', 'india', 'usa']);
  for (const p of remaining) {
    assert.equal((await sales(request('POST', {action:'delete', id:p.id}, 'sales-test-secret'))).status, 200);
  }
});

test('deleted last name never resurrects when list becomes empty', async () => {
  for (const p of (await (await sales(request('GET'))).json()).salesPersons) {
    const out = await sales(request('POST',{action:'delete',id:p.id},'sales-test-secret'));
    assert.equal(out.status, 200);
  }
  assert.deepEqual((await (await sales(request('GET'))).json()).salesPersons, []);
  assert.deepEqual(JSON.parse(blobs.get('salesPersons')), []);
});

test('shared generic course endpoint is read-only publicly and rejects arbitrary keys', async () => {
  const u = 'https://example.netlify.app/.netlify/functions/data?key=courses';
  assert.equal((await data(new Request(u))).status,200);
  assert.equal(await (await data(new Request(u))).text(),'null');
  assert.equal((await data(new Request(u, {method:'POST',body:'["PMP"]'}))).status,401);
  assert.equal((await data(new Request(u, {method:'POST',body:'["PMP"]',headers:{'x-admin-password':'admin-test-secret'}}))).status,200);
  assert.equal(await (await data(new Request(u))).text(),'["PMP"]');
  assert.equal((await data(new Request('https://example.netlify.app/.netlify/functions/data?key=salesPersons'))).status,400);
});


test('ADMIN and SALES passwords are independent and verified on the backend', async () => {
  const salesUrl = 'https://example.netlify.app/.netlify/functions/sales';
  const dataUrl = 'https://example.netlify.app/.netlify/functions/data?key=courses';
  const verifyUrl = 'https://example.netlify.app/.netlify/functions/data?action=verify';
  const req = (u, method, password, body) => new Request(u, {
    method, headers: { 'x-admin-password': password, 'content-type': 'application/json' },
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  // The sales password can edit Sales Persons, not Courses or the Admin panel.
  assert.equal((await sales(req(salesUrl, 'POST', 'sales-test-secret', {action:'verify'}))).status, 200);
  assert.equal((await data(req(verifyUrl, 'POST', 'sales-test-secret'))).status, 401);
  assert.equal((await data(req(dataUrl, 'POST', 'sales-test-secret', ['PMP']))).status, 401);
  // The admin password can enter Admin and edit Courses, but not edit Sales Persons.
  assert.equal((await data(req(verifyUrl, 'POST', 'admin-test-secret'))).status, 200);
  assert.equal((await sales(req(salesUrl, 'POST', 'admin-test-secret', {action:'verify'}))).status, 401);
  assert.equal((await sales(req(salesUrl, 'POST', 'admin-test-secret', {action:'add',name:'Unauthorized',region:'india'}))).status, 401);
  assert.equal((await data(req(dataUrl, 'POST', 'admin-test-secret', ['PMP','SSM']))).status, 200);
  assert.equal((await data(new Request(dataUrl))).status, 200);
  assert.equal((await data(new Request(verifyUrl))).status, 400);
});

test('blank and missing passwords are denied for both roles', async () => {
  assert.equal((await data(new Request('https://example.netlify.app/.netlify/functions/data?action=verify', {method:'POST'}))).status,401);
  assert.equal((await sales(request('POST',{action:'verify'}))).status,401);
});
