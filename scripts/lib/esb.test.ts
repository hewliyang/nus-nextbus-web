import { describe, expect, it } from 'vite-plus/test';
import {
	normalizeAppVersion,
	parsePlayStoreVersion,
	PLAY_STORE_URL,
	versionBuild
} from '../../src/lib/server/nextbus-version.ts';
import { EsbClient, TOKEN_KEY, USER_KEY, VERSION_KEY, type EsbConfig, type Kv } from './esb.ts';

const NOW = 1_800_000_000_000;
const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;
const FRESH = jwt(NOW / 1000 + 24 * 3600);
const STALE = jwt(NOW / 1000 + 60);

const cfg: EsbConfig = {
	base: 'https://esb.test',
	apiKey: 'key',
	appVersion: 'univus_android_2.60.8_147',
	appBuild: '',
	userId: '',
	deviceId: 'dev',
	domain: 'PUBLIC',
	seedToken: '',
	userAgent: 'ua',
	ipAddr: '1.2.3.4'
};

type Call = { url: string; headers: Record<string, string>; body: any };

function memoryKv(initial: Record<string, string> = {}): Kv & { data: Record<string, string> } {
	const data = { ...initial };
	return {
		data,
		async get(key) {
			return data[key] || null;
		},
		async set(key, value) {
			data[key] = value;
		}
	};
}

/** Fake fetch routing by URL path; each handler gets the parsed body. */
function fakeFetch(handlers: Record<string, (body: any) => unknown>, calls: Call[]): typeof fetch {
	return (async (input: string, init?: RequestInit) => {
		const url = input;
		const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
		calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body });
		const key = Object.keys(handlers).find((k) => url.endsWith(k));
		if (!key) throw new Error(`unexpected fetch ${url}`);
		const out = handlers[key](body);
		if (typeof out === 'string') return new Response(out);
		return Response.json(out);
	}) as typeof fetch;
}

const ok = (data: unknown) => ({ code: '00000', data });
const paths = (calls: Call[]) => calls.map((c) => new URL(c.url).pathname);

describe('version helpers', () => {
	it('normalizes like the server', () => {
		expect(normalizeAppVersion('univus_android_2.60.8_147')).toBe('univus_android_2.60.8_147');
		expect(normalizeAppVersion('v2.60.8')).toBe('univus_android_2.60.8_999');
		expect(normalizeAppVersion('2.60.8', ' 150 ')).toBe('univus_android_2.60.8_150');
		expect(normalizeAppVersion('  ')).toBe('');
	});

	it('extracts the build suffix and the Play Store versionName', () => {
		expect(versionBuild('univus_android_2.60.8_147')).toBe('147');
		expect(versionBuild('univus_android_2.60.8')).toBeUndefined();
		expect(parsePlayStoreVersion('x,[[["2.61.0"]],y')).toBe('2.61.0');
		expect(parsePlayStoreVersion('<html>')).toBeNull();
	});
});

describe('EsbClient', () => {
	it('mints a PUBLIC guest token when nothing is stored', async () => {
		const calls: Call[] = [];
		const kv = memoryKv();
		const client = new EsbClient(
			cfg,
			kv,
			fakeFetch(
				{
					'/get-access-token': () => ok({ token: FRESH, userid: 'guest-1' }),
					'/bus-stops': () => ok({ busstops: [] })
				},
				calls
			),
			() => NOW
		);
		await client.resolveSession();
		await client.proxy('bus-stops');
		expect(calls[0].headers.Authorization).toBeUndefined();
		expect(calls[0].body).toEqual({ deviceid: 'dev', ipaddr: '1.2.3.4', version: cfg.appVersion });
		expect(calls[1].body).toMatchObject({ token: FRESH, userid: 'guest-1', domain: 'PUBLIC' });
		expect(kv.data).toEqual({ [TOKEN_KEY]: FRESH, [USER_KEY]: 'guest-1' });
	});

	it('uses a cached KV version and fresh stored token without calling upstream', async () => {
		const calls: Call[] = [];
		const kv = memoryKv({
			[VERSION_KEY]: 'univus_android_2.61.0_150',
			[TOKEN_KEY]: FRESH,
			[USER_KEY]: 'u'
		});
		const client = new EsbClient(cfg, kv, fakeFetch({}, calls), () => NOW);
		await client.resolveSession();
		expect(calls).toEqual([]);
		expect(client.esbBody()).toMatchObject({ version: 'univus_android_2.61.0_150', userid: 'u' });
	});

	it('falls back to minting when refresh of a stale seed fails', async () => {
		const calls: Call[] = [];
		const kv = memoryKv();
		const client = new EsbClient(
			{ ...cfg, seedToken: STALE, userId: 'seed-user' },
			kv,
			fakeFetch(
				{
					'/refresh-token': () => ({ code: '40001', msg: 'expired' }),
					'/get-access-token': () => ok({ token: FRESH })
				},
				calls
			),
			() => NOW
		);
		await client.resolveSession();
		expect(paths(calls)).toEqual([
			'/univus/api/univus/refresh-token',
			'/univus/api/univus-public/mobile/get-access-token'
		]);
		expect(client.token).toBe(FRESH);
		expect(client.sessionUserId).toBe('seed-user');
	});

	it('bumps the version from the Play Store on 10009, keeping the build code', async () => {
		const calls: Call[] = [];
		const kv = memoryKv({ [TOKEN_KEY]: FRESH, [USER_KEY]: 'u' });
		let version = '';
		const client = new EsbClient(
			cfg,
			kv,
			fakeFetch(
				{
					'/bus-stops': (b) =>
						b.version === 'univus_android_2.61.0_147'
							? ok({ busstops: ['s'] })
							: { code: '10009', msg: 'update app' },
					'/get-access-token': (b) => {
						version = b.version;
						return ok({ token: FRESH, userid: 'u2' });
					},
					[PLAY_STORE_URL.slice(PLAY_STORE_URL.indexOf('/store'))]: () =>
						'<script>[[["2.61.0"]],[[[33]]]</script>'
				},
				calls
			),
			() => NOW
		);
		await client.resolveSession();
		expect(await client.proxy('bus-stops')).toEqual({ busstops: ['s'] });
		expect(version).toBe('univus_android_2.61.0_147');
		expect(kv.data[VERSION_KEY]).toBe('univus_android_2.61.0_147');
		expect(paths(calls)).toEqual([
			'/univus/api/bus-proxy/bus-stops',
			'/store/apps/details',
			'/univus/api/univus-public/mobile/get-access-token',
			'/univus/api/bus-proxy/bus-stops'
		]);
	});

	it('uses NEXTBUS_APP_BUILD when the current version has no build code', async () => {
		const client = new EsbClient(
			{ ...cfg, appVersion: 'univus_android_2.60.8', appBuild: '151' },
			memoryKv(),
			fakeFetch(
				{ '/store/apps/details?id=sg.edu.nus.univus&hl=en&gl=SG': () => '[[["2.61.0"]]' },
				[]
			),
			() => NOW
		);
		expect(await client.bumpAppVersionFromPlay()).toBe('univus_android_2.61.0_151');
	});

	it('prefers a version another process already cached in KV over the Play Store', async () => {
		const calls: Call[] = [];
		const kv = memoryKv({ [VERSION_KEY]: 'univus_android_2.62.0_160' });
		const client = new EsbClient(cfg, kv, fakeFetch({}, calls), () => NOW);
		expect(await client.bumpAppVersionFromPlay()).toBe('univus_android_2.62.0_160');
		expect(calls).toEqual([]);
	});

	it('only bumps once per mint, then reports the failure', async () => {
		const calls: Call[] = [];
		const client = new EsbClient(
			cfg,
			memoryKv(),
			fakeFetch(
				{
					'/get-access-token': () => ({ code: '10009', msg: 'update app' }),
					'/store/apps/details?id=sg.edu.nus.univus&hl=en&gl=SG': () => '[[["2.61.0"]]'
				},
				calls
			),
			() => NOW
		);
		await expect(client.resolveSession()).rejects.toThrow(
			'get-access-token failed: 10009 update app'
		);
		expect(calls).toHaveLength(3);
	});

	it('refreshes and retries once on other proxy errors', async () => {
		const calls: Call[] = [];
		let n = 0;
		const client = new EsbClient(
			cfg,
			memoryKv({ [TOKEN_KEY]: FRESH, [USER_KEY]: 'u' }),
			fakeFetch(
				{
					'/pickup-point': () => (n++ ? { code: '50000', msg: 'boom' } : { code: '40001' }),
					'/refresh-token': () => ok({ token: FRESH })
				},
				calls
			),
			() => NOW
		);
		await client.resolveSession();
		await expect(client.proxy('pickup-point', { route_code: 'A1' })).rejects.toThrow(
			'pickup-point failed: 50000 boom'
		);
		expect(calls[0].body.route_code).toBe('A1');
		expect(paths(calls)).toEqual([
			'/univus/api/bus-proxy/pickup-point',
			'/univus/api/univus/refresh-token',
			'/univus/api/bus-proxy/pickup-point'
		]);
	});
});
