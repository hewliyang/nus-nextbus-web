<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { getDistance, nearestStops } from '$lib/geo';
	import { searchBookmarks, searchRoutes, searchStops } from '$lib/search';
	import { setPref } from '$lib/prefs';
	import type { LatLng, LocPref } from '$lib/parse';
	import type { StopResponse } from '$lib/stop-timings.svelte';
	import type { Bookmark } from '$lib/types';
	import {
		NUS_CENTER,
		routeKeysSorted,
		routeStops
	} from '$lib/routes';
	import { Button } from '@ui-sdk/svelte/button';
	import { Input, InputClear, InputGroup } from '@ui-sdk/svelte/input';
	import {
		SegmentedControl,
		SegmentedControlIndicator,
		SegmentedControlItem
	} from '@ui-sdk/svelte/segmented-control';
	import Icon from '$lib/components/Icon.svelte';
	import HomeMap from '$lib/components/HomeMap.svelte';
	import Snackbar from '$lib/components/Snackbar.svelte';
	import StopCard from '$lib/components/StopCard.svelte';
	import RoutesView from '$lib/components/RoutesView.svelte';

	type LocationState =
		| { kind: 'idle' }
		| { kind: 'locating' }
		| { kind: 'granted'; lat: number; lng: number }
		| { kind: 'denied' }
		| { kind: 'unavailable' };
	type SheetDrag =
		| { kind: 'idle' }
		| { kind: 'pressed'; startY: number; startH: number }
		| { kind: 'dragging'; startY: number; startH: number }
		// A drag just ended; the click the browser fires next must not toggle.
		| { kind: 'dropped' };

	type ViewMode = 'stops' | 'starred' | 'routes';

	// Local state stays responsive while URL navigation settles, then re-syncs on URL changes.
	const urlView = $derived.by<ViewMode>(() => {
		const value = $page.url.searchParams.get('view');
		return value === 'routes' || value === 'starred' ? value : 'stops';
	});
	let view = $state<ViewMode>('stops');
	$effect(() => {
		view = urlView;
	});
	const rawRoute = $derived($page.url.searchParams.get('route'));
	const selectedRoute = $derived(rawRoute && routeKeysSorted.includes(rawRoute) ? rawRoute : 'D2');
	// Optional highlighted stop (/?view=routes&route=D2&stop=COM3 from a stop
	// page's route badge) — honoured only when the stop is on the selected route.
	const rawStop = $derived($page.url.searchParams.get('stop'));
	const selectedStop = $derived(
		rawStop && routeStops(selectedRoute).some((s) => s.code === rawStop) ? rawStop : null
	);

	const navOpts = { replaceState: true, noScroll: true, keepFocus: true };
	function setView(v: ViewMode) {
		view = v;
		const u = new URL($page.url);
		if (v === 'stops') u.searchParams.delete('view');
		else u.searchParams.set('view', v);
		goto(u, navOpts);
	}
	function setRoute(r: string) {
		const u = new URL($page.url);
		u.searchParams.set('view', 'routes');
		u.searchParams.set('route', r);
		// The highlight belongs to the route it arrived with — picking another
		// route clears it rather than dimming an unrelated prefix of stops.
		u.searchParams.delete('stop');
		goto(u, navOpts);
	}

	// Server-side hints: the last saved GPS fix (frames the map + ranks Nearby
	// before GPS answers) and arrivals already fetched for the first cards.
	const initialLoc = $page.data.initialLoc as LatLng | null;
	const prefetched = $derived(($page.data.prefetched ?? {}) as Record<string, StopResponse>);

	let loc = $state<LocationState>({ kind: 'idle' });
	const userReal = $derived(loc.kind === 'granted');
	const userLat = $derived(loc.kind === 'granted' ? loc.lat : (initialLoc?.lat ?? NUS_CENTER[1]));
	const userLng = $derived(loc.kind === 'granted' ? loc.lng : (initialLoc?.lng ?? NUS_CENTER[0]));
	let limit = $state(3);
	let mounted = $state(false);
	let desktop = $state(false);
	let loadMoreSentinel = $state<HTMLDivElement>();

	// The crosshair cursor: wherever the map centre settles. The Nearby list
	// ranks around it, so panning the map re-ranks the drawer. Granting location
	// refits the map around the user; that fit's moveend updates the cursor.
	let cursorLat = $state(initialLoc?.lat ?? NUS_CENTER[1]);
	let cursorLng = $state(initialLoc?.lng ?? NUS_CENTER[0]);
	let homeMap: HomeMap | undefined = $state();

	// Recentre button: with a fix, re-frame on it (the fit's moveend pulls the
	// cursor back to the user); without one, ask for location first — the grant
	// path already recentres via the lat/lng-tracking effect in HomeMap.
	function recenterOnUser() {
		if (userReal) homeMap?.recenter();
		else requestLocation();
	}

	const allNearby = $derived(nearestStops(cursorLat, cursorLng, 12));
	const visibleNearby = $derived(allNearby.slice(0, limit));
	const canLoadMore = $derived(limit < allNearby.length);

	// Extend the Nearby list as its tail enters the scroll viewport. Recreating
	// the observer after each batch also fills unusually tall screens without
	// requiring an initial manual interaction.
	$effect(() => {
		void limit;
		if (!mounted || !canLoadMore || !loadMoreSentinel) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) limit = Math.min(limit + 3, allNearby.length);
			},
			{ rootMargin: '0px 0px 160px' }
		);
		observer.observe(loadMoreSentinel);
		return () => observer.disconnect();
	});

	const bookmarks = $derived(($page.data.bookmarks ?? []) as Bookmark[]);
	const starredCodes = $derived(bookmarks.map((bookmark) => bookmark.name));

	// Heading flips to "Near map centre" once the cursor has drifted >150 m from
	// its anchor — the user's real fix, or the campus-centre default before any
	// GPS grant (panning without location must not keep claiming "Nearby").
	const cursorAdrift = $derived(getDistance(cursorLat, cursorLng, userLat, userLng) > 150);

	function requestLocation() {
		if (typeof navigator === 'undefined' || !navigator.geolocation) {
			loc = { kind: 'unavailable' };
			return;
		}
		loc = { kind: 'locating' };
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				// Re-rank Nearby now rather than after the map loads and finishes
				// fitting to the fix (its moveend re-reports ~the same point).
				cursorLat = coords.latitude;
				cursorLng = coords.longitude;
				// Next visit: server-render arrivals for the stops around here.
				setPref('lastloc', `${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`);
				loc = { kind: 'granted', lat: coords.latitude, lng: coords.longitude };
				limit = 3;
				// The successful choice survives the session: next visit auto-locates.
				setPref('locpref', 'on');
			},
			(err) => {
				loc = { kind: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' };
			},
			{ enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
		);
	}

	// The cookie only reaches page data on the next load, so a dismissal is
	// applied locally too.
	let locPrefOverride = $state<LocPref | null>(null);
	const locPref = $derived(locPrefOverride ?? ($page.data.locPref as LocPref));
	const showBanner = $derived(locPref !== 'hide' && locPref !== 'off' && loc.kind !== 'granted');
	function dismissBanner() {
		locPrefOverride = 'hide';
		setPref('locpref', 'hide');
	}

	onMount(() => {
		mounted = true;
		try {
			const savedSheetHeight = Number(localStorage.getItem(SHEET_HEIGHT_KEY));
			if (savedSheetHeight === PEEK || savedSheetHeight === EXPANDED) sheetH = savedSheetHeight;
		} catch {
			// Keep the default height when storage is unavailable.
		}
		const media = window.matchMedia('(min-width: 1024px)');
		const syncDesktop = () => (desktop = media.matches);
		syncDesktop();
		media.addEventListener('change', syncDesktop);

		const cleanup = () => media.removeEventListener('change', syncDesktop);
		if (locPref === 'off') return cleanup;
		if (locPref === 'on') {
			requestLocation();
			return cleanup;
		}
		if ('permissions' in navigator) {
			navigator.permissions
				.query({ name: 'geolocation' as PermissionName })
				.then((p) => {
					if (p.state === 'granted') requestLocation();
				})
				.catch(() => {});
		}
		return cleanup;
	});

	const PEEK = 48;
	const EXPANDED = 90;
	const SHEET_HEIGHT_KEY = 'home-drawer-height';
	let sheetH = $state(PEEK); // height as % of the viewport

	function saveSheetHeight() {
		try {
			localStorage.setItem(SHEET_HEIGHT_KEY, String(sheetH));
		} catch {
			// Storage may be unavailable in private browsing or restricted contexts.
		}
	}
	let drag = $state<SheetDrag>({ kind: 'idle' });
	const dragging = $derived(drag.kind === 'pressed' || drag.kind === 'dragging');
	function grabDown(e: PointerEvent) {
		drag = { kind: 'pressed', startY: e.clientY, startH: sheetH };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function grabMove(e: PointerEvent) {
		if (drag.kind !== 'pressed' && drag.kind !== 'dragging') return;
		const { startY, startH } = drag;
		if (drag.kind === 'pressed' && Math.abs(e.clientY - startY) > 4) {
			drag = { kind: 'dragging', startY, startH };
		}
		const dvh = ((startY - e.clientY) / window.innerHeight) * 100;
		sheetH = Math.min(92, Math.max(34, startH + dvh));
	}
	function grabEnd(e: PointerEvent) {
		if (drag.kind === 'dragging') {
			sheetH = sheetH > 64 ? EXPANDED : PEEK;
			saveSheetHeight();
			drag = { kind: 'dropped' };
		} else if (drag.kind === 'pressed') {
			drag = { kind: 'idle' };
		}
		(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
	}
	function toggleSheet() {
		if (drag.kind === 'dropped') {
			drag = { kind: 'idle' };
			return;
		}
		sheetH = sheetH > 64 ? PEEK : EXPANDED;
		saveSheetHeight();
	}

	let searchTerm = $state('');
	const query = $derived(searchTerm.trim());
	const searching = $derived(query.length > 0);
	const searchResults = $derived(searchStops(query));
	const starredResults = $derived(searchBookmarks(bookmarks, query));
	const matchingRoutes = $derived(searchRoutes(query));
	const activeRoute = $derived(
		view === 'routes' && searching && !matchingRoutes.includes(selectedRoute)
			? (matchingRoutes[0] ?? selectedRoute)
			: selectedRoute
	);
	const mappedStarredCodes = $derived(
		view === 'starred' ? starredResults.map((bookmark) => bookmark.name) : starredCodes
	);

	const snackText = $derived(
		loc.kind === 'denied'
			? 'Location is off — showing campus stops.'
			: loc.kind === 'unavailable'
				? 'Location unavailable — showing campus stops.'
				: 'See stops near you.'
	);
	const snackAction = $derived(
		loc.kind === 'denied' || loc.kind === 'unavailable' ? undefined : 'Enable location'
	);
</script>

<h1 class="sr-only">NUS NextBus</h1>

<div class="relative h-full min-h-0 w-full lg:grid lg:grid-cols-[26rem_minmax(0,1fr)]">
	<!-- One shared map instance: layers switch with the view, so toggling tabs never re-creates it. -->
	<div class="absolute inset-0 lg:relative lg:col-start-2 lg:row-start-1">
		<HomeMap
			bind:this={homeMap}
			{view}
			starred={mappedStarredCodes}
			lat={userLat}
			lng={userLng}
			real={userReal}
			route={activeRoute}
			activeStop={selectedStop}
			coveredPct={desktop ? 0 : sheetH}
			sidePanel={desktop}
			dragging={desktop ? false : dragging}
			onCenterChange={(lng, lat) => {
				cursorLng = lng;
				cursorLat = lat;
			}}
		/>
	</div>

	<a
		href="/settings"
		class="absolute left-3 top-3 z-30 grid h-10 w-10 lg:left-[calc(26rem+0.75rem)] place-items-center rounded-full border border-border bg-surface/90 text-ink-soft shadow-card backdrop-blur-md transition-colors hover:bg-surface"
		aria-label="Settings"
	>
		<Icon name="settings" size={18} />
	</a>

	{#if view === 'stops'}
		<Button
			onclick={recenterOnUser}
			class="absolute right-3 top-3 z-20 grid h-10 w-10 place-items-center rounded-full border border-border bg-surface/90 p-0 text-ink-soft shadow-card backdrop-blur-md transition-colors hover:bg-surface"
			aria-label="Recentre on your location"
		>
			<Icon name="navigation" size={17} />
		</Button>
	{/if}

	<!-- Past the snap threshold the snackbar would collide with the top controls, so it fades out. -->
	{#if view === 'stops' && showBanner}
		<div
			class="absolute inset-x-3 z-20 lg:left-[calc(26rem+0.75rem)] lg:pointer-events-auto lg:opacity-100 {sheetH >
			64
				? 'pointer-events-none opacity-0'
				: 'opacity-100'} {dragging ? '' : 'transition-[bottom,opacity] duration-300 ease-out'}"
			style:bottom={desktop ? '0.75rem' : `calc(${sheetH}% + 0.75rem)`}
		>
			<Snackbar
				message={snackText}
				actionLabel={snackAction}
				loading={loc.kind === 'locating'}
				onAction={requestLocation}
				onClose={dismissBanner}
			/>
		</div>
	{/if}

	<div
		class="home-panel absolute inset-x-0 bottom-0 z-10 flex min-h-0 flex-col rounded-t-3xl border-t border-border bg-bg shadow-[0_-10px_40px_-12px_rgba(0,0,0,0.3)] lg:relative lg:inset-auto lg:col-start-1 lg:row-start-1 lg:h-full lg:rounded-none lg:border-r lg:border-t-0 lg:shadow-none {dragging
			? ''
			: 'transition-[height] duration-300 ease-out'}"
		style="height: {sheetH}%"
	>
		<button
			type="button"
			class="flex w-full shrink-0 cursor-grab touch-none justify-center pb-1.5 pt-3 active:cursor-grabbing lg:hidden"
			onpointerdown={grabDown}
			onpointermove={grabMove}
			onpointerup={grabEnd}
			onpointercancel={grabEnd}
			onclick={toggleSheet}
			aria-label="Expand stop list"
			aria-expanded={sheetH > 64}
		>
			<span class="h-1.5 w-10 rounded-full bg-border-strong"></span>
		</button>

		<div
			class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:px-4 lg:pt-4"
		>
			<InputGroup
				class="flex h-auto min-h-10 items-center gap-2.5 rounded-xl border border-border bg-surface px-3 shadow-card has-[input:focus-visible]:border-accent"
			>
				<span class="text-muted"><Icon name="search" size={17} /></span>
				<Input
					type="search"
					placeholder={view === 'routes'
						? 'Search routes or stops'
						: view === 'starred'
							? 'Search starred stops'
							: 'Search bus stops'}
					aria-label={view === 'routes'
						? 'Search routes by stop'
						: view === 'starred'
							? 'Search starred stops'
							: 'Search stops'}
					bind:value={searchTerm}
					class="w-full py-2 text-[0.875rem] text-ink placeholder:text-muted"
				/>
				<InputClear
					class="grid h-7 w-7 shrink-0 place-items-center rounded-md border-0 bg-transparent text-muted hover:bg-surface-2 hover:text-ink"
					aria-label="Clear search"
				>
					<Icon name="x" size={14} />
				</InputClear>
			</InputGroup>

			<SegmentedControl
				aria-label="View"
				value={view}
				onValueChange={(next) => {
					if (next === 'stops' || next === 'starred' || next === 'routes') setView(next);
				}}
				class="grid w-full grid-cols-3 rounded-xl p-0.5"
			>
				<SegmentedControlIndicator
					class="rounded-[0.625rem] border-0 bg-surface shadow-card transition-[top,left,width,height] duration-200 ease-out data-[activation-direction=none]:transition-none"
				/>
				<SegmentedControlItem value="stops" class="h-10 text-[0.8125rem] font-semibold">
					Nearby
				</SegmentedControlItem>
				<SegmentedControlItem value="starred" class="h-10 text-[0.8125rem] font-semibold">
					Starred
				</SegmentedControlItem>
				<SegmentedControlItem value="routes" class="h-10 text-[0.8125rem] font-semibold">
					Routes
				</SegmentedControlItem>
			</SegmentedControl>

			{#if view === 'stops'}
				{#if searching}
					{#if searchResults.length > 0}
						<div class="space-y-2">
							{#each searchResults as stop (stop.name)}
								<StopCard code={stop.name} caption={stop.caption} />
							{/each}
						</div>
					{:else}
						<div class="flex flex-col items-center gap-2 py-12 text-center">
							<span class="text-muted"><Icon name="search" size={26} /></span>
							<p class="text-sm font-medium text-ink">No stops match that</p>
						</div>
					{/if}
				{:else}
					<div class="space-y-2">
						{#if cursorAdrift}
							<p class="px-1 text-[0.6875rem] font-medium text-muted">Near map centre</p>
						{/if}
						{#each visibleNearby as stop (stop.name)}
							<StopCard code={stop.name} caption={stop.caption} initial={prefetched[stop.name]} />
						{/each}
						{#if mounted && canLoadMore}
							<div
								bind:this={loadMoreSentinel}
								class="flex h-8 items-center justify-center"
								aria-hidden="true"
							>
								<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-border-strong"></span>
							</div>
						{/if}
					</div>
				{/if}
			{:else if view === 'starred'}
				{#if starredResults.length > 0}
					<div class="space-y-2">
						{#if searching}
							<p class="px-1 text-[0.6875rem] font-medium text-muted">
								{starredResults.length} matching stops
							</p>
						{/if}
						{#each starredResults as bookmark (bookmark.name)}
							<StopCard
								code={bookmark.name}
								caption={bookmark.caption}
								initial={prefetched[bookmark.name]}
							/>
						{/each}
					</div>
				{:else}
					<div class="flex flex-col items-center gap-2 py-12 text-center">
						<span class="text-muted"><Icon name={searching ? 'search' : 'star'} size={26} /></span>
						<p class="text-sm font-medium text-ink">
							{searching ? 'No starred stops match' : 'No starred stops yet'}
						</p>
						{#if !searching}
							<p class="max-w-xs text-xs text-muted">
								Star a stop from its page to keep it here and highlight it on the map.
							</p>
							<Button
								onclick={() => setView('stops')}
								class="mt-2 h-auto rounded-lg border-0 bg-transparent px-3 py-2 text-sm font-semibold text-accent hover:bg-accent-soft"
							>
								Browse nearby stops
							</Button>
						{/if}
					</div>
				{/if}
			{:else if matchingRoutes.length > 0}
				<RoutesView
					selected={activeRoute}
					onSelect={setRoute}
					current={selectedStop}
					routeOptions={matchingRoutes}
				/>
			{:else}
				<div class="flex flex-col items-center gap-2 py-12 text-center">
					<span class="text-muted"><Icon name="search" size={26} /></span>
					<p class="text-sm font-medium text-ink">No routes serve a matching stop</p>
					<p class="max-w-xs text-xs text-muted">Try another stop name or code.</p>
				</div>
			{/if}
		</div>
	</div>
</div>

<style>
	@media (min-width: 1024px) {
		.home-panel {
			height: 100% !important;
		}
	}
</style>
