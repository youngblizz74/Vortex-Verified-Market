import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkServerHealthOnce,
  isStaticHostingWithoutApi,
  wakeServerWithRetry,
} from './serverWake.ts';

test('isStaticHostingWithoutApi detects static hosts and ignores live server hosts', () => {
  assert.equal(isStaticHostingWithoutApi('example.github.io'), true);
  assert.equal(isStaticHostingWithoutApi('demo.pages.dev'), true);
  assert.equal(isStaticHostingWithoutApi('demo.netlify.app'), true);
  assert.equal(isStaticHostingWithoutApi('vortex-premium-market.onrender.com'), false);
  assert.equal(isStaticHostingWithoutApi('localhost'), false);
});

test('checkServerHealthOnce validates HTTP status and JSON health payload', async () => {
  const okSnap = await checkServerHealthOnce({
    hostname: 'vortex.onrender.com',
    isOnline: () => true,
    fetchImpl: async () =>
      new Response(JSON.stringify({ status: 'ok', persistenceMode: 'firestore' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(okSnap.ok, true);
  assert.equal(okSnap.state, 'awake');
  assert.equal(okSnap.persistenceMode, 'firestore');
  assert.equal(okSnap.statusCode, 200);

  const htmlSnap = await checkServerHealthOnce({
    hostname: 'vortex.onrender.com',
    isOnline: () => true,
    fetchImpl: async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
  });
  assert.equal(htmlSnap.ok, false);
  assert.equal(htmlSnap.state, 'error');
});

test('wakeServerWithRetry recovers after cold-start failures', async () => {
  let calls = 0;
  const result = await wakeServerWithRetry({
    hostname: 'vortex.onrender.com',
    maxAttempts: 4,
    retryDelayMs: 1,
    isOnline: () => true,
    fetchImpl: async () => {
      calls += 1;
      if (calls < 3) {
        return new Response('Service waking up', { status: 503 });
      }
      return new Response(JSON.stringify({ status: 'ok', persistenceMode: 'firestore' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(calls, 3);
  assert.equal(result.ok, true);
  assert.equal(result.state, 'awake');
  assert.equal(result.attempts, 3);
});

test('checkServerHealthOnce short-circuits offline and static hosting', async () => {
  const offline = await checkServerHealthOnce({
    hostname: 'vortex.onrender.com',
    isOnline: () => false,
    fetchImpl: async () => {
      throw new Error('should not fetch');
    },
  });
  assert.equal(offline.state, 'offline');
  assert.equal(offline.ok, false);

  const staticHost = await checkServerHealthOnce({
    hostname: 'youngblizz.github.io',
    isOnline: () => true,
    fetchImpl: async () => {
      throw new Error('should not fetch');
    },
  });
  assert.equal(staticHost.state, 'static');
  assert.equal(staticHost.ok, false);
});
