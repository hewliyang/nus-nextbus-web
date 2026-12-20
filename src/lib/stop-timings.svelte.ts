import type { BusStopTiming } from '$lib/types';

export type StopResponse = { etas: BusStopTiming; degraded: boolean };
const POLL_MS = 20_000;
// Server-rendered arrivals younger than this aren't refetched on mount.
const FRESH_MS = 15_000;

// Requests in flight across all stops, so the map can wait for arrivals first.
let inflight = 0;
const idleWaiters = new Set<() => void>();

/**
 * Resolves once no arrivals request is in flight (or after maxWaitMs). Waits one
 * macrotask first so sibling components' mount effects can start their fetches.
 */
export function timingsIdle(maxWaitMs: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(() => {
			if (inflight === 0) return resolve();
			const done = () => {
				idleWaiters.delete(done);
				clearTimeout(timer);
				resolve();
			};
			const timer = setTimeout(done, maxWaitMs);
			idleWaiters.add(done);
		}, 0);
	});
}

// `refreshing` remembers the previous outcome so a retry after a failure keeps
// reporting it until the retry lands.
export type TimingsStatus =
	| { kind: 'loading' }
	| { kind: 'ready' }
	| { kind: 'refreshing'; after: 'ready' | 'error' }
	| { kind: 'error' };

export class StopTimingsState {
	data = $state<StopResponse | null>(null);
	status = $state<TimingsStatus>({ kind: 'loading' });
	readonly code: string;

	#subscribers = 0;
	#request: Promise<void> | null = null;
	#fetchedAt = 0;

	constructor(code: string) {
		this.code = code;
	}

	get active(): boolean {
		return this.#subscribers > 0;
	}

	get loading(): boolean {
		return this.status.kind === 'loading';
	}

	get refreshing(): boolean {
		return this.status.kind === 'loading' || this.status.kind === 'refreshing';
	}

	get failed(): boolean {
		return (
			this.status.kind === 'error' ||
			(this.status.kind === 'refreshing' && this.status.after === 'error')
		);
	}

	get fresh(): boolean {
		return Date.now() - this.#fetchedAt < FRESH_MS;
	}

	/** Adopt server-rendered arrivals so the first paint has them and mount skips a refetch. */
	seed(result: StopResponse): void {
		if (this.data) return;
		this.data = result;
		this.status = { kind: 'ready' };
		this.#fetchedAt = Date.now();
	}

	acquire(): () => void {
		this.#subscribers += 1;
		if (this.#subscribers === 1) polling.activate(this);
		return () => {
			this.#subscribers = Math.max(0, this.#subscribers - 1);
			if (this.#subscribers === 0) polling.deactivate();
		};
	}

	refresh(): Promise<void> {
		if (this.#request) return this.#request;
		if (this.status.kind !== 'loading') {
			this.status = { kind: 'refreshing', after: this.failed ? 'error' : 'ready' };
		}
		inflight += 1;
		this.#request = (async () => {
			try {
				const response = await fetch(`/api/stop/${encodeURIComponent(this.code)}`);
				if (!response.ok) throw new Error(`Stop timings request failed: ${response.status}`);
				this.data = await response.json();
				this.#fetchedAt = Date.now();
				this.status = { kind: 'ready' };
			} catch {
				this.status = { kind: 'error' };
			} finally {
				this.#request = null;
				inflight -= 1;
				if (inflight === 0) for (const done of [...idleWaiters]) done();
			}
		})();
		return this.#request;
	}
}

class StopTimingsPolling {
	#states = new Map<string, StopTimingsState>();
	#timer: ReturnType<typeof setInterval> | null = null;
	#listening = false;

	get(code: string): StopTimingsState {
		let state = this.#states.get(code);
		if (!state) {
			state = new StopTimingsState(code);
			this.#states.set(code, state);
		}
		return state;
	}

	activate(state: StopTimingsState): void {
		if (!state.fresh) void state.refresh();
		if (this.#timer === null) this.#timer = setInterval(() => this.#refreshActive(), POLL_MS);
		if (!this.#listening) {
			document.addEventListener('visibilitychange', this.#onVisibilityChange);
			this.#listening = true;
		}
	}

	deactivate(): void {
		if ([...this.#states.values()].some((state) => state.active)) return;
		if (this.#timer !== null) clearInterval(this.#timer);
		this.#timer = null;
		if (this.#listening) document.removeEventListener('visibilitychange', this.#onVisibilityChange);
		this.#listening = false;
	}

	#refreshActive = (): void => {
		if (document.hidden) return;
		for (const state of this.#states.values()) {
			if (state.active) void state.refresh();
		}
	};

	#onVisibilityChange = (): void => {
		if (!document.hidden) this.#refreshActive();
	};
}

const polling = new StopTimingsPolling();

export function stopTimingsState(code: string): StopTimingsState {
	return polling.get(code);
}
