import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lstat, readFile, rename, writeFile} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

// This test-only transport delegates the one fixed supervisor call to a local
// operator with an approved Vercel project identity. It never forwards auth
// headers, database data, private signing inputs or arbitrary VM commands.
export async function createBridgeSandbox(options, {directory}) {
  assert.ok(isAbsolute(directory));
  const dir = await lstat(directory);
  assert.ok(dir.isDirectory() && dir.uid === process.getuid() && (dir.mode & 0o077) === 0,
    'Runner bridge requires a private local directory');
  assert.deepEqual(options, {
    source:{type:'snapshot',snapshotId:options.source.snapshotId}, resources:{vcpus:1},
    timeout:90000, persistent:false, networkPolicy:'deny-all'
  });
  assert.match(options.source.snapshotId, /^snap_[A-Za-z0-9]+$/);
  const ticket = randomUUID();
  let request;
  let reply;

  return {
    async writeFiles(files) {
      assert.equal(request, undefined);
      assert.equal(files.length, 1);
      assert.equal(files[0].path, '/vercel/sandbox/request.json');
      assert.ok(Buffer.isBuffer(files[0].content) && files[0].content.byteLength <= 100_000);
      request = JSON.parse(files[0].content.toString());
      assert.deepEqual(Object.keys(request).sort(), ['code', 'inputs', 'language', 'task_id']);
    },
    async runCommand(command) {
      assert.deepEqual(command, {cmd:'python3', args:['/opt/rl-supervisor.py'], sudo:true});
      assert.ok(request && !reply);
      const input = join(directory, ticket + '.request');
      const output = join(directory, ticket + '.reply');
      const temp = input + '.tmp';
      await writeFile(temp, JSON.stringify({ticket, snapshotId:options.source.snapshotId, request}), {
        mode:0o600, flag:'wx'
      });
      await rename(temp, input);
      const deadline = performance.now() + 90_000;
      while (performance.now() < deadline) {
        try {
          reply = JSON.parse(await readFile(output, 'utf8'));
          break;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          await wait(200);
        }
      }
      assert.ok(reply, 'Timed out waiting for sandbox test result');
      assert.equal(reply.ticket, ticket);
      assert.equal(reply.snapshotId, options.source.snapshotId);
      assert.ok(reply.stopped, 'Sandbox stop was not confirmed');
      if (reply.error) throw Error(String(reply.error));
      assert.ok(Number.isInteger(reply.exitCode));
      assert.equal(typeof reply.stdout, 'string');
      return {
        exitCode:reply.exitCode,
        stdout:async () => reply.stdout,
        stderr:async () => String(reply.stderr || '')
      };
    },
    async stop() {
      assert.ok(!request || reply?.stopped, 'Sandbox stop was not confirmed');
    }
  };
}
