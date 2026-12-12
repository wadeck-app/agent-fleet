import { ChartLegend, type ChartLegendEntry, Text } from '@wadeck-app/dsl-ui';

import { EDGE_LEGEND, edgeStyle } from '../commons/EdgeStyle.js';
import { PATH_LEGEND } from '../commons/NodeAppearance.js';
import { STATUS_LEGEND, type StatusStyle, statusStyle } from '../commons/StatusStyle.js';

interface GraphLegendProps {
	/** What the chart shows, in the words of the header (ChartMode). */
	modeHint: string;
	/** Status entries only mean something when the graph carries a run. */
	showStatuses: boolean;
	/** Edge kinds present in the graph: the legend explains what is drawn, not what could be. */
	edgeKinds: ReadonlySet<string>;
	/** Labels of the path-only looks (skipped, not reached) present in the graph. */
	pathLabels?: ReadonlySet<string>;
	/** The graph carries the path of a run: explain the numbers and the heavy/faded edges. */
	showPath?: boolean;
}

function statusEntry(style: StatusStyle): ChartLegendEntry {
	const text = `${style.glyph} ${style.label}`;
	const { marker } = style;
	return marker.shape === 'line'
		? { text, shape: 'line', color: marker.color, dash: marker.dash }
		: { text, shape: marker.shape, colors: marker.colors };
}

/**
 * The legend under the chart: what the chart shows, the status and path looks, the notes on the run order and the heavy
 * edges, and one line sample per edge kind present. Markers are those of the dsl-ui charts (ChartLegend); a status wears
 * its fill and border colours side by side, an edge its colour and the nearest dash the marker draws.
 */
export function GraphLegend({ modeHint, showStatuses, edgeKinds, pathLabels, showPath }: GraphLegendProps) {
	const items: ChartLegendEntry[] = [{ text: <Text text={modeHint} size="inherit" weight="medium" /> }];
	if (showStatuses) {
		items.push(...STATUS_LEGEND.map(status => statusEntry(statusStyle(status))));
	}
	items.push(...PATH_LEGEND.filter(style => pathLabels?.has(style.label)).map(statusEntry));
	if (showPath) {
		items.push(
			{ text: "1, 2, ...: run order (recorded: start of each step's latest attempt)" },
			{
				text: 'heavy edge: followed by the run; faded edge: not followed (both inferred from dependencies and times, not recorded)',
			}
		);
	}
	for (const entry of EDGE_LEGEND.filter(candidate => edgeKinds.has(candidate.kind))) {
		const style = edgeStyle(entry.kind);
		items.push({ text: entry.description, shape: 'line', color: style.stroke, dash: style.legendDash });
	}
	return <ChartLegend label="Legend" items={items} />;
}
