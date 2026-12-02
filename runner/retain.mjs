// Make a disaster-recovery copy of a clean base snapshot using project-scoped OIDC.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const [source, ...extra] = process.argv.slice(2);
if (!/^snap_[A-Za-z0-9]+$/.test(source ?? '') || extra.length) {
  throw new Error('Usage: node runner/retain.mjs <clean-base-snapshot-id>');
}

const {Sandbox, Snapshot} = createRequire(new URL('../web/package.json', import.meta.url))('@vercel/sandbox');
const original = await Snapshot.get({snapshotId: source});
assert.equal(original.status, 'created');
const vm = await Sandbox.create({
  source: {type: 'snapshot', snapshotId: source},
  region: original.regions[0],
  networkPolicy: 'deny-all',
  persistent: false,
  resources: {vcpus: 1},
  timeout: 90000,
});
let captured;
try {
  assert.equal(vm.sourceSnapshotId, source);
  const sessionId = vm.currentSession().sessionId;
  captured = await vm.snapshot({expiration: 0});
  const copy = await Snapshot.get({snapshotId: captured.snapshotId});
  assert.equal(copy.sourceSessionId, sessionId);
  assert.equal(copy.status, 'created');
  assert.equal(copy.expiresAt, undefined);
  console.log(JSON.stringify({source, snapshotId: copy.snapshotId, expiresAt: null, status: copy.status}));
} finally {
  if (!captured) await vm.stop();
}
