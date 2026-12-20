<script lang="ts" module>
	import type { Component } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bus from '@lucide/svelte/icons/bus';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Crosshair from '@lucide/svelte/icons/crosshair';
	import MapIcon from '@lucide/svelte/icons/map';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Minus from '@lucide/svelte/icons/minus';
	import Moon from '@lucide/svelte/icons/moon';
	import Navigation from '@lucide/svelte/icons/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Route from '@lucide/svelte/icons/route';
	import Search from '@lucide/svelte/icons/search';
	import Settings from '@lucide/svelte/icons/settings';
	import Star from '@lucide/svelte/icons/star';
	import Sun from '@lucide/svelte/icons/sun';
	import UserRound from '@lucide/svelte/icons/user-round';
	import X from '@lucide/svelte/icons/x';

	// App-level names → Lucide icons. Imported per-icon so only these ship.
	const icons = {
		search: Search,
		crosshair: Crosshair,
		map: MapIcon,
		route: Route,
		bus: Bus,
		refresh: RotateCw,
		navigation: Navigation,
		settings: Settings,
		plus: Plus,
		minus: Minus,
		star: Star,
		'star-fill': Star,
		x: X,
		'arrow-left': ArrowLeft,
		'arrow-right': ArrowRight,
		chevron: ChevronRight,
		sun: Sun,
		moon: Moon,
		clock: Clock,
		pin: MapPin,
		person: UserRound
	} satisfies Record<string, Component<Record<string, unknown>>>;

	export type IconName = keyof typeof icons;
</script>

<script lang="ts">
	interface Props {
		name: IconName;
		size?: number;
		stroke?: number;
	}

	let { name, size = 18, stroke = 1.75 }: Props = $props();

	const Glyph = $derived(icons[name]);
	const filled = $derived(name === 'star-fill' || name === 'person');
</script>

<!-- Sized in rem (not Lucide's px attributes) so icons scale with the app-wide UI-size setting. -->
<Glyph
	style="width: {size / 16}rem; height: {size / 16}rem"
	strokeWidth={stroke}
	fill={filled ? 'currentColor' : 'none'}
	aria-hidden="true"
/>
