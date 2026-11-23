import { randomBytes, scryptSync } from 'node:crypto';
// stdin keeps plaintext passwords out of shell history and process arguments.
let value = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) { value += chunk; if (value.length > 2048) throw new Error('Input too long'); }
const password = value.replace(/\r?\n$/, '');
if (password.length < 14 || password.length > 1024) throw new Error('Use a unique password between 14 and 1024 characters.');
const salt = randomBytes(16).toString('hex');
console.log('scrypt:' + salt + ':' + scryptSync(password, salt, 64).toString('hex'));
