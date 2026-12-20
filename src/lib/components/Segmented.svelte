<script lang="ts">
	import {
		SegmentedControl,
		SegmentedControlIndicator,
		SegmentedControlItem
	} from '@ui-sdk/svelte/segmented-control';

	interface Option {
		value: string;
		label: string;
	}
	interface Props {
		value: string;
		options: Option[];
		label: string;
		onSelect: (value: string) => void;
	}
	let { value, options, label, onSelect }: Props = $props();
</script>

<SegmentedControl
	aria-label={label}
	{value}
	loop
	onValueChange={(next) => next && onSelect(next)}
	class="segmented relative isolate grid gap-0.5 rounded-xl border border-border bg-surface-2 p-0.5"
	style="grid-template-columns: repeat({options.length}, minmax(0, 1fr))"
>
	<SegmentedControlIndicator class="indicator rounded-[0.625rem] bg-surface shadow-card" />
	{#each options as opt (opt.value)}
		<SegmentedControlItem
			value={opt.value}
			class="min-h-10 rounded-[0.625rem] px-3 py-1 text-[0.8125rem] font-semibold text-muted transition-colors hover:text-ink data-[checked]:text-ink"
		>
			{opt.label}
		</SegmentedControlItem>
	{/each}
</SegmentedControl>

<style>
	:global(.segmented > .indicator) {
		position: absolute;
		z-index: -1;
		top: var(--segmented-control-indicator-top);
		left: var(--segmented-control-indicator-left);
		width: var(--segmented-control-indicator-width);
		height: var(--segmented-control-indicator-height);
		transition-property: left, width;
		transition-duration: 200ms;
		transition-timing-function: ease-out;
	}
	:global(.segmented > .indicator:not([data-visible])) {
		display: none;
	}
	:global(.segmented > .indicator[data-activation-direction='none']) {
		transition: none;
	}
</style>
