#!/usr/bin/env node
const crypto = require('crypto');

const sessionSecret = crypto.randomBytes(32).toString('hex');
const encryptionKey = crypto.randomBytes(32).toString('hex');

console.log('--- Generated Security Keys for Abbas Colab GPU ---');
console.log(`SESSION_SECRET=${sessionSecret}`);
console.log(`ENCRYPTION_KEY=${encryptionKey}`);
console.log('Copy these values into your .env file.');
