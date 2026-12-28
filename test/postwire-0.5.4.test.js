// 0.5.4: TikTok photos, media known by its content type, Dry Run says whether the file was seen, and Publish At read
// in the workflow's time zone. The server's own zone is varied in a child process (TZ is read once per process).
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { NodeOperationError } = require('n8n-workflow');
const { PostWire } = require('../dist/nodes/PostWire/PostWire.node.js');
const { publishInstant } = require('../dist/nodes/PostWire/GenericFunctions.js');
const { ctx, ok } = require('./_ctx.js');

const run = (c) => new PostWire().execute.call(c);
const sent = (c) => c.calls.filter((x) => x.method === 'POST');
const BARE = 'https://cdn.example.com/m/8f2c';

const CASES = [
	// [name, url, networks, content type, extra options, field expected (null: refused)]
	['JPG → TikTok', 'https://x.example/a.jpg', ['tiktok'], 'image/jpeg', {}, 'photo_url'],
	['JPG → Instagram + TikTok', 'https://x.example/a.jpg', ['instagram', 'tiktok'], 'image/jpeg', {}, 'photo_url'],
	['JPG → Instagram', 'https://x.example/a.jpg', ['instagram'], 'image/jpeg', {}, 'photo_url'],
	['MP4 → TikTok', 'https://x.example/a.mp4', ['tiktok'], 'video/mp4', {}, 'video_url'],
	['JPG → YouTube', 'https://x.example/a.jpg', ['youtube'], 'image/jpeg', {}, null],
	['no extension, video/mp4 → Instagram', BARE, ['instagram'], 'video/mp4', {}, 'video_url'],
	['Media Type Video → Instagram', BARE, ['instagram'], 'video/mp4', { mediaType: 'video' }, 'video_url'],
	['no extension, video/mp4 → TikTok', BARE, ['tiktok'], 'video/mp4', {}, 'video_url'],
	['no extension, image/jpeg → TikTok', BARE, ['tiktok'], 'image/jpeg', {}, 'photo_url'],
	['no extension, image/jpeg → YouTube', BARE, ['youtube'], 'image/jpeg', {}, null],
	['octet-stream named clip.mp4 → Instagram', BARE, ['instagram'], 'application/octet-stream', {}, 'video_url', 'attachment; filename="clip.mp4"'],
	['octet-stream, no name → Instagram, as before', BARE, ['instagram'], 'application/octet-stream', {}, 'photo_url'],
	['octet-stream, no name → TikTok, as before', BARE, ['tiktok'], 'application/octet-stream', {}, 'video_url'],
	['no media → TikTok', '', ['tiktok'], '', {}, null],
	['image declared as video → TikTok', BARE, ['tiktok'], 'image/jpeg', { mediaType: 'video' }, null],
];
for (const operation of ['publish', 'schedule'])
	for (const [name, url, platforms, type, options, field, disposition] of CASES)
		test(`${operation}: ${name} → ${field ?? 'refused, nothing sent'}`, async () => {
			const c = ctx({
				params: { resource: 'post', operation, platforms, contentMode: 'text', text: 'hi', mediaSource: url ? 'url' : 'none', mediaUrl: url, runAt: '2027-01-15T09:00:00Z', options },
				answer: (o) =>
					o.method === 'HEAD'
						? { statusCode: 200, headers: { 'content-type': type, 'content-length': '1000', ...(disposition ? { 'content-disposition': disposition } : {}) } }
						: ok({ results: [{ ok: true, platform: platforms[0] }], scheduled: { id: 's1', status: 'queued' } }),
			});
			if (!field) {
				await assert.rejects(run(c), NodeOperationError);
				assert.equal(sent(c).length, 0);
				return;
			}
			await run(c);
			assert.equal(sent(c).length, 1);
			const { photo_url, video_url } = sent(c)[0].body;
			assert.deepEqual({ photo_url, video_url }, { photo_url: undefined, video_url: undefined, [field]: url });
		});

test('a binary photo goes to TikTok as a photo', async () => {
	const c = ctx({
		binary: { meta: { mimeType: 'image/jpeg' }, buffer: Buffer.alloc(10) },
		params: { resource: 'post', operation: 'publish', platforms: ['tiktok'], contentMode: 'text', text: 'hi', mediaSource: 'binary', binaryPropertyName: 'data', options: {} },
		answer: (o) =>
			o.url.includes('upload-url') ? ok({ upload_url: 'https://up.example/1', path: 'p' })
				: o.url.includes('finalize') ? ok({ media_url: 'https://postwire.io/m/1', content_type: 'image/jpeg' })
					: ok({ results: [{ ok: true, platform: 'tiktok' }] }),
	});
	await run(c);
	const post = c.calls.find((x) => x.url.endsWith('/api/post'));
	assert.equal(post.body.photo_url, 'https://postwire.io/m/1');
	assert.equal(post.body.video_url, undefined);
});

const dry = async (mediaUrl, options = {}) => {
	const c = ctx({
		params: { resource: 'post', operation: 'publish', platforms: ['tiktok'], contentMode: 'text', text: 'hi', mediaSource: 'url', mediaUrl, options: { dryRun: true, ...options } },
		answer: (o) =>
			o.url.endsWith('/api/me') ? ok({ plan: 'free', connections: [{ platform: 'tiktok' }] })
				: { statusCode: /private/.test(o.url) ? 403 : 200, headers: { 'content-type': 'video/mp4' } },
	});
	const [out] = await run(c);
	assert.equal(sent(c).length, 0);
	return out[0].json;
};
test('Dry Run says whether the media file was seen', async () => {
	const seen = await dry('https://x.example/clip.mp4');
	assert.deepEqual([seen.ready, seen.media_checked, seen.media_note], [true, true, undefined]);
	for (const folder of ['https://www.dropbox.com/scl/fo/DEMO/folder?rlkey=k', 'https://www.dropbox.com/sh/DEMO/folder', 'https://drive.google.com/drive/folders/DEMO']) {
		const r = await dry(folder);
		assert.equal(r.media_checked, false, folder);
		assert.match(r.media_note, /folder/, folder);
	}
	const file = await dry('https://www.dropbox.com/scl/fi/DEMO/clip.mp4?rlkey=k&dl=0');
	assert.equal(file.media_checked, false);
	assert.doesNotMatch(file.media_note, /folder/);
	assert.equal(file.media_url, 'https://www.dropbox.com/scl/fi/DEMO/clip.mp4?rlkey=k&dl=0');
	assert.equal((await dry('https://x.example/clip.mp4', { skipMediaCheck: true })).media_checked, false);
	await assert.rejects(dry('https://x.example/private.mp4'), /cannot be published/);
});

test('Publish At: same instant whatever zone the server runs in, on create and on update', () => {
	const script = `
		const { PostWire } = require('./dist/nodes/PostWire/PostWire.node.js');
		const { ctx, ok } = require('./test/_ctx.js');
		(async () => {
			const out = [];
			for (const at of ['2027-01-15T14:00:00Z', '2027-01-15T09:00:00-05:00', '2027-01-15T09:00:00', '2027-02-31T09:00:00'])
				for (const params of [
					{ resource: 'post', operation: 'schedule', platforms: ['linkedin'], contentMode: 'text', text: 'hi', mediaSource: 'none', runAt: at, options: {} },
					{ resource: 'scheduledPost', operation: 'update', scheduledPostId: 's1', updateFields: { runAt: at } },
				]) {
					const c = ctx({ params, answer: () => ok({ scheduled: { id: 's1' } }) });
					try { await new PostWire().execute.call(c); out.push(c.calls[0].body.run_at); }
					catch (e) { out.push(c.calls.length + ' ' + e.message); }
				}
			console.log(JSON.stringify(out));
		})();`;
	for (const TZ of ['UTC', 'America/Lima', 'Asia/Tokyo']) {
		const out = JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: `${__dirname}/..`, env: { ...process.env, TZ } }));
		assert.deepEqual(out.slice(0, 6), Array(6).fill('2027-01-15T14:00:00.000Z'), TZ);
		for (const refused of out.slice(6)) assert.match(refused, /^0 'Publish At' is not a date/, TZ);
	}
});

test('Publish At: sheet formats, clock changes, dates from expressions, and what is not a date', () => {
	const at = (v, z = 'America/New_York') => publishInstant(v, z);
	assert.equal(at('2027-01-15'), '2027-01-15T05:00:00.000Z');
	assert.equal(at('2027-01-15 09:00'), '2027-01-15T14:00:00.000Z');
	assert.equal(at('1/15/2027 9:00 AM'), '2027-01-15T14:00:00.000Z');
	assert.equal(at('1-15-2027'), '2027-01-15T05:00:00.000Z');
	assert.equal(at('Fri, 15 Jan 2027 09:00:00 -0500', 'Asia/Tokyo'), '2027-01-15T14:00:00.000Z');
	assert.equal(at('2027-07-15T09:00'), '2027-07-15T13:00:00.000Z');
	assert.equal(at('2027-03-14T01:30'), '2027-03-14T06:30:00.000Z');
	assert.equal(at('2027-03-14T02:30'), '2027-03-14T07:30:00.000Z', 'an hour the clock change skips moves forward');
	assert.equal(at('2027-03-14T03:30'), '2027-03-14T07:30:00.000Z');
	assert.equal(at('2027-11-07T00:30'), '2027-11-07T04:30:00.000Z');
	assert.equal(at('2027-11-07T03:30'), '2027-11-07T08:30:00.000Z');
	assert.equal(at('2027-01-15T09:00', 'Asia/Kolkata'), '2027-01-15T03:30:00.000Z');
	const d = new Date('2027-01-15T14:00:00Z');
	assert.equal(at(d), d.toISOString());
	assert.equal(at({ valueOf: () => d.getTime() }), d.toISOString());
	for (const bad of ['tomorrow', '', '2027-13-01T09:00', '2027-01-15T25:00', null]) assert.equal(at(bad), null, String(bad));
});

// The month is used up, a pause of an hour or a day, and a post that went out on some networks only: three causes, three
// next steps, and one call to PostWire each (the node never sends an accepted network again by itself).
const post = (platforms, results, extra = {}) => ctx({
	params: { resource: 'post', operation: 'publish', platforms, contentMode: 'text', text: 'hi', mediaSource: 'none', options: {} },
	answer: () => ok({ posted: results.filter((r) => r.ok).length, results }), ...extra,
});
const MONTH = { ok: false, platform: 'x', error: 'monthly limit reached — 10 posts on Free', code: 'limit_reached' };
const HOUR = { ok: false, platform: 'x', error: 'paused for this hour', code: 'throttled', retry_after: 900 };
const DAY = { ok: false, platform: 'x', error: 'daily fair-use limit reached', code: 'daily_limit' };

test('the month used up, a pause and a partial post are told apart, one call each', async () => {
	const month = post(['x'], [MONTH]);
	await assert.rejects(run(month), (e) => /this month/.test(e.description) && /Upgrade/.test(e.description) && !/temporary/.test(e.description));
	assert.equal(sent(month).length, 1);

	for (const [row, when] of [[HOUR, /next full hour/], [DAY, /00:00 UTC/]]) {
		const c = post(['x'], [row]);
		await assert.rejects(run(c), (e) => /temporary/.test(e.description) && when.test(e.description) && !/Upgrade|this month/.test(e.description));
		assert.equal(sent(c).length, 1);
	}

	for (const [row, hint] of [[MONTH, /this month/], [HOUR, /only the networks that failed/]]) {
		const c = post(['bluesky', 'x'], [{ ok: true, platform: 'bluesky', id: '9' }, row]);
		const [out] = await run(c);
		assert.deepEqual(out.map((o) => [o.json.platform, o.json.ok]), [['bluesky', true], ['x', false]]);
		assert.equal(out[0].json.hint, undefined);
		assert.match(out[1].json.hint, hint);
		assert.equal(sent(c).length, 1);
	}
});
