// why: signs the repo the way `tyba-harness index` does (Ed25519 over sha256(manifest) + sha256(bundle)), in Node so CI needs no JDK or tyba checkout.
// node scripts/sign.mjs <out-dir> <key-file> extensions/*/
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [out, keyFile, ...dirs] = process.argv.slice(2);
if (!out || !keyFile || dirs.length === 0) {
  console.error('usage: node scripts/sign.mjs <out-dir> <key-file> <extension-dir>...');
  process.exit(2);
}

// why: the harness key file is the base64 32-byte Ed25519 seed; PKCS#8 wraps it behind this fixed prefix
const seed = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
if (seed.length !== 32) throw new Error(`${keyFile}: expected a 32-byte Ed25519 key`);
const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest();
const extensions = dirs.map((dir) => {
  const manifest = readFileSync(join(dir, 'manifest.json'));
  const bundle = readFileSync(join(dir, 'dist', 'index.js'));
  const { id, name, version } = JSON.parse(manifest.toString('utf8'));
  const signature = sign(null, Buffer.concat([sha256(manifest), sha256(bundle)]), key).toString('base64');
  mkdirSync(join(out, id), { recursive: true });
  writeFileSync(join(out, id, 'manifest.json'), manifest);
  writeFileSync(join(out, id, 'index.js'), bundle);
  return { id, name, version, manifest: `${id}/manifest.json`, bundle: `${id}/index.js`, signature };
});
writeFileSync(join(out, 'index.json'), JSON.stringify({ publicKey, extensions }, null, 4));
console.log(`signed ${extensions.length} extension(s) into ${out}/index.json`);
