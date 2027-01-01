import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProvisionalUserProfile } from './authProfile';

test('buildProvisionalUserProfile populates safe defaults immediately', () => {
  const profile = buildProvisionalUserProfile({
    uid: 'user-123',
    email: 'youngblizz74@gmail.com',
    displayName: 'Young Blizz',
    photoURL: 'https://example.com/avatar.png',
    emailVerified: true,
  });

  assert.equal(profile.uid, 'user-123');
  assert.equal(profile.email, 'youngblizz74@gmail.com');
  assert.equal(profile.displayName, 'Young Blizz');
  assert.equal(profile.photoURL, 'https://example.com/avatar.png');
  assert.equal(profile.role, 'user');
  assert.equal(profile.emailVerified, true);
  assert.ok(profile.username.length >= 2);
});

test('buildProvisionalUserProfile honors displayNameOverride and strips unsafe photo URLs', () => {
  const profile = buildProvisionalUserProfile(
    {
      uid: 'user-456',
      email: 'juma@example.com',
      displayName: null,
      photoURL: 'javascript:alert(1)',
      emailVerified: false,
    },
    'Juma Hamisi'
  );

  assert.equal(profile.displayName, 'Juma Hamisi');
  assert.equal(profile.photoURL, '');
  assert.equal(profile.role, 'user');
});
