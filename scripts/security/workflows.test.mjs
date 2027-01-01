import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const { load: parse } = createRequire(new URL('../../apps/commons-api/package.json', import.meta.url))('js-yaml');

const workflows = new URL('../../.github/workflows/', import.meta.url);
for (const file of readdirSync(workflows).filter(name => /\.ya?ml$/.test(name))) {
  test(file + ' uses immutable actions and limits PR tokens', () => {
    const workflow = parse(readFileSync(new URL(file, workflows), 'utf8'));
    const events = workflow.on;
    const pr = Array.isArray(events) ? events.includes('pull_request') :
      typeof events === 'string' ? events === 'pull_request' : Object.hasOwn(events, 'pull_request');
    for (const [name, job] of Object.entries(workflow.jobs)) {
      for (const step of [job, ...(job.steps ?? [])]) {
        if (step.uses && !step.uses.startsWith('./')) {
          assert.match(step.uses, /@[a-f0-9]{40}$/, file + ' ' + name + ' must pin external actions to a complete commit');
        }
      }
      if (!pr || /^startsWith\(github\.ref, 'refs\/tags\/[A-Za-z0-9-]+'\)$/.test(job.if ?? '')) continue;
      const permissions = job.permissions ?? workflow.permissions;
      assert.ok(permissions && typeof permissions === 'object', name + ' needs explicit permissions');
      assert.ok(!Object.values(permissions).includes('write'), name + ' must have a read-only PR token');
    }
  });
}
