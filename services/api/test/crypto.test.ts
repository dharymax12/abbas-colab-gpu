import test from 'node:test';
import assert from 'node:assert';
import {
  encryptToken,
  decryptToken,
  generateCodeVerifier,
  generateCodeChallenge,
  generateOAuthState,
} from '../src/auth/crypto';

test('Token encryption and decryption (AES-256-GCM)', () => {
  const secretToken = 'ya29.a0AfH6SMB_secret_access_token_sample_12345';
  const encrypted = encryptToken(secretToken);

  assert.notStrictEqual(encrypted, secretToken);
  assert.strictEqual(encrypted.split(':').length, 3, 'Must have iv, authTag, and ciphertext');

  const decrypted = decryptToken(encrypted);
  assert.strictEqual(decrypted, secretToken, 'Decrypted token must match original exactly');
});

test('PKCE code verifier and challenge generation', () => {
  const verifier = generateCodeVerifier();
  assert.ok(verifier.length >= 43, 'Verifier length should be at least 43 characters');

  const challenge1 = generateCodeChallenge(verifier);
  const challenge2 = generateCodeChallenge(verifier);

  assert.strictEqual(challenge1, challenge2, 'Challenge must be deterministic for same verifier');
  assert.ok(challenge1.length > 0);
  assert.ok(!challenge1.includes('+') && !challenge1.includes('/'), 'Must be base64url encoded');
});

test('OAuth state generation has sufficient entropy', () => {
  const state1 = generateOAuthState();
  const state2 = generateOAuthState();

  assert.notStrictEqual(state1, state2);
  assert.strictEqual(state1.length, 48, '24 bytes hex should be 48 hex chars');
});
