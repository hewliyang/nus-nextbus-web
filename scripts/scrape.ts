import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	jwtExp,
	routeCandidates,
	toRouteStops,
	type PickupPoint,
	type RouteStop
} from './lib/nextbus.ts';

const DATA_PATH = join(dirname(dirname(fileURLToPath(import.meta.url))), 'src', 'lib', 'data');
const TOKEN_KEY = 'nextbus:esb-token';
const REFRESH_SKEW_S = 6 * 60 * 60;

function required(name: string): string {
	const value = process.env[name];
	if (!value) {
		console.error(`Missing required env var ${name} (see .env.example)`);
		process.exit(1);
	}
	return value;
}

const BASE = required('NEXTBUS_BASE').replace(/\/+$/, '');
const API_KEY = required('NEXTBUS_API_KEY');
const APP_VERSION = required('NEXTBUS_APP_VERSION');
const USER_ID = required('NEXTBUS_USER_ID');
const DEVICE_ID = required('NEXTBUS_DEVICE_ID');
// `??`, not `||`: an unset GH secret arrives as "" and is passed through as-is.
const DOMAIN = process.env.NEXTBUS_DOMAIN ?? 'PUBLIC';
const SEED_TOKEN = required('NEXTBUS_ESB_TOKEN');
const USER_AGENT = required('NEXTBUS_USER_AGENT');
const IP_ADDR = required('NEXTBUS_IP_ADDR');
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

type EsbResponse = { code?: string; msg?: string; data?: any };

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

async function kvGetToken(): Promise<string | null> {
	const result = await kvCommand(['GET', TOKEN_KEY]);
	return typeof result === 'string' && result ? result : null;
}

async function kvSetToken(token: string): Promise<void> {
	await kvCommand(['SET', TOKEN_KEY, token]);
}

async function esbPost(
	url: string,
	token: string,
	extra: Record<string, string> = {}
): Promise<EsbResponse> {
	const res = await fetch(url, {
		method: 'POST',
		headers: {
			'x-api-key': API_KEY,
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json; charset=utf-8',
			'User-Agent': USER_AGENT
		},
		body: JSON.stringify({
			token,
			userid: USER_ID,
			domain: DOMAIN,
			deviceid: DEVICE_ID,
			ipaddr: IP_ADDR,
			version: APP_VERSION,
			...extra
		}),
		signal: AbortSignal.timeout(30_000)
	});
	return (await res.json()) as EsbResponse;
}

class Session {
	token: string;

	constructor(token: string) {
		this.token = token;
	}

	async refresh(): Promise<void> {
		const body = await esbPost(`${BASE}/univus/api/univus/refresh-token`, this.token);
		const token = body.data?.token;
		if (body.code !== '00000' || !token) {
			throw new Error(`refresh-token failed: ${body.code} ${body.msg}`);
		}
		this.token = token;
		await kvSetToken(token);
	}

	async proxy(endpoint: string, extra?: Record<string, string>): Promise<any> {
		const post = () => esbPost(`${BASE}/univus/api/bus-proxy/${endpoint}`, this.token, extra);
		let body = await post();
		if (body.code !== '00000') {
			await this.refresh();
			body = await post();
		}
		if (body.code !== '00000') {
			throw new Error(`${endpoint} failed: ${body.code} ${body.msg}`);
		}
		return body.data;
	}
}

async function resolveSession(): Promise<Session> {
	const session = new Session((await kvGetToken()) || SEED_TOKEN);
	if (jwtExp(session.token) - Date.now() / 1000 < REFRESH_SKEW_S) {
		await session.refresh();
	}
	return session;
}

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
	session: Session,
	uniqueStops: Set<string>
): Promise<Record<string, RouteStop[]>> {
	// ServiceDescription is not exposed on bus-proxy; probe known + previously
	// scraped route codes via pickup-point instead.
	const routes: Record<string, RouteStop[]> = {};
	for (const route of routeCandidates(existingRouteKeys())) {
		const data = await session.proxy('pickup-point', { route_code: route });
		const points: PickupPoint[] = data.pickuppoint || [];
		if (!points.length) continue;
		routes[route] = toRouteStops(points, uniqueStops);
	}
	return routes;
}

const session = await resolveSession();
const stops: Stop[] = (await session.proxy('bus-stops')).busstops;
const routes = await scrapeRoutes(session, new Set(stops.map((stop) => stop.name)));

writeJson(stops, 'stops');
writeJson(routes, 'routes');
