import assert from 'node:assert/strict';

export async function verifyScopedGatewayReceipts({
  request, world, genesis, maker, other, alternate, unscoped, envelope, original, head, counts,
}) {
  const body = { world_id: world, genesis_id: genesis, envelope };
  const beforeHead = structuredClone(await head());
  const beforeCounts = structuredClone(await counts());

  async function lookup(label, packet, token) {
    const response = await request(packet, token);
    assert.equal(response.cacheControl, 'private, no-store', `${label} cache policy`);
    assert.deepEqual(await head(), beforeHead, `${label} changed the canonical head`);
    assert.deepEqual(await counts(), beforeCounts, `${label} changed the ledger or receipt counts`);
    return response;
  }

  const found = await lookup('original Controller', body, maker.access_token);
  assert.equal(found.status, 200);
  const { revision, sequence } = found.body;
  assert.ok(Number.isSafeInteger(revision) && revision > 0, 'committed revision');
  assert.ok(Number.isSafeInteger(sequence) && sequence >= 0, 'committed sequence');
  assert.deepEqual(found.body, { status: 'COMMITTED', genesis_id: genesis, revision, sequence, outcome: original });

  assert.ok(Number.isSafeInteger(envelope.client_action_sequence)
    && envelope.client_action_sequence < Number.MAX_SAFE_INTEGER, 'original SDK client sequence');
  assert.equal(envelope.client.client_action_sequence, envelope.client_action_sequence, 'SDK sequence mirror');
  const newSequence = envelope.client_action_sequence + 1;
  const differentIntent = {
    ...envelope,
    client_action_sequence: newSequence,
    client: { ...envelope.client, client_action_sequence: newSequence },
  };

  for (const [label, packet, token] of [
    ['different intent', { ...body, envelope: differentIntent }, maker.access_token],
    ['different genesis', { ...body, genesis_id: `${genesis}.other` }, maker.access_token],
    ['foreign Player', body, other.access_token],
    ['alternate Controller', body, alternate.access_token],
  ]) {
    const unresolved = await lookup(label, packet, token);
    assert.equal(unresolved.status, 200, label);
    assert.deepEqual(unresolved.body, { status: 'UNRESOLVED' }, label);
  }

  for (const [label, token] of [
    ['invalid token', 'not-a-signed-access-token'],
    ['valid token without World scope', unscoped.access_token],
  ]) {
    const rejected = await lookup(label, body, token);
    assert.ok(rejected.status === 401 || rejected.status === 403, `${label} must reject authorization`);
  }

  for (const [field, value] of [
    ['controller_id', maker.controller_id ?? 'ctrl.fixture.maker'],
    ['actor_id', maker.player_id ?? 'player.fixture.maker'],
  ]) {
    const rejected = await lookup(`caller supplied ${field}`, { ...body, [field]: value }, maker.access_token);
    assert.equal(rejected.status, 400, `caller supplied ${field}`);
  }

  const otherWorld = `${world.slice(0, -1)}${world.endsWith('0') ? '1' : '0'}`;
  const rejected = await lookup('noncurrent world', {
    ...body, world_id: otherWorld, envelope: { ...envelope, world_id: otherWorld },
  }, maker.access_token);
  assert.equal(rejected.status, 403, 'noncurrent world');

  const repeated = await lookup('repeat original Controller', body, maker.access_token);
  assert.equal(repeated.status, 200);
  assert.deepEqual(repeated.body, found.body, 'recovery remains identical after rejected lookups');
}
