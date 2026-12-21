/** One node of an extension slot answer (`/api/slots/<slot>`): a DSL component, rendered as is. */
export interface SlotNode {
	$type: string;
	[prop: string]: unknown;
}

/** What `GET /api/slots/<slot>` answers: the nodes the modules contributed, in order. The type of the slot sources (`response: SlotNodes`). */
export type SlotNodes = SlotNode[];
