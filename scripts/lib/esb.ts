import {
	normalizeAppVersion,
	parsePlayStoreVersion,
	PLAY_STORE_URL,
	VERSION_PREFIX,
	versionBuild
} from '../../src/lib/server/nextbus-version.ts';
import { jwtExp } from './nextbus.ts';

export const TOKEN_KEY = 'nextbus:esb-token';
export const USER_KEY = 'nextbus:esb-userid';
export const VERSION_KEY = 'nextbus:app-version';
const REFRESH_SKEW_S = 6 * 60 * 60;
const STALE_VERSION = '10009';

export type EsbConfig = {
	base: string;
	apiKey: string;
	/** Already normalized. */
	appVersion: string;
	/** NEXTBUS_APP_BUILD, used when a Play Store bump has no build suffix to keep. */
	appBuild: string;
	userId: string;
	deviceId: string;
	domain: string;
	seedToken: string;
	userAgent: string;
	ipAddr: string;
};

export type Kv = {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
};

type EsbResponse = { code?: string; msg?: string; data?: any };

export class EsbClient {
	cfg: EsbConfig;
	kv: Kv;
	fetch: typeof fetch;
	now: () => number;
	token = '';
	sessionUserId = '';

	constructor(cfg: EsbConfig, kv: Kv, fetchImpl: typeof fetch = fetch, now = Date.now) {
		this.cfg = { ...cfg };
		this.kv = kv;
		this.fetch = fetchImpl;
		this.now = now;
	}

	headers(token?: string): Record<string, string> {
		const headers: Record<string, string> = {
			'x-api-key': this.cfg.apiKey,
			'Content-Type': 'application/json; charset=utf-8',
			'User-Agent': this.cfg.userAgent
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		return headers;
	}

	esbBody(extra: Record<string, string> = {}): Record<string, string> {
		return {
			token: this.token,
			userid: this.sessionUserId,
			domain: this.cfg.domain,
			deviceid: this.cfg.deviceId,
			ipaddr: this.cfg.ipAddr,
			version: this.cfg.appVersion,
			...extra
		};
	}

	async post(path: string, headers: Record<string, string>, body: object): Promise<EsbResponse> {
		const res = await this.fetch(`${this.cfg.base}${path}`, {
			method: 'POST',
			headers,
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(30_000)
		});
		return (await res.json()) as EsbResponse;
	}

	async fetchPlayStoreVersion(): Promise<string | null> {
		const res = await this.fetch(PLAY_STORE_URL, {
			headers: { 'User-Agent': 'Mozilla/5.0' },
			signal: AbortSignal.timeout(20_000)
		});
		if (!res.ok) return null;
		return parsePlayStoreVersion(await res.text());
	}

	async bumpAppVersionFromPlay(): Promise<string> {
		const cached = await this.kv.get(VERSION_KEY);
		if (cached && cached.startsWith(VERSION_PREFIX)) {
			this.cfg.appVersion = cached;
			return cached;
		}
		const play = await this.fetchPlayStoreVersion();
		if (!play) throw new Error('could not resolve uNivUS version from Play Store');

		// Keep the current build suffix when only the name moved.
		const build = versionBuild(this.cfg.appVersion) || this.cfg.appBuild;
		this.cfg.appVersion = normalizeAppVersion(play, build);
		await this.kv.set(VERSION_KEY, this.cfg.appVersion);
		return this.cfg.appVersion;
	}

	/** Mint a PUBLIC guest token (no prior JWT needed). */
	async mint(allowVersionBump = true): Promise<void> {
		const body = await this.post(
			'/univus/api/univus-public/mobile/get-access-token',
			this.headers(),
			{
				deviceid: this.cfg.deviceId,
				ipaddr: this.cfg.ipAddr,
				version: this.cfg.appVersion
			}
		);
		if (body.code === STALE_VERSION && allowVersionBump) {
			await this.bumpAppVersionFromPlay();
			return this.mint(false);
		}
		const token = body.data?.token;
		const userId = body.data?.userid || this.cfg.userId;
		if (body.code !== '00000' || !token || !userId) {
			throw new Error(`get-access-token failed: ${body.code} ${body.msg}`);
		}
		this.token = token;
		this.sessionUserId = userId;
		this.cfg.userId = userId;
		await this.kv.set(TOKEN_KEY, token);
		await this.kv.set(USER_KEY, userId);
	}

	async refresh(): Promise<void> {
		const body = await this.post(
			'/univus/api/univus/refresh-token',
			this.headers(this.token),
			this.esbBody()
		);
		if (body.code === STALE_VERSION) {
			await this.bumpAppVersionFromPlay();
			return this.mint();
		}
		const token = body.data?.token;
		// Seed / stored JWT may be dead: fall back to a fresh public mint.
		if (body.code !== '00000' || !token) return this.mint();
		const userId = body.data?.userid || this.sessionUserId;
		this.token = token;
		this.sessionUserId = userId;
		await this.kv.set(TOKEN_KEY, token);
		if (userId) await this.kv.set(USER_KEY, userId);
	}

	async resolveSession(): Promise<void> {
		const cachedVersion = await this.kv.get(VERSION_KEY);
		if (cachedVersion && cachedVersion.startsWith(VERSION_PREFIX)) {
			this.cfg.appVersion = cachedVersion;
		}
		this.token = (await this.kv.get(TOKEN_KEY)) || this.cfg.seedToken;
		this.sessionUserId = (await this.kv.get(USER_KEY)) || this.cfg.userId;
		if (!this.token) await this.mint();
		else if (jwtExp(this.token) - this.now() / 1000 < REFRESH_SKEW_S) await this.refresh();
		else if (!this.sessionUserId) await this.mint();
		this.cfg.userId = this.sessionUserId;
	}

	async proxy(endpoint: string, extra?: Record<string, string>): Promise<any> {
		const post = () =>
			this.post(`/univus/api/bus-proxy/${endpoint}`, this.headers(this.token), this.esbBody(extra));
		let body = await post();
		if (body.code === STALE_VERSION) {
			await this.bumpAppVersionFromPlay();
			await this.mint();
			body = await post();
		} else if (body.code !== '00000') {
			await this.refresh();
			body = await post();
		}
		if (body.code !== '00000') {
			throw new Error(`${endpoint} failed: ${body.code} ${body.msg}`);
		}
		return body.data;
	}
}
