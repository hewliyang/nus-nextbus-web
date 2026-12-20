<script lang="ts">
	import { Button } from '@ui-sdk/svelte/button';
	import BusCapacityLabel from '$lib/components/BusCapacityLabel.svelte';
	import HomeMap from '$lib/components/HomeMap.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import { routeColor, routeTextColor, isPublic, stopCoord, NUS_CENTER } from '$lib/routes';
	import { stopTimingsState } from '$lib/stop-timings.svelte';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import type { SubmitFunction } from '@sveltejs/kit';
	import type { PageData } from './$types';
	import type { Bookmark } from '$lib/types';
	import { dedupeTerminalVariants, formatArrival, hasArrival } from '$lib/timings';

	let { data }: { data: PageData } = $props();

	// Core arrivals are awaited during SSR so the first response works without
	// JavaScript. Client polling overlays capacity details and fresher timings
	// via the shared stopTimingsState (same store as home StopCards).
	const arrivals = $derived(stopTimingsState(data.code));
	$effect(() => arrivals.acquire());

	let now = $state(Date.now());

	const current = $derived(arrivals.data ?? data.timings);
	const loading = $derived(current === null);
	const refreshing = $derived(arrivals.refreshing);
	const degraded = $derived(current?.degraded ?? false);
	const busStopName = $derived(data.code);
	const busStopCaption = $derived(current?.etas.busStopCaption ?? data.caption);

	const coords = $derived(stopCoord(data.code));
	const mapLat = $derived(coords?.lat ?? NUS_CENTER[1]);
	const mapLng = $derived(coords?.lng ?? NUS_CENTER[0]);
	const lastUpdated = $derived(current?.etas.lastUpdated ?? null);
	const timings = $derived(current?.etas.timings ?? []);

	const filteredShuttles = $derived(dedupeTerminalVariants(timings));
	const liveShuttles = $derived(
		filteredShuttles.filter((s) => hasArrival(s.arrivalTime) || hasArrival(s.nextArrivalTime))
	);
	const idleRoutes = $derived([
		...new Set(
			filteredShuttles
				.filter((s) => !hasArrival(s.arrivalTime) && !hasArrival(s.nextArrivalTime))
				.map((s) => s.name)
		)
	]);

	const bookmark_objs: Bookmark[] = $derived($page.data.bookmarks);
	const alreadyBookmarked = $derived(bookmark_objs.map((o) => o.name).includes(busStopName));

	// Optimistic: show the target while saving, then reconcile via
	// invalidate('app:bookmarks'). invalidateAll() would refetch the slow
	// upstream timings and flash the page back to skeleton.
	type StarState = { kind: 'idle' } | { kind: 'saving'; target: boolean };
	let star = $state<StarState>({ kind: 'idle' });
	const starred = $derived(star.kind === 'saving' ? star.target : alreadyBookmarked);
	const starSubmit: SubmitFunction = ({ cancel }) => {
		if (star.kind === 'saving') {
			cancel();
			return;
		}
		star = { kind: 'saving', target: !alreadyBookmarked };
		return async ({ result }) => {
			if (result.type === 'success') await invalidate('app:bookmarks');
			star = { kind: 'idle' };
		};
	};

	function relative(d: Date, nowMs: number) {
		const s = Math.round((nowMs - d.getTime()) / 1000);
		if (s < 45) return 'just now';
		const m = Math.round(s / 60);
		if (m < 60) return `${m} min ago`;
		const h = Math.round(m / 60);
		if (h < 24) return `${h} hr ago`;
		const days = Math.round(h / 24);
		return `${days} day${days > 1 ? 's' : ''} ago`;
	}
	const updatedLabel = $derived(lastUpdated ? relative(new Date(lastUpdated), now) : '');

	onMount(() => {
		const tick = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(tick);
	});
</script>

<svelte:head><title>{busStopCaption} · NUS NextBus</title></svelte:head>

<div class="flex h-full w-full flex-col lg:grid lg:grid-cols-[28rem_minmax(0,1fr)]">
	<div class="h-[20dvh] min-h-32 shrink-0 lg:col-start-2 lg:row-start-1 lg:h-full">
		<HomeMap view="stops" route="D2" lat={mapLat} lng={mapLng} focus={data.code} />
	</div>

	<div
		class="relative z-10 -mt-4 flex min-h-0 flex-1 flex-col rounded-t-3xl border-t border-border bg-bg shadow-[0_-10px_40px_-12px_rgba(0,0,0,0.3)] lg:col-start-1 lg:row-start-1 lg:mt-0 lg:h-full lg:rounded-none lg:border-r lg:border-t-0 lg:shadow-none"
	>
		<!-- The document doesn't scroll, so this region needs tabindex for keyboard scrolling
		     (labelled region + tabindex is the WAI pattern). -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 focus:outline-none lg:px-6 lg:pt-6"
			role="region"
			aria-label="Stop details"
			tabindex="0"
		>
			<section class="fade-up space-y-5">
				<!-- At large UI sizes the buttons would squeeze the title to a word per line, so it drops below them. -->
				<div class="@container grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
					<div class="contents">
						<a
							href="/"
							class="col-start-1 row-start-1 -ml-2 mb-1 inline-flex justify-self-start items-center gap-1 rounded-lg px-2 py-1.5 text-[0.8125rem] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
						>
							<Icon name="arrow-left" size={15} /> Stops
						</a>
						<h1
							class="col-start-1 row-start-2 text-2xl font-semibold leading-tight tracking-tight text-ink @max-[16rem]:col-span-2"
						>
							{busStopCaption}
						</h1>
						<p class="col-span-2 row-start-3 mt-1 flex items-center gap-1.5 text-xs text-muted">
							{#if loading}
								<span
									class="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-border-strong"
									aria-hidden="true"
								></span>
								Loading live timings…
							{:else if degraded}
								<Icon name="clock" size={13} /> Live timings unavailable
							{:else}
								<span
									class="inline-block h-2 w-2 shrink-0 rounded-full bg-ok transition-opacity {refreshing
										? 'opacity-40'
										: 'opacity-100'}"
									aria-hidden="true"
								></span>
								Live · updated {updatedLabel}
							{/if}
						</p>
					</div>

					<div
						class="col-start-2 row-span-2 row-start-1 flex items-center gap-1.5 @max-[16rem]:row-span-1"
					>
						<form
							action={starred
								? `?/removeBookmark&id=${busStopName}`
								: `?/addBookmark&id=${busStopName}&caption=${busStopCaption}`}
							method="POST"
							use:enhance={starSubmit}
						>
							<Button
								type="submit"
								class="grid h-10 w-10 place-items-center rounded-xl border p-0 shadow-card transition-colors
						{starred
									? 'border-accent/30 bg-accent-soft text-accent hover:bg-accent-soft'
									: 'border-border bg-surface text-ink-soft hover:bg-surface-2'}"
								aria-label="Star this stop"
								aria-pressed={starred}
							>
								<Icon name={starred ? 'star-fill' : 'star'} size={18} />
							</Button>
						</form>
						<Button
							onclick={() => arrivals.refresh()}
							class="grid h-10 w-10 place-items-center rounded-xl border border-border bg-surface p-0 text-ink-soft shadow-card transition-colors hover:bg-surface-2"
							aria-label="Refresh now"
						>
							<Icon name="refresh" size={17} />
						</Button>
					</div>
				</div>

				{#if loading}
					<!-- One row per serving route, matching the live layout, so data swaps in without layout shift. -->
					<ul class="space-y-2">
						{#each data.serving as name (name)}
							{@const label = isPublic(name) ? name.slice(4) : name}
							<li
								class="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 rounded-2xl @max-[18rem]:grid-cols-[auto_minmax(0,1fr)] border border-border bg-surface p-3 shadow-card"
							>
								<span
									class="grid h-12 w-12 place-items-center rounded-xl font-mono text-base font-bold shadow-sm"
									style="background: {routeColor(name)}; color: {routeTextColor(name)}"
								>
									{label}
								</span>
								<div class="flex flex-col gap-2">
									<span class="h-6 w-12 animate-pulse rounded-md bg-surface-2"></span>
									<span class="h-3 w-16 animate-pulse rounded bg-surface-2"></span>
								</div>
								<div class="flex flex-col gap-2 border-l border-border pl-3">
									<span class="h-5 w-10 animate-pulse rounded-md bg-surface-2"></span>
									<span class="h-3 w-16 animate-pulse rounded bg-surface-2"></span>
								</div>
							</li>
						{:else}
							<li
								class="h-20 animate-pulse rounded-2xl border border-border bg-surface shadow-card"
							></li>
						{/each}
					</ul>
				{:else}
					{#if liveShuttles.length === 0}
						<div class="flex flex-col items-center gap-2 py-12 text-center">
							<span class="text-muted"><Icon name="bus" size={28} /></span>
							<p class="text-sm font-medium text-ink">
								{degraded ? 'Live timings are down' : 'No buses running right now'}
							</p>
							<p class="max-w-xs text-xs text-muted">
								{degraded
									? "The shuttle service isn't responding. The routes serving this stop are below."
									: 'Nothing is currently arriving at this stop. Check back closer to operating hours.'}
							</p>
						</div>
					{/if}

					{#if liveShuttles.length > 0}
						<ul class="@container space-y-2">
							<!-- Key includes the index: a route can serve a stop twice per loop
						     (two timings with the same name), and duplicate keys throw. -->
							{#each liveShuttles as { name, arrivalTime, nextArrivalTime, arrivalTime_ts, nextArrivalTime_ts, arrivalTime_ridership, arrivalTime_veh_plate, arrivalTime_capacity, nextArrivalTime_capacity, nextArrivalTime_ridership, nextArrivalTime_veh_plate }, i (`${name}|${i}`)}
								{@const arr = formatArrival(arrivalTime, arrivalTime_ts)}
								{@const nxt = formatArrival(nextArrivalTime, nextArrivalTime_ts)}
								{@const label = isPublic(name) ? name.slice(4) : name}
								<li
									class="grid grid-cols-[auto_1fr_1fr] items-center gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card"
								>
									{#if isPublic(name)}
										<span
											class="grid h-12 w-12 place-items-center rounded-xl border border-border bg-surface-2 text-center font-mono text-[0.8125rem] font-bold leading-none text-ink-soft"
										>
											{label}
										</span>
									{:else}
										<a
											href="/?view=routes&route={name}&stop={busStopName}"
											class="grid h-12 w-12 place-items-center rounded-xl font-mono text-base font-bold shadow-sm transition-transform hover:scale-105"
											style="background: {routeColor(name)}; color: {routeTextColor(name)}"
											aria-label="View route {label}"
										>
											{label}
										</a>
									{/if}

									<div class="flex min-w-0 flex-col gap-1.5">
										<div class="flex flex-wrap items-baseline gap-x-1">
											<span
												class="text-xl font-semibold tabular-nums tracking-tight
										{arr.value === 'Arr' ? 'text-ok' : 'text-ink'}"
											>
												{arr.value}
											</span>
											{#if arr.unit}<span class="text-xs font-medium text-muted">
													{arr.unit}
												</span>{/if}
										</div>
										<BusCapacityLabel
											capacity={arrivalTime_capacity}
											veh_plate={arrivalTime_veh_plate}
											ridership={arrivalTime_ridership}
										/>
									</div>

									<div
										class="flex min-w-0 flex-col gap-1.5 border-l border-border pl-3 @max-[18rem]:col-start-2 @max-[18rem]:border-l-0 @max-[18rem]:border-t @max-[18rem]:pl-0 @max-[18rem]:pt-2"
									>
										<div class="flex flex-wrap items-baseline gap-x-1">
											<span class="text-[0.625rem] font-medium text-muted">Next</span>
											<span class="text-lg font-semibold tabular-nums tracking-tight text-ink-soft">
												{nxt.value}
											</span>
											{#if nxt.unit}<span class="text-xs font-medium text-muted">
													{nxt.unit}
												</span>{/if}
										</div>
										<BusCapacityLabel
											capacity={nextArrivalTime_capacity}
											veh_plate={nextArrivalTime_veh_plate}
											ridership={nextArrivalTime_ridership}
										/>
									</div>
								</li>
							{/each}
						</ul>
					{/if}

					{#if idleRoutes.length > 0}
						<div class="space-y-2.5">
							<h2 class="px-1 text-xs font-semibold text-muted">Serves this stop · not running</h2>
							<ul class="flex flex-wrap gap-2">
								{#each idleRoutes as name}
									{@const label = isPublic(name) ? name.slice(4) : name}
									<li>
										{#if isPublic(name)}
											<span
												class="flex items-center gap-2 rounded-full border border-border bg-surface py-1.5 pl-1.5 pr-3.5 font-mono text-sm font-bold text-muted"
											>
												<span
													class="grid h-6 w-6 place-items-center rounded-full bg-surface-2 text-[0.6875rem]"
												>
													{label}
												</span>
											</span>
										{:else}
											<a
												href="/?view=routes&route={name}&stop={busStopName}"
												class="flex items-center gap-2 rounded-full border border-border bg-surface py-1.5 pl-1.5 pr-3.5 font-mono text-sm font-bold text-ink-soft transition-colors hover:bg-surface-2"
											>
												<span
													class="grid h-6 w-6 place-items-center rounded-full text-[0.6875rem]"
													style="background: {routeColor(name)}; color: {routeTextColor(name)}"
												>
													{label}
												</span>
												Route
											</a>
										{/if}
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				{/if}
			</section>
		</div>
	</div>
</div>
