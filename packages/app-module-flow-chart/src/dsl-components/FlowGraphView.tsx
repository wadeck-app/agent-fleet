import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@wadeck-app/dsl-ui';
import { Background, ReactFlow, ReactFlowProvider } from '@xyflow/react';
import type { FlowGraphResult } from 'flow-core';
import {
	PAUSED_LABEL,
	WAITING_FOR_WORKSPACE_LABEL,
	buildGraphTree,
	defaultCollapsedIds,
	executionStepLogsPath,
} from 'flow-core/graph-tree';

import { describeChartMode } from './ChartMode.js';
import { ChartToolbar } from './ChartToolbar.js';
import { planChartView } from './ChartViewPlan.js';
import { definitionNoteOf } from './DefinitionNote.js';
import { FlowStepNode } from './FlowStepNode.js';
import { pickFocusStep } from './FocusStep.js';
import type { LayoutDirection } from './GraphLayout.js';
import { InitialViewport } from './InitialViewport.js';
import { nodeStyle } from './NodeAppearance.js';
import { useShellColorMode } from './ShellColorMode.js';
import { summarizeStatuses } from './StatusSummary.js';
import { StepDetailsPanel } from './StepDetailsPanel.js';
import { StepPanelDock } from './StepPanelDock.js';
import { useStepPanelExperiment } from './StepPanelExperiment.js';
import { toFlowElements } from './ToFlowElements.js';
import { ChartCanvasFrame } from './forks/ChartCanvasFrame.js';
import { ChartColumn } from './forks/ChartColumn.js';
import { ChartHeader } from './forks/ChartHeader.js';
import { ChartPageLayout } from './forks/ChartPageLayout.js';
import { EmptyChartNotice } from './forks/EmptyChartNotice.js';
import { GraphLegend } from './forks/GraphLegend.js';
import { WarningBanner } from './forks/WarningBanner.js';

const NODE_TYPES = { step: FlowStepNode };

type BadgeVariant = NonNullable<Parameters<typeof Badge>[0]['variant']>;

const EXECUTION_BADGES: Record<string, BadgeVariant> = {
	completed: 'success',
	failed: 'danger',
	running: 'primary',
	queued: 'default',
	're-queued': 'default',
};

function executionBadge(status: string): BadgeVariant {
	const variant = EXECUTION_BADGES[status];
	if (variant === undefined) {
		throw new Error(`Unknown execution status '${status}': add it to EXECUTION_BADGES in FlowGraphView.tsx.`);
	}
	return variant;
}

/**
 * The chart of a loaded graph: header, canvas (pan, zoom, fit; read-only), legend and the details of the selected
 * step. Only draws; loading and errors are FlowGraph's job.
 */
export function FlowGraphView({ result, refreshError }: { result: FlowGraphResult; refreshError?: string }) {
	const { graph, execution } = result;
	const columnRef = useRef<HTMLDivElement>(null);
	// The plan is made once, from the first measured width and the graph then loaded: a refresh of a running flow
	// must not flip the layout under the reader's eyes.
	const [baseline, setBaseline] = useState<{ graph: FlowGraphResult['graph']; width: number } | undefined>(undefined);
	const [chosenDirection, setChosenDirection] = useState<LayoutDirection | undefined>(undefined);
	useLayoutEffect(() => {
		const width = columnRef.current?.offsetWidth ?? 0;
		if (baseline === undefined && width > 0 && graph.nodes.length > 0) {
			setBaseline({ graph, width });
		}
	}, [baseline, graph]);
	// Parents the reader folded (true) or unfolded (false); the others follow the default rule. Kept by step id, so a refresh of a running flow keeps them.
	const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
	const collapsed = useMemo(() => {
		const folded = defaultCollapsedIds(buildGraphTree(graph));
		for (const [id, fold] of toggled) {
			if (fold) {
				folded.add(id);
			} else {
				folded.delete(id);
			}
		}
		return folded;
	}, [graph, toggled]);
	const toggleCollapse = (stepId: string) =>
		setToggled(previous => new Map(previous).set(stepId, !collapsed.has(stepId)));
	// The direction the chart opens with (with the default folding): folding a parent later must not flip it.
	const openingDirection = useMemo(
		() =>
			baseline
				? planChartView(
						baseline.graph,
						baseline.width,
						window.innerHeight,
						undefined,
						defaultCollapsedIds(buildGraphTree(baseline.graph))
					).direction
				: undefined,
		[baseline]
	);
	const plan = useMemo(
		() =>
			baseline
				? planChartView(
						baseline.graph,
						baseline.width,
						window.innerHeight,
						chosenDirection ?? openingDirection,
						collapsed
					)
				: undefined,
		[baseline, chosenDirection, openingDirection, collapsed]
	);
	const direction: LayoutDirection = plan?.direction ?? 'LR';
	const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
	const colorMode = useShellColorMode();
	const { layout: panelLayout, density: panelDensity } = useStepPanelExperiment();
	const [focusedOnStep, setFocusedOnStep] = useState(false);
	const focusId = useMemo(
		() => (graph.nodes.length > 0 ? pickFocusStep(graph, direction, collapsed) : ''),
		[graph, direction, collapsed]
	);

	const elements = useMemo(
		() => toFlowElements(graph, direction, selectedId, { collapsed, onToggle: toggleCollapse }),
		// toggleCollapse is rebuilt every render and only reads `collapsed`, already a dependency.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[graph, direction, selectedId, collapsed]
	);
	const mode = describeChartMode(execution);
	const focusLabel = graph.nodes.find(n => n.id === focusId)?.label;
	const selected = graph.nodes.find(node => node.id === selectedId);
	const edgeKinds = useMemo(() => new Set(graph.edges.map(edge => edge.kind)), [graph]);

	const definitionNote = definitionNoteOf(result);
	const pathLabels = useMemo(() => new Set(graph.nodes.map(node => nodeStyle(node).label)), [graph]);
	const labelOf = (stepId: string): string => graph.nodes.find(node => node.id === stepId)?.label ?? stepId;

	if (graph.nodes.length === 0) {
		return (
			<EmptyChartNotice>
				Flow '{result.flowName}' has no step to draw ({result.flowFile}). Add steps to the flow file, then
				reload.
			</EmptyChartNotice>
		);
	}

	return (
		<ChartPageLayout>
			<ChartHeader
				title={result.flowId}
				titleHint={result.flowFile}
				alias={result.flowName !== result.flowId ? result.flowName : undefined}
				summary={summarizeStatuses(graph)}
				note={definitionNote}
				modeTitle={mode.title}
				modeBadge={
					execution && (
						<Badge
							label={
								execution.paused
									? PAUSED_LABEL
									: execution.workspaceWait
										? WAITING_FOR_WORKSPACE_LABEL
										: execution.status
							}
							variant={
								execution.paused || execution.workspaceWait
									? 'warning'
									: executionBadge(execution.status)
							}
						/>
					)
				}
				modeHint={mode.hint}
			/>

			{refreshError !== undefined && (
				<WarningBanner role="alert">
					The chart could not be refreshed: {refreshError} The last known state is shown; it is retried every
					few seconds.
				</WarningBanner>
			)}

			{execution?.paused && (
				<WarningBanner role="status" label="Run paused">
					Paused: no new step starts, the steps already running finish.
					{execution.paused.reason !== undefined && ` Reason: ${execution.paused.reason}.`} Resume with: flow
					unpause {execution.executionId}
				</WarningBanner>
			)}

			{execution?.workspaceWait && (
				<WarningBanner role="status" label="Waiting for a workspace">
					{execution.workspaceWait.message}
				</WarningBanner>
			)}

			{graph.warnings && graph.warnings.length > 0 && (
				<WarningBanner role="status" label="Chart warnings" lines={graph.warnings} />
			)}

			<ChartPageLayout>
				<ChartColumn columnRef={columnRef}>
					<ReactFlowProvider>
						<ChartToolbar
							onFit={() => setFocusedOnStep(false)}
							direction={direction}
							onToggleDirection={() => {
								setFocusedOnStep(false);
								setChosenDirection(direction === 'LR' ? 'TB' : 'LR');
							}}
							hint={
								focusedOnStep
									? `Zoomed in on step '${focusLabel}' (readable size). The whole flow does not fit at that size: drag to move along it, or use Fit to view to see all of it, smaller.`
									: selected === undefined
										? 'Click a step to see its status, path, inputs, outputs and error.'
										: undefined
							}
						/>
						{plan && (
							<StepPanelDock
								layout={panelLayout}
								canvas={
									<ChartCanvasFrame height={plan.canvasHeight}>
										<ReactFlow
											// A new layout direction is a new chart: remounting re-runs the initial fit.
											key={direction}
											nodes={elements.nodes}
											edges={elements.edges}
											nodeTypes={NODE_TYPES}
											// Same as the shell: xyflow's class name re-scopes the shell's color tokens.
											colorMode={colorMode}
											minZoom={0.1}
											maxZoom={2}
											// On a canvas taller than the window the page scrolls over it: zooming needs ctrl/cmd + wheel.
											zoomOnScroll={!plan.grown}
											preventScrolling={!plan.grown}
											nodesDraggable={false}
											nodesConnectable={false}
											edgesFocusable={false}
											elementsSelectable
											onNodeClick={(_event, node) => setSelectedId(node.id)}
											onPaneClick={() => setSelectedId(undefined)}
											proOptions={{ hideAttribution: true }}
										>
											<Background color="var(--color-border)" gap={20} />
											<InitialViewport
												focusId={focusId}
												focus={plan.focus}
												direction={direction}
												onFocused={setFocusedOnStep}
											/>
										</ReactFlow>
									</ChartCanvasFrame>
								}
								panel={
									selected === undefined ? undefined : (
										<StepDetailsPanel
											step={selected}
											labelOf={labelOf}
											onSelectStep={setSelectedId}
											logsPath={
												execution && executionStepLogsPath(execution.executionId, selected.id)
											}
											onClose={() => setSelectedId(undefined)}
											layout={panelLayout}
											density={panelDensity}
										/>
									)
								}
							/>
						)}
					</ReactFlowProvider>
					<GraphLegend
						modeHint={mode.hint}
						showStatuses={execution !== undefined}
						edgeKinds={edgeKinds}
						pathLabels={pathLabels}
						showPath={graph.nodes.some(node => node.path !== undefined)}
					/>
				</ChartColumn>
			</ChartPageLayout>
		</ChartPageLayout>
	);
}
