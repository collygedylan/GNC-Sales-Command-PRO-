import assert from 'node:assert/strict';

export function assertCliSetup(steps) {
  const cli = steps.findIndex(step => step.uses === 'supabase/setup-cli@1dedf2c611547ede7232d26866dd3c56ab903bbb');
  const registry = steps.findIndex(step => step.id === 'registry');
  const start = steps.findIndex(step => step.id === 'stack');
  assert.equal(steps[cli].with.version, '2.111.0');
  assert.ok(cli < registry && registry < start);
  assert.equal(steps[registry].run, 'echo "SUPABASE_INTERNAL_IMAGE_REGISTRY=" >> "$GITHUB_ENV"');
}
