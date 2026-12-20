import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeAppVersion } from '../src/lib/server/nextbus-version.ts';
import { EsbClient, type Kv } from './lib/esb.ts';
import { routeCandidates, toRouteStops, type PickupPoint, type RouteStop } from './lib/nextbus.ts';

const DATA_PATH = join(dirname(dirname(fileURLToPath(import.meta.url))), 'src', 'lib', 'data');

function required(name: string): string {
	const value = process.env[name];
	if (!value) {
		console.error(`Missing required env var ${name} (see .env.example)`);
		process.exit(1);
	}
	return value;
}

const appBuild = (process.env.NEXTBUS_APP_BUILD || '').trim();
const base = required('NEXTBUS_BASE').replace(/\/+$/, '');
const apiKey = required('NEXTBUS_API_KEY');
const appVersion = normalizeAppVersion(required('NEXTBUS_APP_VERSION'), appBuild);
const deviceId = required('NEXTBUS_DEVICE_ID');
const userAgent = required('NEXTBUS_USER_AGENT');
const ipAddr = required('NEXTBUS_IP_ADDR');
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

type Stop = {
	caption: string;
	name: string;
	LongName: string;
	ShortName: string;
	latitude: number;
	longitude: number;
};

// Upstash REST: POST the command as a JSON array, reply is { result }.
async function kvCommand(command: string[]): Promise<unknown> {
	if (!KV_URL || !KV_TOKEN) return null;
	const res = await fetch(KV_URL, {
		method: 'POST',
		headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(command),
		signal: AbortSignal.timeout(20_000)
	});
	if (!res.ok) throw new Error(`KV ${command[0]} failed: ${res.status} ${res.statusText}`);
	return ((await res.json()) as { result?: unknown }).result ?? null;
}

const kv: Kv = {
	async get(key) {
		const result = await kvCommand(['GET', key]);
		return typeof result === 'string' && result ? result : null;
	},
	async set(key, value) {
		await kvCommand(['SET', key, value]);
	}
};

function writeJson(data: unknown, filename: string): void {
	// Tabs match `vp fmt`, so the weekly commit doesn't fight the formatter.
	writeFileSync(join(DATA_PATH, `${filename}.json`), JSON.stringify(data, null, '\t') + '\n');
}

function existingRouteKeys(): string[] {
	const path = join(DATA_PATH, 'routes.json');
	if (!existsSync(path)) return [];
	return Object.keys(JSON.parse(readFileSync(path, 'utf8')));
}

async function scrapeRoutes(
	client: EsbClient,
	uniqueStops: Set<string>
): Promise<Record<string, RouteStop[]>> {
	// ServiceDescription is not exposed on bus-proxy; probe known + previously
	// scraped route codes via pickup-point instead.
	const routes: Record<string, RouteStop[]> = {};
	for (const route of routeCandidates(existingRouteKeys())) {
		const data = await client.proxy('pickup-point', { route_code: route });
		const points: PickupPoint[] = data.pickuppoint || [];
		if (!points.length) continue;
		routes[route] = toRouteStops(points, uniqueStops);
	}
	return routes;
}

const client = new EsbClient(
	{
		base,
		apiKey,
		appVersion,
		appBuild,
		userId: process.env.NEXTBUS_USER_ID || '',
		deviceId,
		// `??`, not `||`: an unset GH secret arrives as "" and is passed through as-is.
		domain: process.env.NEXTBUS_DOMAIN ?? 'PUBLIC',
		seedToken: process.env.NEXTBUS_ESB_TOKEN || '',
		userAgent,
		ipAddr
	},
	kv
);

await client.resolveSession();
const stops: Stop[] = (await client.proxy('bus-stops')).busstops;
const routes = await scrapeRoutes(client, new Set(stops.map((stop) => stop.name)));

writeJson(stops, 'stops');
writeJson(routes, 'routes');
