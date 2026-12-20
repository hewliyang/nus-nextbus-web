<script lang="ts">
	import '../app.css';
	import GitHub from '$lib/icons/github.svelte';
	import { page } from '$app/stores';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	const pathname = $derived($page.url.pathname);
	// Home and stop detail are full-bleed map + sheet layouts with their own chrome,
	// so they skip the header/footer column.
	const isHome = $derived(pathname === '/');
	const isStopDetail = $derived(pathname.startsWith('/stop/'));
	const isFullBleed = $derived(isHome || isStopDetail);
</script>

{#if isFullBleed}
	<main class="relative mx-auto h-[100dvh] w-full overflow-clip bg-bg">
		{@render children()}
	</main>
{:else}
	<div class="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col px-4 sm:px-5">
		<main class="flex-1 pb-3 pt-3">
			{@render children()}
		</main>

		<footer
			class="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 text-xs text-muted"
		>
			<a
				href="https://github.com/hewliyang/nus-betternextbus"
				class="flex items-center gap-1.5 transition-colors hover:text-ink"
			>
				<GitHub />
				<span class="font-medium">Source<span class="sr-only"> on GitHub</span></span>
			</a>
			<span class="font-mono font-medium">
				<a href="https://hewliyang.com" class="transition-colors hover:text-ink">hewliyang</a>
				and
				<a href="https://github.com/ianfromdover" class="transition-colors hover:text-ink">
					ianfromdover
				</a>
				· {new Date().getFullYear()}
			</span>
		</footer>
	</div>
{/if}
