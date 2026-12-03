import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);
const archived = new URL('docs/evidence/pre-redis-package-lock.json', root);
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

// Preserve historical source/compiled hashes AND the exact original dependency
// graph. Current CI permits the Redis extension and the separately pinned ws security update.
export async function assertFrozenSources(current: Record<string, string>, frozen: Record<string, string>) {
  const oldBytes = await readFile(archived);
  assert.equal(digest(oldBytes), frozen['package-lock.json']);
  assert.deepEqual({ ...current, 'package-lock.json': digest(oldBytes) }, frozen);
  const old = JSON.parse(oldBytes.toString());
  const live = JSON.parse(await readFile(new URL('package-lock.json', root), 'utf8'));
  for (const [path, metadata] of Object.entries(old.packages)) {
    // npm reclassifies peer-install bookkeeping on an additive install; this
    // flag does not change package content, versions, integrity or dependency edges.
    if (path) {
      const { peer: _oldPeer, ...previous } = metadata as Record<string, unknown>;
      const { peer: _newPeer, ...currentPackage } = live.packages[path];
      if (path === 'node_modules/ws') {
        // The old lock is itself hash-verified above. Keep all fields except the
        // three authenticated upstream release fields subject to exact comparison.
        const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
        const installed = JSON.parse(await readFile(new URL('node_modules/ws/package.json', root), 'utf8'));
        assert.equal(previous.version, '8.21.0');
        assert.equal(manifest.overrides.ws, '8.23.0');
        assert.equal(installed.version, '8.23.0');
        assert.deepEqual(currentPackage, {...previous, version: '8.23.0',
          resolved: 'https://registry.npmjs.org/ws/-/ws-8.23.0.tgz',
          integrity: 'sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ=='});
      } else {
        assert.deepEqual(currentPackage, previous, `Frozen dependency changed: ${path}`);
      }
    }
  }
  const { redis, ...dependencies } = live.packages[''].dependencies;
  assert.equal(redis, '^5.12.4');
  assert.deepEqual({ ...live.packages[''], dependencies }, old.packages['']);
  assert.deepEqual(Object.keys(live.packages).filter((path) => !(path in old.packages)).sort(), [
    'node_modules/@redis/bloom', 'node_modules/@redis/client', 'node_modules/@redis/json',
    'node_modules/@redis/search', 'node_modules/@redis/time-series', 'node_modules/cluster-key-slot', 'node_modules/redis',
  ]);
}

// Replay historical rules and frozen source identities with their archived lock.
// Imported runtime packages come from the checked, patched installation above.
export async function withFrozenDependencies<T>(run: (root: URL) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'ag-frozen-'));
  const target = pathToFileURL(directory + '/');
  try {
    for (const path of ['src', 'dist/src', 'benchmarks', 'scripts']) {
      await cp(new URL(path, root), new URL(path, target), { recursive: true });
    }
    await writeFile(new URL('package.json', target), '{"type":"module"}');
    await cp(archived, new URL('package-lock.json', target));
    await symlink(fileURLToPath(new URL('node_modules', root)), join(directory, 'node_modules'), 'dir');
    return await run(target);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
