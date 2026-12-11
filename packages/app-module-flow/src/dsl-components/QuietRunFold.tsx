import { ButtonAction, HorizontalStack } from '@wadeck-app/dsl-ui';

/** The list item that folds or unfolds a run of quiet lines; `label` names the run ("3 quiet lines of plan"). */
export function QuietRunFold({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
	return (
		<HorizontalStack as="li" gap="gap-0">
			<ButtonAction
				label={open ? `fold ${label}` : `${label} (click to show)`}
				variant="ghost"
				size="xs"
				ariaLabel={`${open ? 'Fold' : 'Show'} ${label}`}
				ariaExpanded={open}
				onClick={onToggle}
			/>
		</HorizontalStack>
	);
}
