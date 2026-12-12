import type { ReactNode } from 'react';

import { Tooltip } from '@wadeck-app/dsl-ui';
import { Handle, Position } from '@xyflow/react';

import type { NodeLookKey } from '../commons/NodeLookKey.js';
import { nodeLook } from './NodeLook.js';

// Handles are the anchors of the edges, not controls: invisible, and not connectable (the chart is read-only).
const ORDINAL_CLASS =
	'inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-current px-1 text-[10px] font-semibold';
const HANDLE_CLASS = '!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent';

/**
 * @fork
 * @upstream none
 * @lacks the card drawn for one step in a React Flow chart: status border and fill, glyph and word, run order, kind chip and the edge anchors; domain-specific to the chart
 * @considered Card, Badge, Tag, Text
 */
export function StepNodeCard({
	stepId,
	label,
	kind,
	status,
	outcome,
	ariaLabel,
	look,
	glyph,
	statusLabel,
	ordinal,
	details,
	selected,
	horizontal,
	toggle,
}: {
	stepId: string;
	label: string;
	/** The step kind, e.g. 'removed' or 'sub_flow'. */
	kind: string;
	status: string | undefined;
	outcome: string | undefined;
	ariaLabel: string;
	/** Class string of the status look (see NodeAppearance.ts). */
	look: NodeLookKey;
	glyph: string;
	statusLabel: string;
	ordinal: number | undefined;
	details: string;
	selected: boolean | undefined;
	/** True when the flow runs left to right. */
	horizontal: boolean;
	/** The sub-step toggle, when the step has children. */
	toggle: ReactNode;
}) {
	return (
		<div
			className={`flex h-full w-full flex-col justify-center rounded-lg border-2 px-3 py-2 text-left shadow-sm ${nodeLook(look).nodeClass} ${
				selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-bg' : ''
			}`}
			aria-label={ariaLabel}
			data-status={status ?? 'none'}
			data-outcome={outcome ?? 'none'}
			data-testid={`step-${stepId}`}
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
						<Tooltip content={`Run order ${ordinal}: by the start of the step's latest attempt`}>
							<span data-testid={`ordinal-${stepId}`} className={ORDINAL_CLASS}>
								{ordinal}
							</span>
						</Tooltip>
					)}
					<span>
						<span aria-hidden="true">{glyph}</span> {statusLabel}
					</span>
				</span>
				{kind === 'removed' ? (
					<Tooltip content="This step is not in the current flow file">
						<span className="text-[10px] italic text-muted">not in file</span>
					</Tooltip>
				) : (
					<span className="rounded border border-border bg-surface px-1.5 text-[10px] uppercase text-muted">
						{kind.replace('_', ' ')}
					</span>
				)}
			</div>
			<Tooltip content={label} describe={false} className="mt-1 min-w-0">
				<div className="truncate text-sm font-semibold">{label}</div>
			</Tooltip>
			<div className="mt-0.5 flex h-4 items-center justify-between gap-2 text-xs">
				<span className="truncate">{details}</span>
				{toggle}
			</div>
		</div>
	);
}
