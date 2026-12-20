<script lang="ts">
	import { Switch, SwitchThumb } from '@ui-sdk/svelte/switch';

	interface Props {
		checked: boolean;
		onToggle: () => void;
	}
	let { checked, onToggle }: Props = $props();
</script>

<Switch
	{checked}
	onCheckedChange={() => onToggle()}
	class="group relative h-7 w-12 shrink-0 rounded-full border border-border-strong bg-surface-2 transition-colors data-[checked]:border-accent data-[checked]:bg-accent"
>
	<SwitchThumb
		class="absolute left-0.5 top-0.5 h-[1.375rem] w-[1.375rem] rounded-full bg-surface shadow-card transition-transform duration-200 ease-out data-[checked]:translate-x-5"
	/>
</Switch>
