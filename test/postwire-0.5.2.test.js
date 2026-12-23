const test = require('node:test');
const assert = require('node:assert/strict');
const { PostWire } = require('../dist/nodes/PostWire/PostWire.node.js');
const { ctx, ok } = require('./_ctx.js');

// Dry Run against the two rules PostWire applies to the whole request (src/publish.js): a missing connection refuses
// every network, and a plan's networks per post go to the first ones in the order asked.
async function dry(platforms, { limits, plan, off = [], options = {}, ...extra } = {}) {
	const c = ctx({
		params: { resource: 'post', operation: 'publish', platforms, contentMode: 'text', text: 'hi', mediaSource: 'none', options: { dryRun: true, ...options }, ...extra },
		answer: () => ok({ plan, limits, connections: platforms.filter((p) => !off.includes(p)).map((platform) => ({ platform })) }),
	});
	const [out] = await new PostWire().execute.call(c);
	assert.deepEqual(c.calls.map((k) => `${k.method} ${new URL(k.url).pathname}`), ['GET /api/me']);
	return out.map((o) => o.json);
}
const nets = (limit) => ({ networks_per_post: { limit } });
const ready = (rows) => rows.filter((r) => r.ready).map((r) => r.platform);

test('dry run: only the first networks in the order chosen are ready, the rest are held', async () => {
	const rows = await dry(['facebook', 'linkedin', 'bluesky'], { limits: nets(2) });
	assert.deepEqual(ready(rows), ['facebook', 'linkedin']);
	assert.equal(rows[2].held, true);
	assert.equal(rows[2].code, 'networks_per_post');
	assert.match(rows[2].issues[0], /2 networks, and Facebook and LinkedIn come first/);
	assert.deepEqual(ready(await dry(['bluesky', 'linkedin', 'facebook'], { limits: nets(2) })), ['bluesky', 'linkedin']);
});

test('dry run: null is every network, and an answer without the limit is not guessed', async () => {
	const all = ['facebook', 'linkedin', 'bluesky'];
	assert.deepEqual(ready(await dry(all, { limits: nets(null) })), all);
	assert.deepEqual(ready(await dry(all, { limits: {} })), all);
	assert.deepEqual(ready(await dry(all, { plan: 'free' })), all);
	assert.deepEqual(ready(await dry(all, { limits: nets(1) })), ['facebook']);
});

test('dry run: one network not connected makes none ready, and is not reported as held', async () => {
	const rows = await dry(['facebook', 'linkedin', 'bluesky'], { limits: nets(2), off: ['facebook'] });
	assert.deepEqual(ready(rows), []);
	assert.ok(rows.every((r) => !r.held));
	assert.match(rows[1].issues[0], /nothing would be published: Facebook not connected/);
});

test('dry run: a network refused for its own reason does not take a place', async () => {
	assert.deepEqual(ready(await dry(['x', 'linkedin', 'bluesky'], { limits: nets(2), plan: 'free' })), ['linkedin', 'bluesky']);
	assert.deepEqual(ready(await dry(['x', 'linkedin'], { limits: nets(null), plan: 'starter' })), ['x', 'linkedin']);
	const drafts = { bluesky: { text: 'y'.repeat(301) }, linkedin: { text: 'a' }, facebook: { text: 'b' } };
	assert.deepEqual(ready(await dry(['bluesky', 'linkedin', 'facebook'], { limits: nets(2), contentMode: 'drafts', drafts })), ['linkedin', 'facebook']);
});
