<script lang="ts">
	import { onMount, onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { timingsIdle } from '$lib/stop-timings.svelte';
	import { stops } from '$lib/data';
	import { NUS_CENTER, routeColor, routeShape, stopCoord } from '$lib/routes';
	import { lodBucket } from '$lib/smooth';
	import {
		isDark,
		toHex,
		dimColor,
		setSquareIcon,
		setStopSignIcon,
		STOP_SIZE,
		setArrowImage,
		routeLineFC,
		routeStopFC,
		stopLabelPaint,
		uiFontScale
	} from '$lib/mapkit';
	import { BASE_STYLE, restyle } from '$lib/map-style';
	import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';

	interface Props {
		view: 'stops' | 'starred' | 'routes';
		lat: number;
		lng: number;
		real?: boolean;
		route: string;
		starred?: string[];
		activeStop?: string | null;
		onCenterChange?: (lng: number, lat: number) => void;
		/** % of the container covered by the host's sheet; the crosshair and reported
		 *  centre sit in the visible strip above it, not the container centre. */
		coveredPct?: number;
		sidePanel?: boolean;
		/** Disables the crosshair snap transition and defers centre reporting mid-drag. */
		dragging?: boolean;
		focus?: string;
	}
	let {
		view,
		lat,
		lng,
		real = false,
		route,
		starred = [],
		activeStop = null,
		onCenterChange,
		focus,
		coveredPct = 0,
		sidePanel = false,
		dragging = false
	}: Props = $props();

	// A fit around the user lands a few metres off target (padding, zoom
	// rounding), enough to swap the 3rd-nearest stop and refetch. Report the
	// point the fit aimed at instead.
	let fitTarget: [number, number] | null = null;

	function reportCenter() {
		if (!map || focus) return;
		if (fitTarget) {
			const [tLng, tLat] = fitTarget;
			fitTarget = null;
			onCenterChange?.(tLng, tLat);
			return;
		}
		const el = map.getContainer();
		const c = map.unproject([el.clientWidth / 2, (el.clientHeight * (100 - coveredPct)) / 200]);
		onCenterChange?.(c.lng, c.lat);
	}

	const effView = $derived(focus ? 'stops' : view);
	const starredSet = $derived(new Set(starred));

	let container: HTMLDivElement;
	let map: MlMap | null = null;
	let ready = $state(false);
	let firstFit = true;
	let lastLodBucket = -1;

	const STOP_COLOR = '#0d9488'; // teal — distinct from the blue user dot
	const USER_COLOR = '#2f6df6';

	function userFC() {
		return {
			type: 'FeatureCollection' as const,
			features: real
				? [
						{
							type: 'Feature' as const,
							properties: {},
							geometry: { type: 'Point' as const, coordinates: [lng, lat] as [number, number] }
						}
					]
				: []
		};
	}

	function nearbyFC() {
		const b = map?.getBounds();
		// The focused stop has its own layer; exclude it to avoid a doubled marker.
		const inView = b
			? stops.filter(
					(s) =>
						s.name !== focus &&
						(view !== 'starred' || starredSet.has(s.name)) &&
						b.contains([s.longitude, s.latitude])
				)
			: [];
		return {
			type: 'FeatureCollection' as const,
			features: inView.map((s) => ({
				type: 'Feature' as const,
				properties: { name: s.caption, code: s.name, starred: starredSet.has(s.name) },
				geometry: { type: 'Point' as const, coordinates: [s.longitude, s.latitude] }
			}))
		};
	}

	function focusFC() {
		const c = focus ? stopCoord(focus) : undefined;
		return {
			type: 'FeatureCollection' as const,
			features: c
				? [
						{
							type: 'Feature' as const,
							properties: { name: c.caption, code: focus },
							geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] as [number, number] }
						}
					]
				: []
		};
	}

	function bakeIcons() {
		if (!map) return;
		const lineColor = toHex(routeColor(route));
		const dim = dimColor();
		setSquareIcon(map, 'home-route-stop', {
			fill: '#ffffff',
			stroke: lineColor,
			size: STOP_SIZE.normal
		});
		setSquareIcon(map, 'home-route-stop-active', {
			fill: lineColor,
			stroke: lineColor,
			size: STOP_SIZE.active
		});
		setSquareIcon(map, 'home-route-stop-passed', {
			fill: dim,
			stroke: dim,
			size: STOP_SIZE.normal
		});
		setStopSignIcon(map, 'home-nearby-stop', {
			fill: STOP_COLOR,
			stroke: '#ffffff'
		});
		setStopSignIcon(map, 'home-starred-stop', {
			fill: STOP_COLOR,
			stroke: '#ffffff',
			starred: true
		});
		setStopSignIcon(map, 'home-focus-stop', {
			fill: STOP_COLOR,
			stroke: '#ffffff',
			active: true,
			starred: focus ? starredSet.has(focus) : false
		});
		setArrowImage(map, 'route-arrow', lineColor);
	}

	// Runs on load and again after a theme reskin.
	function addEverything() {
		if (!map) return;
		bakeIcons();
		lastLodBucket = lodBucket(map.getZoom());
		map.addSource('route-line', {
			type: 'geojson',
			data: routeLineFC(route, activeStop, map.getZoom())
		});
		map.addSource('route-stops', { type: 'geojson', data: routeStopFC(route, activeStop) });
		map.addSource('nearby-stops', { type: 'geojson', data: nearbyFC() });
		map.addSource('focus-stop', { type: 'geojson', data: focusFC() });
		map.addSource('user', { type: 'geojson', data: userFC() });

		// Negative line-offset: Singapore drives on the left, so each direction of a
		// two-way road sits on its own side instead of overprinting.
		map.addLayer({
			id: 'route-casing',
			type: 'line',
			source: 'route-line',
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9, 'line-offset': -3.5 }
		});
		map.addLayer({
			id: 'route-path',
			type: 'line',
			source: 'route-line',
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: {
				'line-color': ['get', 'color'],
				'line-width': 4,
				'line-offset': -3.5,
				'line-opacity': ['case', ['get', 'passed'], 0.55, 1]
			}
		});
		map.addLayer({
			id: 'route-arrows',
			type: 'symbol',
			source: 'route-line',
			layout: {
				'symbol-placement': 'line',
				'symbol-spacing': 130,
				'icon-image': 'route-arrow',
				'icon-size': 0.85,
				// matches the lines' -3.5px line-offset (4 x 0.85 ~ 3.5px)
				'icon-offset': [0, -4],
				'icon-rotation-alignment': 'map',
				'icon-allow-overlap': true,
				'icon-ignore-placement': true
			},
			paint: { 'icon-opacity': ['case', ['get', 'passed'], 0.4, 1] }
		});
		map.addLayer({
			id: 'route-stop-squares',
			type: 'symbol',
			source: 'route-stops',
			layout: {
				'icon-image': [
					'case',
					['get', 'active'],
					'home-route-stop-active',
					['get', 'passed'],
					'home-route-stop-passed',
					'home-route-stop'
				],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true
			},
			paint: { 'icon-opacity': ['case', ['get', 'passed'], 0.6, 1] }
		});

		map.addLayer({
			id: 'nearby-stop-squares',
			type: 'symbol',
			source: 'nearby-stops',
			layout: {
				'icon-image': ['case', ['get', 'starred'], 'home-starred-stop', 'home-nearby-stop'],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true
			}
		});

		map.addLayer({
			id: 'focus-stop-square',
			type: 'symbol',
			source: 'focus-stop',
			layout: {
				'icon-image': 'home-focus-stop',
				'icon-allow-overlap': true,
				'icon-ignore-placement': true
			}
		});

		map.addLayer({
			id: 'user-halo',
			type: 'circle',
			source: 'user',
			paint: { 'circle-radius': 18, 'circle-color': USER_COLOR, 'circle-opacity': 0.18 }
		});
		map.addLayer({
			id: 'user-dot',
			type: 'circle',
			source: 'user',
			paint: {
				'circle-radius': 6,
				'circle-color': USER_COLOR,
				'circle-stroke-color': '#ffffff',
				'circle-stroke-width': 2.5
			}
		});

		map.addLayer({
			id: 'route-stop-labels',
			type: 'symbol',
			source: 'route-stops',
			layout: {
				'text-field': ['get', 'name'],
				'text-size': 11 * uiFontScale(),
				'text-offset': [0, 1.2],
				'text-anchor': 'top',
				'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
				'text-optional': true
			},
			paint: stopLabelPaint()
		});
		map.addLayer({
			id: 'nearby-stop-labels',
			type: 'symbol',
			source: 'nearby-stops',
			layout: {
				'text-field': ['get', 'name'],
				'text-size': 11 * uiFontScale(),
				'text-offset': [0, 1.2],
				'text-anchor': 'top',
				'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
				'text-optional': true
			},
			paint: stopLabelPaint()
		});
		map.addLayer({
			id: 'focus-stop-label',
			type: 'symbol',
			source: 'focus-stop',
			layout: {
				'text-field': ['get', 'name'],
				'text-size': 12 * uiFontScale(),
				'text-offset': [0, 1.3],
				'text-anchor': 'top',
				'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
				'text-allow-overlap': true,
				'text-ignore-placement': true
			},
			paint: stopLabelPaint()
		});
	}

	const ROUTE_LAYERS = [
		'route-casing',
		'route-path',
		'route-arrows',
		'route-stop-squares',
		'route-stop-labels'
	];
	const NEARBY_LAYERS = ['nearby-stop-squares', 'nearby-stop-labels'];

	function setVisibility() {
		if (!map) return;
		for (const id of ROUTE_LAYERS) {
			if (map.getLayer(id))
				map.setLayoutProperty(id, 'visibility', effView === 'routes' ? 'visible' : 'none');
		}
		for (const id of NEARBY_LAYERS) {
			if (map.getLayer(id))
				map.setLayoutProperty(id, 'visibility', effView !== 'routes' ? 'visible' : 'none');
		}
	}

	function fitView(animate: boolean) {
		if (!map) return;
		const h = map.getContainer().clientHeight || 0;
		const duration = animate && ready ? 500 : 0;

		if (focus) {
			// The host is a short (~20dvh) strip, so no sheet-clearing padding.
			const c = stopCoord(focus);
			const [cLng, cLat] = c ? [c.lng, c.lat] : NUS_CENTER;
			const dLat = 150 / 111_000;
			const dLng = 150 / (111_000 * Math.cos((cLat * Math.PI) / 180));
			map.fitBounds(
				[
					[cLng - dLng, cLat - dLat],
					[cLng + dLng, cLat + dLat]
				],
				{ padding: 24, maxZoom: 16.75, duration }
			);
			return;
		}

		if (view === 'starred') {
			const coords = starred.map(stopCoord).filter((stop) => stop !== undefined);
			if (coords.length === 0) return;
			if (coords.length === 1) {
				const stop = coords[0];
				const dLat = 100 / 111_000;
				const dLng = 100 / (111_000 * Math.cos((stop.lat * Math.PI) / 180));
				map.fitBounds(
					[
						[stop.lng - dLng, stop.lat - dLat],
						[stop.lng + dLng, stop.lat + dLat]
					],
					{
						padding: sidePanel
							? { top: 56, bottom: 56, left: 56, right: 56 }
							: { top: 44, bottom: Math.round(h * 0.5), left: 40, right: 40 },
						maxZoom: 16,
						duration
					}
				);
				return;
			}
			map.fitBounds(
				[
					[
						Math.min(...coords.map((stop) => stop.lng)),
						Math.min(...coords.map((stop) => stop.lat))
					],
					[Math.max(...coords.map((stop) => stop.lng)), Math.max(...coords.map((stop) => stop.lat))]
				],
				{
					padding: sidePanel
						? { top: 56, bottom: 56, left: 56, right: 56 }
						: { top: 44, bottom: Math.round(h * 0.5), left: 40, right: 40 },
					maxZoom: 16,
					duration
				}
			);
		} else if (view === 'routes') {
			const line = routeShape(route);
			if (!line.length) return;
			const lngs = line.map((p) => p[0]);
			const lats = line.map((p) => p[1]);
			map.fitBounds(
				[
					[Math.min(...lngs), Math.min(...lats)],
					[Math.max(...lngs), Math.max(...lats)]
				],
				{
					padding: sidePanel
						? { top: 56, bottom: 56, left: 56, right: 56 }
						: { top: 44, bottom: Math.round(h * 0.45), left: 40, right: 40 },
					maxZoom: 16,
					duration
				}
			);
		} else {
			const dLat = 450 / 111_000;
			const dLng = 450 / (111_000 * Math.cos((lat * Math.PI) / 180));
			// Untracked so the reconcile effect doesn't refit on every sheet drag;
			// clamped so padding never exceeds the container.
			const covered = Math.min(
				untrack(() => coveredPct),
				75
			);
			fitTarget = [lng, lat];
			map.fitBounds(
				[
					[lng - dLng, lat - dLat],
					[lng + dLng, lat + dLat]
				],
				{
					padding: { top: 36, bottom: Math.round((h * covered) / 100), left: 32, right: 32 },
					maxZoom: 17,
					duration
				}
			);
		}
	}

	export function recenter() {
		fitView(true);
	}

	let themeObs: MutationObserver | null = null;

	function applyStyle(m: MlMap) {
		const dark = isDark();
		m.setStyle(BASE_STYLE, { transformStyle: (_prev, next) => restyle(next, dark) });
	}

	onMount(async () => {
		// Arrivals are the point of the app: on a slow link don't let ~300 KB of
		// map code, style and tiles compete with the first /api/stop responses.
		await timingsIdle(2000);
		if (!container?.isConnected) return;
		const maplibregl = (await import('maplibre-gl')).default;
		await import('maplibre-gl/dist/maplibre-gl.css');

		map = new maplibregl.Map({
			container,
			center: real || focus ? [lng, lat] : NUS_CENTER,
			zoom: 15.5,
			attributionControl: false
		});

		applyStyle(map);
		map.on('load', () => {
			addEverything();
			ready = true; // triggers the reconcile effect → setVisibility + fitView
		});

		// Delegated handlers are keyed by layer id on the Map (maplibre-gl v5), so they
		// survive the theme-reskin re-add; register once, not per-styledata.
		const TAP_LAYERS = [
			'nearby-stop-squares',
			'nearby-stop-labels',
			'route-stop-squares',
			'route-stop-labels'
		];
		for (const id of TAP_LAYERS) {
			map.on('click', id, (e) => {
				const code = e.features?.[0]?.properties?.code;
				if (typeof code === 'string' && code) goto(`/stop/${code}`);
			});
			map.on('mouseenter', id, () => {
				if (map) map.getCanvas().style.cursor = 'pointer';
			});
			map.on('mouseleave', id, () => {
				if (map) map.getCanvas().style.cursor = '';
			});
		}

		// 'moveend' only, never 'move': each centre change re-ranks Nearby and
		// remounts StopCards that fetch /api/stop, which would spam the API.
		// A user gesture that interrupts a fit owns the resulting centre.
		map.on('movestart', (e) => {
			if (e.originalEvent) fitTarget = null;
		});
		map.on('moveend', () => {
			// Sheet-drag compensation fires moveend per tiny pan while the crosshair's
			// geo point is invariant; skip until the gesture settles.
			if (dragging) return;
			const src = map?.getSource('nearby-stops') as GeoJSONSource | undefined;
			src?.setData(nearbyFC());
			reportCenter();
			if (map && effView === 'routes') {
				const z = map.getZoom();
				if (lodBucket(z) !== lastLodBucket) {
					lastLodBucket = lodBucket(z);
					(map.getSource('route-line') as GeoJSONSource | undefined)?.setData(
						routeLineFC(route, activeStop, z)
					);
				}
			}
		});

		themeObs = new MutationObserver(() => {
			if (!map) return;
			applyStyle(map);
			map.once('styledata', () => {
				addEverything();
				setVisibility();
			});
		});
		themeObs.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
	});

	// `focus` is tracked because SvelteKit reuses this component across
	// /stop/A → /stop/B navigations.
	$effect(() => {
		void view;
		void route;
		void starred;
		void sidePanel;
		void activeStop;
		void lat;
		void lng;
		void real;
		void focus;
		if (!ready || !map) return;
		bakeIcons();
		lastLodBucket = lodBucket(map.getZoom());
		(map.getSource('route-line') as GeoJSONSource | undefined)?.setData(
			routeLineFC(route, activeStop, map.getZoom())
		);
		(map.getSource('route-stops') as GeoJSONSource | undefined)?.setData(
			routeStopFC(route, activeStop)
		);
		(map.getSource('nearby-stops') as GeoJSONSource | undefined)?.setData(nearbyFC());
		(map.getSource('focus-stop') as GeoJSONSource | undefined)?.setData(focusFC());
		(map.getSource('user') as GeoJSONSource | undefined)?.setData(userFC());
		setVisibility();
		fitView(!firstFit);
		firstFit = false;
	});

	// The crosshair moves d/2% when the sheet moves d%; pan by the same delta so it
	// stays on the same geo point. 300ms matches the sheet's snap.
	let lastCovered: number | null = null;
	$effect(() => {
		const covered = coveredPct;
		const prev = lastCovered;
		lastCovered = covered;
		if (prev === null || prev === covered || !ready || !map) return;
		if (untrack(() => effView) !== 'stops' || focus) return;
		const k = (map.getContainer().clientHeight * (covered - prev)) / 200;
		map.panBy(
			[0, k],
			dragging ? { duration: 0 } : { duration: 300, easing: (t) => 1 - Math.pow(1 - t, 3) }
		);
	});

	onDestroy(() => {
		themeObs?.disconnect();
		map?.remove();
	});
</script>

<div class="relative h-full w-full">
	<div bind:this={container} class="h-full w-full"></div>

	{#if view === 'stops' && !focus}
		<div
			class="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 {dragging
				? ''
				: 'transition-[top] duration-300 ease-out'}"
			style="top: {(100 - coveredPct) / 2}%"
			aria-hidden="true"
		>
			<!-- Halo stroke keeps the reticle readable on any basemap. -->
			<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke-linecap="round">
				<path
					d="M12 2v6M12 16v6M2 12h6M16 12h6"
					class="text-bg"
					stroke="currentColor"
					stroke-width="4.5"
				/>
				<path
					d="M12 2v6M12 16v6M2 12h6M16 12h6"
					class="text-ink"
					stroke="currentColor"
					stroke-width="2"
				/>
			</svg>
		</div>
	{/if}
</div>
