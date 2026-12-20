import { redirect, type Actions } from '@sveltejs/kit';
import { nearestStops } from '$lib/geo';
import { NUS_CENTER } from '$lib/routes';
import { parseBookmarks, parseLastLoc, parseLocPref } from '$lib/parse';
import { fetchStopTimings, type StopResult } from '$lib/server/stop-timings';
import type { PageServerLoad } from './$types';

// Double the client's first Nearby page: once the map settles, its centre (the
// ranking cursor) drifts from the saved fix and can swap in a 4th or 5th stop.
const NEARBY_COUNT = 6;
const STARRED_COUNT = 6;
// Never hold the HTML hostage to a slow upstream: anything not back by then is
// fetched by the client as before.
const PREFETCH_BUDGET_MS = 900;

export const load: PageServerLoad = async ({ cookies, url, isDataRequest, untrack }) => {
	const locPref = parseLocPref(cookies.get('locpref'));
	const initialLoc = locPref === 'off' ? null : parseLastLoc(cookies.get('lastloc'));

	// Client-side navigations already have the live timings store; only the first
	// document load benefits from arrivals in the HTML. untrack: switching tabs
	// (?view=…) must not re-run this load.
	const view = untrack(() => url.searchParams.get('view'));
	if (isDataRequest || view === 'routes') return { initialLoc, prefetched: {} };

	const codes =
		view === 'starred'
			? parseBookmarks(cookies.get('bookmarks') || '[]')
					.slice(0, STARRED_COUNT)
					.map((b) => b.name)
			: nearestStops(
					initialLoc?.lat ?? NUS_CENTER[1],
					initialLoc?.lng ?? NUS_CENTER[0],
					NEARBY_COUNT
				).map((s) => s.name);

	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<null>(
		(resolve) => (timer = setTimeout(resolve, PREFETCH_BUDGET_MS, null))
	);
	const results = await Promise.all(
		codes.map((code) => Promise.race([fetchStopTimings(code).catch(() => null), deadline]))
	);
	clearTimeout(timer);

	const prefetched: Record<string, StopResult> = {};
	codes.forEach((code, i) => {
		const r = results[i];
		if (r && !r.degraded) prefetched[code] = r;
	});
	return { initialLoc, prefetched };
};

export const actions: Actions = {
	setTheme: async ({ url, cookies }) => {
		const theme = url.searchParams.get('theme');
		const redirectTo = url.searchParams.get('redirectTo');

		if (theme) {
			cookies.set('colortheme', theme, {
				path: '/',
				maxAge: 60 * 60 * 24 * 365
			});
		}

		throw redirect(303, redirectTo ?? '/');
	}
};
