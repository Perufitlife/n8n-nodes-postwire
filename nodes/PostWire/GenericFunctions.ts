import {
	NodeApiError,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type IHookFunctions,
	type IHttpRequestMethods,
	type IHttpRequestOptions,
	type ILoadOptionsFunctions,
	type INodeCredentialDescription,
	type INodeProperties,
	type JsonObject,
} from 'n8n-workflow';

export const BASE = 'https://postwire.io';
// Tagged so an account opened from n8n is attributed to the node (PostWire's signup reads the first-touch utm).
export const DASHBOARD = `${BASE}/dashboard.html?utm_source=n8n&utm_medium=node`;

// Two ways to sign in. "API Key" stays the default so every saved workflow keeps working untouched; "Connect Account"
// is the one-button OAuth2 connection (credentials/PostWireOAuth2Api.credentials.ts): no key to copy.
export const authenticationProperty: INodeProperties = {
	displayName: 'Authentication',
	name: 'authentication',
	type: 'options',
	options: [
		{ name: 'API Key', value: 'apiKey', description: 'Paste a key from the PostWire dashboard' },
		{ name: 'Connect Account (OAuth2)', value: 'oAuth2', description: 'Sign in to PostWire with one button, no key to copy' },
	],
	default: 'apiKey',
};
// The PostWire node from version 3 on: a node added today starts on the one-button connection (nothing to copy from
// another tab); the API key is still one click away. Versions 1 and 2 keep 'apiKey', so saved workflows do not change.
export const OAUTH_DEFAULT_FROM = 3;
export const authenticationProperties: INodeProperties[] = [
	{ ...authenticationProperty, displayOptions: { show: { '@version': [1, 2] } } },
	{
		...authenticationProperty,
		default: 'oAuth2',
		displayOptions: { show: { '@version': [OAUTH_DEFAULT_FROM] } },
	},
];
export const credentialsDescription: INodeCredentialDescription[] = [
	{ name: 'postWireApi', required: true, displayOptions: { show: { authentication: ['apiKey'] } } },
	{ name: 'postWireOAuth2Api', required: true, displayOptions: { show: { authentication: ['oAuth2'] } } },
];
const CONNECT_CREDENTIAL = 'postWireOAuth2Api';

/** The credential type the node's Authentication parameter names (any context: execute, load options, hooks). */
export function credentialType(this: IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions): string {
	const node = this.getNode();
	const fallback = node.type.endsWith('postWire') && node.typeVersion >= OAUTH_DEFAULT_FROM ? 'oAuth2' : 'apiKey';
	let auth: unknown = fallback;
	try {
		auth = 'getInputData' in this
			? (this as IExecuteFunctions).getNodeParameter('authentication', 0, fallback)
			: (this as IHookFunctions).getNodeParameter('authentication', fallback);
	} catch {
		auth = fallback;
	}
	return auth === 'oAuth2' ? CONNECT_CREDENTIAL : 'postWireApi';
}

export type MediaNeed = 'video' | 'any' | null;

// Every network PostWire can publish to. `mediaNeed` mirrors the server's own rule so the node can
// explain the fix before a request is spent. `max` is the character ceiling the server enforces.
export const PLATFORMS: Array<{ name: string; value: string; mediaNeed: MediaNeed; max: number }> = [
	{ name: 'Bluesky', value: 'bluesky', mediaNeed: null, max: 300 },
	{ name: 'Dev.to', value: 'devto', mediaNeed: null, max: 50000 },
	{ name: 'Discord', value: 'discord', mediaNeed: null, max: 2000 },
	{ name: 'Facebook', value: 'facebook', mediaNeed: null, max: 2000 },
	{ name: 'Hashnode', value: 'hashnode', mediaNeed: null, max: 50000 },
	{ name: 'Instagram', value: 'instagram', mediaNeed: 'any', max: 2200 },
	{ name: 'LinkedIn', value: 'linkedin', mediaNeed: null, max: 3000 },
	{ name: 'Mastodon', value: 'mastodon', mediaNeed: null, max: 500 },
	{ name: 'Nostr', value: 'nostr', mediaNeed: null, max: 30000 },
	{ name: 'Reddit', value: 'reddit', mediaNeed: null, max: 10000 },
	{ name: 'Slack', value: 'slack', mediaNeed: null, max: 4000 },
	{ name: 'Telegram', value: 'telegram', mediaNeed: null, max: 4000 },
	{ name: 'TikTok', value: 'tiktok', mediaNeed: 'any', max: 2200 },
	{ name: 'WordPress', value: 'wordpress', mediaNeed: null, max: 50000 },
	{ name: 'X (Twitter)', value: 'x', mediaNeed: null, max: 280 },
	{ name: 'YouTube', value: 'youtube', mediaNeed: 'video', max: 5000 },
];

// The networks version 1 of the node offered. LegacyDescription.ts is frozen: destinations added later
// (WordPress, Dev.to, Hashnode, Slack, Nostr in 0.4.3) appear in version 2 only.
export const LEGACY_PLATFORMS = ['bluesky', 'discord', 'facebook', 'instagram', 'linkedin', 'mastodon', 'reddit', 'telegram', 'tiktok', 'x', 'youtube'];

// Threads and a first comment (PostWire API, Oct 2026). A thread is the posts after the main one, each a reply to
// the one before; `after` is how many the network takes after the main post. A first comment is posted by the author
// right under the post (under the last post of a thread): the place for a link. On X it is the reply under the chain.
export const THREAD_NETWORKS: Record<string, { after: number }> = { x: { after: 25 }, bluesky: { after: 9 }, mastodon: { after: 9 } };
export const FIRST_COMMENT_NETWORKS = ['linkedin', 'x', 'bluesky', 'mastodon'];

/**
 * Length as X counts it: every link is 23 characters whatever its length, and an emoji (any character outside the
 * Basic Multilingual Plane) is 2. The same rule the PostWire API applies before it spends X credits.
 */
export function xLength(text: string): number {
	const withoutLinks = String(text ?? '').replace(/https?:\/\/\S+/gi, '');
	const links = (String(text ?? '').match(/https?:\/\/\S+/gi) || []).length;
	let n = 0;
	for (const ch of withoutLinks) n += (ch.codePointAt(0) ?? 0) > 0xffff ? 2 : 1;
	return n + links * 23;
}

export const needOf = (value: string): MediaNeed =>
	PLATFORMS.find((p) => p.value === value)?.mediaNeed ?? null;
export const maxOf = (value: string): number | undefined =>
	PLATFORMS.find((p) => p.value === value)?.max;
export const nameOf = (value: string): string =>
	PLATFORMS.find((p) => p.value === value)?.name ?? value;

// The server refuses a single remote file above this, and an upload through the node above the
// storage bucket's ceiling. Both numbers come from the PostWire API itself (src/store.js).
export const REMOTE_MEDIA_MAX_BYTES = 1024 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

export type MediaKind = 'video' | 'image' | 'unknown' | 'none';

/** What the media check found: a problem that stops the post, the kind the host declares, and whether the file itself was seen. */
export interface MediaCheck {
	problem: string | null;
	kind: MediaKind;
	checked: boolean;
	note?: string;
}

/**
 * Whether media nobody could identify goes in as a video: TikTok takes photos too, but a link with no readable type
 * sent there has always been read as a video, and YouTube takes nothing else.
 */
export const unknownIsVideo = (platforms: string[]): boolean =>
	platforms.some((p) => p === 'tiktok' || needOf(p) === 'video');

/**
 * Video or photo, from the URL alone. Three answers, and "unknown" is never grounds for refusing:
 * a signed CDN link or one ending in #t=30 has no readable extension and publishes perfectly well.
 */
export function classifyMedia(url: string, declared = 'auto'): MediaKind {
	if (!url) return 'none';
	if (declared === 'video' || declared === 'image') return declared;
	if (/\.(mp4|mov|webm|m3u8|avi|mkv|m4v)(\?|#|$)/i.test(url)) return 'video';
	if (/\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)(\?|#|$)/i.test(url)) return 'image';
	return 'unknown';
}

/** Networks in `platforms` that cannot accept a post with this media, with the reason. */
export function mediaBlocks(platforms: string[], kind: MediaKind): string[] {
	return platforms.filter((p) => {
		const need = needOf(p);
		if (!need) return false;
		if (need === 'video') return kind === 'image' || kind === 'none';
		return kind === 'none';
	});
}

/**
 * Google Drive, Dropbox and SharePoint / OneDrive for work share links. PostWire turns them into
 * the file itself on its side, so the node passes them on instead of refusing them: probing them
 * here would only see the share page.
 */
export function isShareLink(url: string): boolean {
	try {
		const host = new URL(url).hostname.toLowerCase();
		return (
			host === 'drive.google.com' ||
			host === 'docs.google.com' ||
			host === 'drive.usercontent.google.com' ||
			host === 'dropbox.com' ||
			host === 'www.dropbox.com' ||
			host.endsWith('.sharepoint.com')
		);
	} catch {
		return false;
	}
}

/**
 * Links PostWire cannot turn into a file: a post on another platform, or a personal OneDrive
 * share page. Named here instead of failing on the server.
 */
export function pageLinkFix(url: string): string | null {
	let host = '';
	try {
		host = new URL(url).hostname.toLowerCase();
	} catch {
		return null;
	}
	if (host === '1drv.ms' || host.endsWith('onedrive.live.com'))
		return 'A personal OneDrive share link opens a web page. Download the file with the Microsoft OneDrive node and set \'Media\' to "Binary File".';
	if (
		host.endsWith('youtube.com') ||
		host === 'youtu.be' ||
		host.endsWith('tiktok.com') ||
		host.endsWith('instagram.com') ||
		host.endsWith('vimeo.com')
	)
		return 'This is a link to a post on another platform, not a video file. Use a direct link to the .mp4 file, or download it first and set \'Media\' to "Binary File".';
	return null;
}

const MB = (n: number) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;

/**
 * Checks the media link the way the networks will: is it reachable without a login, is it a file
 * and not a page, and is it a size they accept. `problem` is a sentence naming the fix, or null; `kind` is what the
 * host says the file is, for a link whose address does not tell; `checked` is false when the file was not seen.
 *
 * A link we cannot check (the host refuses HEAD, a timeout) is never grounds for refusing: the
 * network is the one that decides, and a false "your link is broken" is worse than none.
 */
export async function checkMediaUrl(
	ctx: IExecuteFunctions,
	url: string,
	platforms: string[],
	kind: MediaKind = classifyMedia(url),
): Promise<MediaCheck> {
	const refuse = (problem: string): MediaCheck => ({ problem, kind, checked: false });
	const notSeen = (note: string): MediaCheck => ({ problem: null, kind, checked: false, note });
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return refuse(`'Media URL' is not a valid link: "${url.slice(0, 80)}". Use a full https:// address.`);
	}
	if (parsed.protocol !== 'https:')
		return refuse(`'Media URL' must start with https:// — TikTok, Instagram and YouTube refuse to download media over plain http.`);
	const page = pageLinkFix(url);
	if (page) return refuse(page);
	if (isShareLink(url)) {
		const folder = parsed.hostname.endsWith('dropbox.com')
			? /^\/(sh|scl\/fo)\//.test(parsed.pathname)
			: /\/folders\//.test(parsed.pathname);
		return notSeen(
			folder
				? 'The file was not checked: this looks like the link of a folder. Share one file and use its link.'
				: 'The file was not checked: PostWire opens a share link when it publishes. Make sure anyone with the link can view it.',
		);
	}

	const probe = async (method: IHttpRequestMethods, headers: IDataObject = {}) =>
		(await ctx.helpers.httpRequest({
			method,
			url,
			headers,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			encoding: 'arraybuffer',
			timeout: 15000,
		} as IHttpRequestOptions)) as { statusCode: number; headers: IDataObject };

	let res: { statusCode: number; headers: IDataObject };
	try {
		res = await probe('HEAD');
		// Many CDNs and signed-URL hosts refuse HEAD but serve a one-byte range.
		if (res.statusCode === 405 || res.statusCode === 403 || res.statusCode === 400)
			res = await probe('GET', { Range: 'bytes=0-0' });
	} catch {
		return notSeen('The file was not checked: its host did not answer.');
	}
	const h = (k: string) => String(res.headers?.[k] ?? res.headers?.[k.toLowerCase()] ?? '');
	if (res.statusCode === 401 || res.statusCode === 403)
		return refuse(`The media link answered ${res.statusCode} (needs a login or has expired). The networks download it from the internet with no credentials, so it must be public — or set 'Media' to "Binary File" and PostWire will host it.`);
	if (res.statusCode === 404) return refuse(`The media link answered 404: there is no file at that address any more.`);
	if (res.statusCode >= 400)
		return refuse(`The media link answered HTTP ${res.statusCode}, so the networks would not be able to download it either. Check the link opens in a private browser window.`);

	// A web page is not refused here: PostWire reads the file the page names (og:video / og:image)
	// and answers media_unreachable with the reason when there is none.
	const type = h('content-type').toLowerCase();
	// Storage hosts often answer application/octet-stream and put the real name in content-disposition.
	const named = /filename\*?=(?:[\w-]*'[\w-]*')?"?([^";]+)/i.exec(h('content-disposition'))?.[1]?.trim() ?? '';
	const seen: MediaKind = type.startsWith('video/') ? 'video' : type.startsWith('image/') ? 'image' : classifyMedia(named || '-');
	const found = kind === 'unknown' ? seen : kind;

	const range = /\/(\d+)\s*$/.exec(h('content-range'));
	const size = range ? Number(range[1]) : Number(h('content-length')) || 0;
	if (size > REMOTE_MEDIA_MAX_BYTES)
		return refuse(`The file is ${MB(size)}; PostWire accepts up to ${MB(REMOTE_MEDIA_MAX_BYTES)} per file. Export a shorter or more compressed version (H.264 MP4, 1080p is plenty).`);

	const videoOnly = platforms.filter((p) => needOf(p) === 'video');
	if (videoOnly.length && seen === 'image')
		return refuse(
			`The link is an image${type.startsWith('image/') ? ` (${type})` : ''}, and ${videoOnly.map(nameOf).join(' and ')} only ${videoOnly.length > 1 ? 'accept' : 'accepts'} video.`,
		);
	if (kind === 'video' && seen === 'image' && platforms.includes('tiktok'))
		return refuse(`The link is an image, but it would be sent to TikTok as a video. Set 'Media Type' (Options) to Image to publish it as a photo post.`);
	if (platforms.includes('instagram') && /video\/(webm|x-matroska|x-msvideo)/.test(type))
		return refuse(`Instagram accepts MP4 or MOV video, and this file is ${type}. Convert it to H.264 MP4 first.`);
	if (type.startsWith('text/html'))
		return { problem: null, kind: found, checked: false, note: 'The file was not checked: this link opens a web page, and PostWire looks for the file in it when it publishes.' };
	return { problem: null, kind: found, checked: true };
}

// --- errors ---------------------------------------------------------------------------------

/** The fix for each machine-readable code the PostWire API returns. */
export function describeFailure(
	code: string | undefined,
	body: IDataObject,
	status?: number,
): { message: string; description: string } {
	const serverMsg = String(body?.error || body?.message || '').trim();
	const platforms = Array.isArray(body?.platforms) ? (body.platforms as string[]).map(nameOf) : [];
	const upgrade = (body?.upgrade_url as string) || `${DASHBOARD}#plans`;
	switch (code) {
		case 'not_connected':
			return {
				message: serverMsg || `${platforms.join(', ')} not connected`,
				description: `Connect ${platforms.join(', ') || 'that network'} in PostWire (${DASHBOARD} → Accounts; TikTok, Instagram and YouTube are one OAuth click — PostWire already holds the platform approvals), or remove it from 'Networks'. To let a client connect their own account, use Connection → Create Connect Link.`,
			};
		case 'media_required':
			return {
				message: serverMsg || 'This network needs media',
				description: `YouTube only publishes video, and TikTok and Instagram need a photo or video. Set 'Media' to a direct file URL or to "Binary File" (from a Google Drive, HTTP Request or Read File node), or remove those networks.`,
			};
		case 'media_unreachable':
			// Since 26-sep-2026 the API looks at the media link once, before ANY network is tried,
			// and names the reason (403/404, a Drive/Dropbox page, an empty file, http://).
			return {
				message: serverMsg || 'PostWire could not download the media',
				description: `Nothing was published. The link must open without a login: a file, a Google Drive / Dropbox / SharePoint link shared with "anyone with the link", or a page that names its video or image. Or set 'Media' to "Binary File" (after an HTTP Request or Read File node) and PostWire hosts it for you.`,
			};
		case 'invalid_credentials':
			return {
				message: serverMsg || 'Those account details were not accepted',
				description: 'Check the value named in the message and connect the account again in the PostWire dashboard.',
			};
		case 'bad_request':
			return {
				message: serverMsg || 'PostWire could not read the request',
				description: "Check 'Networks' has at least one network and that expressions resolve to the expected values (open the input panel to see them).",
			};
		case 'too_long':
			return {
				message: serverMsg || 'The post is too long for this network',
				description: `Shorten the text, or switch 'Content' to Smart Distribute so each network gets a version written to its own limit.`,
			};
		case 'limit_reached':
		case 'quota_exhausted':
			return {
				message: serverMsg || 'Monthly post limit reached',
				description: `Nothing more will publish this month on the current plan. Upgrade at ${upgrade} — a post counts once per network.`,
			};
		// A pause, not the month's limit: upgrading is not the fix, waiting is.
		case 'daily_limit':
		case 'throttled': {
			const until = typeof body?.resets_at === 'string' ? ` (${body.resets_at})` : '';
			return {
				message: serverMsg || 'PostWire paused publishing for a while',
				description: `This is temporary: publishing resumes ${code === 'daily_limit' ? 'at 00:00 UTC' : 'at the next full hour'}${until}. Then send again only the networks that failed; the ones marked ok are already out.`,
			};
		}
		case 'brand_limit_reached':
			return {
				message: serverMsg || 'Brand limit reached',
				description: `Add the account to an existing brand, or upgrade for more brands: ${upgrade}`,
			};
		case 'duplicate_post':
			return {
				message: serverMsg || 'This post was already published',
				description: `PostWire received the exact same post moments ago (usually n8n retrying the step) and did not publish it twice. If the repeat is deliberate, change the text or set 'Idempotency Key' in Options.`,
			};
		case 'preview_key':
		case 'email_unverified':
		case 'unverified':
			return {
				message: serverMsg || 'This API key cannot publish yet',
				description: `Confirm your email from the PostWire signup message, then copy the key shown in ${DASHBOARD} → API & MCP into the credential.`,
			};
		case 'unknown_endpoint':
			return {
				message: serverMsg,
				description: 'Update the n8n-nodes-postwire package to the latest version (Settings → Community nodes).',
			};
		// X (Twitter) is a pay-per-use add-on of the paid plans (Oct 2026).
		case 'bad_x_thread':
			return {
				message: serverMsg || 'The X thread or reply cannot be published',
				description: `Nothing was published to any network. Each X post must be text, at most 280 characters as X counts them (a link counts 23, an emoji 2), and a thread has at most 25 posts after the first. Fix 'Thread', 'X Thread', 'X Reply' or 'First Comment' in Options, or the drafts.`,
			};
		case 'bad_thread':
			return {
				message: serverMsg || 'The Bluesky or Mastodon thread cannot be published',
				description: `Nothing was published to any network. A Bluesky or Mastodon thread has at most 10 posts in all, each one text and within the network's limit (Bluesky 300 characters, Mastodon 500 or the server's own), and so does a first comment. Shorten or remove posts in Options → 'Thread' or 'First Comment', or turn on 'Split Long Text Into a Thread'.`,
			};
		case 'x_credits_required':
			return {
				message: serverMsg || 'Not enough X credits',
				description: `Each X post uses X credits (1, or 10 with a link; every post of a thread counts). Nothing was published. Top up in ${DASHBOARD}#x, or remove X from 'Networks'.`,
			};
		case 'x_paid_plan_required':
			return {
				message: serverMsg || 'X needs a paid plan',
				description: `Posting to X is part of the paid plans (not Free or the trial). Upgrade at ${upgrade}, or remove X from 'Networks'.`,
			};
		case 'x_daily_limit':
			return {
				message: serverMsg || "This account reached today's X limit",
				description: 'Nothing was sent and no X credits were used. The limit resets at 00:00 UTC; schedule the post for later with Post → Schedule.',
			};
		case 'x_unavailable':
		case 'x_reconnect':
			return {
				message: serverMsg || 'X is not available for this post',
				description: `Reconnect X in ${DASHBOARD} → Accounts and run the step again.`,
			};
		// Approvals and limits per API key (Oct 2026).
		case 'key_network_not_allowed':
		case 'key_brand_not_allowed':
		case 'key_monthly_cap_reached':
			return {
				message: serverMsg || 'This API key is not allowed to make this post',
				description: `The account owner set limits on this API key (networks, brands or a monthly cap). Nothing was published. They can be changed in ${DASHBOARD} → API & MCP → Limits.`,
			};
		case 'governance_unavailable':
			return {
				message: serverMsg || 'PostWire could not check the approval rules',
				description: 'Nothing was published. Run the step again in a minute (enable "Retry On Fail" in the node settings).',
			};
		// Teams (Oct 2026): an API key acts with the role of the member who created it.
		case 'role_forbidden':
		case 'seat_read_only':
			return {
				message: serverMsg || 'Your role in this PostWire workspace cannot do this',
				description: `The key in this credential belongs to a team member whose role does not allow it. Ask an admin of the workspace to change the role (${DASHBOARD} → Settings → Team), or use a key created by a member who can.`,
			};
		case 'brand_restricted':
			return {
				message: serverMsg || 'This key can only work with some brands',
				description: `Pick one of the brands this team member was given in 'Brand', or ask an admin to add the brand to the member (${DASHBOARD} → Settings → Team).`,
			};
		case 'workspace_forbidden':
			return {
				message: serverMsg || 'This key cannot act in that workspace',
				description: 'An API key belongs to the workspace it was created in. Create a key inside the workspace you want to post for, and put it in the credential.',
			};
		// Scheduling
		case 'no_free_slot':
			return {
				message: serverMsg || 'No free queue slot',
				description: `Every queue slot of these networks is taken for the next 28 days. Add queue slots to the brand in the PostWire dashboard, or set 'When' to "At a Specific Time".`,
			};
		case 'bad_timezone':
			return {
				message: serverMsg || 'Unknown time zone',
				description: "Use an IANA name such as America/New_York or Europe/Madrid in Options → Timezone.",
			};
		case 'ambiguous_brand':
			return {
				message: serverMsg || 'That network is connected in more than one brand',
				description: "Pick the brand in Options → Brand, so PostWire knows which account to post from.",
			};
		// Webhooks (PostWire Trigger)
		case 'bad_url':
			return {
				message: serverMsg || 'PostWire cannot call this n8n webhook URL',
				description:
					"PostWire only calls public https addresses. Set n8n's WEBHOOK_URL to the public https address of this instance (or use a tunnel such as n8n's --tunnel or Cloudflare Tunnel), then activate the workflow again.",
			};
		case 'too_many':
			return {
				message: serverMsg || 'This PostWire account already has 5 webhook endpoints',
				description: `Delete an endpoint you no longer use (${DASHBOARD} → API & MCP → Webhooks), or deactivate another workflow with a PostWire Trigger, then activate this one again.`,
			};
		case 'webhooks_unavailable':
			return {
				message: serverMsg || 'Webhooks are not available right now',
				description: 'Try activating the workflow again in a few minutes.',
			};
		case 'too_large':
			return {
				message: serverMsg || 'The file is too large',
				description: 'PostWire takes files up to 1 GB. Export a shorter or more compressed version (H.264 MP4, 1080p).',
			};
	}
	if (status === 401)
		return {
			message: 'PostWire did not accept the API key',
			description: `Open the PostWire credential, paste a key from ${DASHBOARD} → API & MCP, and press Test.`,
		};
	if (status === 429)
		return {
			message: serverMsg || 'Too many requests',
			description:
				'PostWire rate-limits bursts, and AI drafts are capped per day by plan (Free 15, Starter 60, Pro 300). Wait a minute, or add a Wait node between items.',
		};
	if (status && status >= 500)
		return {
			message: serverMsg || `PostWire answered ${status}`,
			description: 'A temporary server-side issue. Enable "Retry On Fail" in the node settings, or run it again in a minute.',
		};
	return { message: serverMsg || `PostWire answered ${status ?? 'with an unexpected response'}`, description: '' };
}

/**
 * A sentence for one network that failed inside a publish that otherwise went through. These come
 * from the networks themselves, so they are matched on text rather than a code.
 */
export function hintFor(platform: string, error: string, code?: string): string | undefined {
	if (code) {
		const d = describeFailure(code, { platforms: [platform] });
		if (d.description) return d.description;
	}
	const e = error.toLowerCase();
	if (/could not fetch|could not download|unreachable/.test(e) && /drive\.google|dropbox|web page|html/.test(e))
		return describeFailure('media_unreachable', {}).description;
	if (/could not fetch|invalid media url|failed to download|download.*(fail|error)|url.*(unreachable|not accessible)/.test(e))
		return `${nameOf(platform)} could not download the media. It must be a public https link to the file itself (not a share page, no login). Set 'Media' to "Binary File" to let PostWire host it.`;
	if (/must be https/.test(e)) return `Use an https:// media link.`;
	if (/still processing|processing after/.test(e))
		return `${nameOf(platform)} was still processing the video. Shorter or smaller files (H.264 MP4, under ~100 MB) process faster; retry in a few minutes.`;
	if (/media upload has failed|unsupported|format|codec|aspect ratio/.test(e))
		return `${nameOf(platform)} rejected the file itself. Use H.264 MP4 with AAC audio, 9:16 for Reels/TikTok/Shorts, under 90 seconds for Reels.`;
	if (/privacy_level/.test(e))
		return `This TikTok account does not allow that visibility. Set Options → Visibility to Public, or change it in the TikTok app.`;
	if (/too many requests|retry after/.test(e))
		return `${nameOf(platform)} is rate-limiting this account. Space posts out with a Wait node.`;
	if (/token|expired|invalid_grant|reconnect|unauthori/.test(e))
		return `The ${nameOf(platform)} connection has expired. Reconnect it in ${DASHBOARD} → Accounts.`;
	return undefined;
}

// --- requests -------------------------------------------------------------------------------

/**
 * Every PostWire call goes through here. The response is read in full rather than thrown, so a
 * refusal reaches the user with the API's own machine-readable code turned into a fix, not a bare
 * "400 Bad Request".
 */
export async function apiRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	itemIndex = 0,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE}${path}`,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		// Also on the OAuth2 credential, which has no headers of its own: the server tells n8n traffic apart by it.
		headers: { 'X-PostWire-Source': 'n8n' },
	};
	if (body) options.body = body;
	if (qs) options.qs = qs;
	let res: { statusCode: number; body: IDataObject };
	try {
		const cred = credentialType.call(this);
		res = (await this.helpers.httpRequestWithAuthentication.call(this, cred, options)) as {
			statusCode: number;
			body: IDataObject;
		};
		// The access token lasts an hour. n8n refreshes it only when the request FAILS with a 401, and this request
		// reads its own errors (ignoreHttpStatusErrors), so on a 401 it is sent once more letting it fail: n8n then
		// refreshes the token and repeats it. Whatever that second answer is, it replaces the first.
		if (cred === CONNECT_CREDENTIAL && res.statusCode === 401) {
			try {
				res = (await this.helpers.httpRequestWithAuthentication.call(this, cred, { ...options, ignoreHttpStatusErrors: false })) as {
					statusCode: number;
					body: IDataObject;
				};
			} catch (retryError) {
				const r = (retryError as { response?: { status?: number; data?: unknown } }).response;
				if (r && typeof r.status === 'number') res = { statusCode: r.status, body: (r.data ?? {}) as IDataObject };
			}
		}
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			itemIndex,
			message: 'Could not reach PostWire',
			description: 'Check the n8n instance can reach https://postwire.io, then run the step again.',
		});
	}
	const data = (typeof res.body === 'object' && res.body !== null ? res.body : {}) as IDataObject;
	if (res.statusCode >= 400) {
		const { message, description } = describeFailure(data.code as string | undefined, data, res.statusCode);
		throw new NodeApiError(this.getNode(), data as JsonObject, {
			itemIndex,
			message,
			description,
			httpCode: String(res.statusCode),
		});
	}
	return data;
}

/** Uploads an n8n binary to PostWire's media storage and returns a publishable URL. */
export async function uploadBinary(
	this: IExecuteFunctions,
	itemIndex: number,
	binaryPropertyName: string,
): Promise<IDataObject> {
	const meta = this.helpers.assertBinaryData(itemIndex, binaryPropertyName);
	const buffer = await this.helpers.getBinaryDataBuffer(itemIndex, binaryPropertyName);
	const contentType = (meta.mimeType || '').split(';')[0].trim().toLowerCase();
	const supported = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm'];
	if (!supported.includes(contentType))
		throw new NodeOperationError(this.getNode(), `The file in '${binaryPropertyName}' is ${contentType || 'of an unknown type'}`, {
			itemIndex,
			description: `PostWire hosts ${supported.join(', ')}. Convert the file first, or check 'Input Binary Field' points at the media and not at another attachment.`,
		});
	if (buffer.length > REMOTE_MEDIA_MAX_BYTES)
		throw new NodeOperationError(this.getNode(), `The file is ${MB(buffer.length)}; PostWire takes files up to ${MB(REMOTE_MEDIA_MAX_BYTES)}`, {
			itemIndex,
			description: 'Export a shorter or more compressed version (H.264 MP4, 1080p is plenty).',
		});

	// Over one storage object's ceiling (50 MB) the API hands out one signed URL per part and serves the parts back as
	// one file (multipart, Oct 2026). Up to 0.3.2 the node refused anything over 50 MB.
	const multipart = buffer.length > UPLOAD_MAX_BYTES;
	const slot = await apiRequest.call(this, 'POST', '/api/media/upload-url', {
		content_type: contentType,
		size_bytes: buffer.length,
		...(multipart ? { multipart: true } : {}),
	}, undefined, itemIndex);
	const parts: Array<{ url: string; start: number; end: number }> =
		multipart && Array.isArray(slot.parts)
			? (slot.parts as IDataObject[]).map((p) => ({ url: p.upload_url as string, start: Number(p.start), end: Number(p.end) }))
			: [{ url: slot.upload_url as string, start: 0, end: buffer.length }];
	for (const [n, part] of parts.entries()) {
		const put = (await this.helpers.httpRequest({
			method: 'PUT',
			url: part.url,
			body: buffer.subarray(part.start, part.end),
			headers: { 'content-type': contentType },
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		})) as { statusCode: number };
		if (put.statusCode >= 400)
			throw new NodeOperationError(
				this.getNode(),
				`The upload to PostWire storage answered ${put.statusCode}${parts.length > 1 ? ` (part ${n + 1} of ${parts.length})` : ''}`,
				{ itemIndex, description: 'Run the step again; an upload slot is valid for a short time only.' },
			);
	}
	return await apiRequest.call(this, 'GET', '/api/media/finalize', undefined, { path: slot.path }, itemIndex);
}

/**
 * Minutes to ADD to a local wall-clock time to get UTC, for an IANA zone on a given date — the
 * same convention as JavaScript's getTimezoneOffset(), which is what PostWire's week planner
 * expects. Lima → 300, Madrid in summer → -120.
 */
export function tzOffsetMinutes(timeZone: string, at: Date = new Date()): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(at);
	const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
	const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
	return Math.round((at.getTime() - asUtc) / 60000);
}

/**
 * 'Publish At' as an instant. A value that carries its zone (Z or an offset) is that instant; one that does not — what
 * the date picker gives, or a sheet or webhook — is a wall-clock time in `timeZone`, never in the zone of the server
 * n8n runs on. Returns null when it is not a real date (31 February included).
 */
export function publishInstant(value: unknown, timeZone: string): string | null {
	const iso = (ms: number) => (Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : null);
	if (typeof value === 'number') return iso(value);
	// A Date, or the Luxon DateTime an expression such as {{ $now.plus(1, 'day') }} gives: already an instant.
	if (value && typeof value === 'object') return iso(Number(value.valueOf()));
	const s = String(value ?? '').trim();
	const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
	if (day) {
		const d = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3]));
		if (d.getUTCMonth() !== +day[2] - 1 || d.getUTCDate() !== +day[3]) return null;
	}
	const zoned = /(\dz|gmt|utc|\b[ecmp][sd]t|:\d{2}(\.\d+)?\s*(gmt|utc)?\s*[+-]\d{2}:?\d{2})(\s*\(.*\))?$/i;
	if (zoned.test(s)) return iso(Date.parse(s));
	const wall = Date.parse(day ? (s.length === 10 ? s : `${s.replace(/^(.{10})\s+/, '$1T')}Z`) : `${s} UTC`);
	if (!Number.isFinite(wall)) return null;
	// The offset on each side of the time: equal except around a clock change, where the one that gives the same wall
	// clock back is right. An hour that the change skips moves forward, as clocks do.
	const offsets = [-86400000, 86400000].map((d) => tzOffsetMinutes(timeZone, new Date(wall + d)));
	const right = offsets.find((o) => tzOffsetMinutes(timeZone, new Date(wall + o * 60000)) === o);
	return iso(wall + (right ?? Math.max(...offsets)) * 60000);
}

/** A readable one-block preview of the drafts, for Slack/Telegram/email approval steps. */
export function draftsPreview(drafts: IDataObject): string {
	return Object.entries(drafts || {})
		.map(([p, d]) => {
			const draft = (d || {}) as IDataObject;
			const title = draft.title ? `${draft.title as string}\n` : '';
			return `*${nameOf(p)}*\n${title}${(draft.text as string) || ''}`;
		})
		.join('\n\n');
}

/**
 * Smart Distribute, with up to two retries for any network the writer left empty. The model occasionally
 * returns a blank draft for one network (seen live on 26-sep for LinkedIn in a 4-network batch);
 * without the retry that network would then be refused as "no text" at publish time.
 */
export async function generateDrafts(
	this: IExecuteFunctions,
	itemIndex: number,
	body: { prompt: string; platforms: string[]; media_url?: string; brand_voice?: string },
): Promise<{ drafts: IDataObject; missing: string[]; nextStep?: IDataObject }> {
	const first = await apiRequest.call(this, 'POST', '/api/generate', body as unknown as IDataObject, undefined, itemIndex);
	// Since 3-nov-2026 the API says when the drafts are for networks this account has not connected (next_step,
	// not_connected, connect_urls): drafts are never published, and nothing in the output said so.
	const nextStep = first.next_step
		? ({ next_step: first.next_step, not_connected: first.not_connected, connect_urls: first.connect_urls } as IDataObject)
		: undefined;
	const drafts = { ...((first.drafts as IDataObject) || {}) };
	const empty = () => body.platforms.filter((p) => !String((drafts[p] as IDataObject)?.text ?? '').trim());
	let missing = empty();
	// Two more tries at most, each only for the networks still empty: measured on 26-sep, a lone
	// LinkedIn request came back empty in 2 of 4 attempts, so one retry still left ~25 % empty.
	for (let attempt = 0; attempt < 2 && missing.length; attempt++) {
		const again = await apiRequest.call(
			this,
			'POST',
			'/api/generate',
			{ ...body, platforms: missing } as unknown as IDataObject,
			undefined,
			itemIndex,
		);
		for (const p of missing) {
			const d = (again.drafts as IDataObject)?.[p] as IDataObject | undefined;
			if (d && String(d.text ?? '').trim()) drafts[p] = d;
		}
		missing = empty();
	}
	return { drafts, missing, ...(nextStep ? { nextStep } : {}) };
}
