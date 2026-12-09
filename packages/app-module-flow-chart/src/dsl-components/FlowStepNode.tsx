import { Handle, type NodeProps, Position } from '@xyflow/react';

import { nodeStyle } from './NodeAppearance.js';
import type { StepNode } from './ToFlowElements.js';
import { SubStepToggle } from './forks/SubStepToggle.js';

// Handles are the anchors of the edges, not controls: invisible, and not connectable (the chart is read-only).
const ORDINAL_CLASS =
	'inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-current px-1 text-[10px] font-semibold';
const HANDLE_CLASS = '!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent';

/**
 * One step. The status is carried by the border and fill AND by a glyph and a word, so it reads without color.
 * A retry loop leaves from and returns to the side opposite to the flow (bottom when the flow runs left to right).
 */
export function FlowStepNode({ data, selected }: NodeProps<StepNode>) {
	const { step, direction, tree, onToggleCollapse } = data;
	const style = nodeStyle(step);
	const ordinal = step.path?.ordinal;
	const horizontal = direction === 'LR';
	const details = [
		step.durationLabel,
		step.attempts !== undefined && step.attempts > 1
			? `${step.attempts} attempts${step.path?.attemptKind ? ` (${step.path.attemptKind})` : ''}`
			: undefined,
	]
		.filter(Boolean)
		.join(' - ');

	return (
		<div
			className={`flex h-full w-full flex-col justify-center rounded-lg border-2 px-3 py-2 text-left shadow-sm ${style.nodeClass} ${
				selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-bg' : ''
			}`}
			aria-label={`${step.label}, ${style.label}${ordinal === undefined ? '' : `, run order ${ordinal}`}`}
			data-status={step.status ?? 'none'}
			data-outcome={step.path?.outcome ?? 'none'}
			data-testid={`step-${step.id}`}
		>
			<Handle
				id="in"
				type="target"
				position={horizontal ? Position.Left : Position.Top}
				isConnectable={false}
				className={HANDLE_CLASS}
			/>
			<Handle
				id="out"
				type="source"
				position={horizontal ? Position.Right : Position.Bottom}
				isConnectable={false}
				className={HANDLE_CLASS}
			/>
			<Handle
				id="loop-in"
				type="target"
				position={horizontal ? Position.Bottom : Position.Right}
				isConnectable={false}
				className={HANDLE_CLASS}
				style={horizontal ? { left: '30%' } : { top: '30%' }}
			/>
			<Handle
				id="loop-out"
				type="source"
				position={horizontal ? Position.Bottom : Position.Right}
				isConnectable={false}
				className={HANDLE_CLASS}
				style={horizontal ? { left: '70%' } : { top: '70%' }}
			/>

			{/* Anchors of the tree: the link to a sub-step leaves the lower left corner of its parent and enters the left side. */}
			<Handle
				id="tree-out"
				type="source"
				position={Position.Bottom}
				isConnectable={false}
				className={HANDLE_CLASS}
				style={{ left: 20 }}
			/>
			<Handle
				id="tree-in"
				type="target"
				position={Position.Left}
				isConnectable={false}
				className={HANDLE_CLASS}
			/>
			<Handle
				id="side-out"
				type="source"
				position={Position.Left}
				isConnectable={false}
				className={HANDLE_CLASS}
				style={{ top: '30%' }}
			/>
			<Handle
				id="side-in"
				type="target"
				position={Position.Left}
				isConnectable={false}
				className={HANDLE_CLASS}
				style={{ top: '70%' }}
			/>
			<Handle
				id="stack-in"
				type="target"
				position={Position.Top}
				isConnectable={false}
				className={HANDLE_CLASS}
			/>
			<Handle
				id="stack-out"
				type="source"
				position={Position.Bottom}
				isConnectable={false}
				className={HANDLE_CLASS}
			/>

			<div className="flex items-center justify-between gap-2 text-xs">
				<span className="flex items-center gap-1.5 font-medium">
					{ordinal !== undefined && (
						<span
							data-testid={`ordinal-${step.id}`}
							title={`Run order ${ordinal}: by the start of the step's latest attempt`}
							className={ORDINAL_CLASS}
						>
							{ordinal}
						</span>
					)}
					<span>
						<span aria-hidden="true">{style.glyph}</span> {style.label}
					</span>
				</span>
				{step.kind === 'removed' ? (
					<span className="text-[10px] italic text-muted" title="This step is not in the current flow file">
						not in file
					</span>
				) : (
					<span className="rounded border border-border bg-surface px-1.5 text-[10px] uppercase text-muted">
						{step.kind.replace('_', ' ')}
					</span>
				)}
			</div>
			<div className="mt-1 truncate text-sm font-semibold" title={step.label}>
				{step.label}
			</div>
			<div className="mt-0.5 flex h-4 items-center justify-between gap-2 text-xs">
				<span className="truncate">{details}</span>
				{tree.childCount > 0 && (
					<SubStepToggle
						label={step.label}
						tree={tree}
						onToggle={onToggleCollapse ? () => onToggleCollapse(step.id) : undefined}
					/>
				)}
			</div>
		</div>
	);
}
