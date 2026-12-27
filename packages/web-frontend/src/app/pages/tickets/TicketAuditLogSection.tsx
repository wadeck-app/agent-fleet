import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';

import { Badge } from '@framework/components/primitives/Badge';
import { Button } from '@framework/components/primitives/Button';
import { formatRelativeTime } from '@framework/utils/formatting/DateFormat';
import type { TicketHistoryEntry } from '@shared/api/tickets.contract';
import { B2F_TASKS_UPDATED, B2F_TICKET_COMMENT_ADDED, B2F_TICKET_UPDATED } from '@shared/transport';
import { ArrowRight, Loader2 } from 'lucide-react';
import remarkGfm from 'remark-gfm';

import { useTransport } from '@/transport/useTransport';

import { ticketsApi } from './tickets.api';

/**
 * Get label and content for audit entry
 */
function getAuditEntryData(
	entry: TicketHistoryEntry,
	expanded: Set<string>,
	onExpand: (id: string) => void
): {
	label: string;
	content: React.ReactNode;
} {
	const isExpanded = expanded.has(entry.id);

	switch (entry.event) {
		case 'ticket.created': {
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const status = entry.data.status as string | undefined;
			return {
				label: 'Ticket created',
				content: status ? (
					<Badge variant="secondary" className="text-xs">
						{status.replace(/_/g, ' ')}
					</Badge>
				) : null,
			};
		}
		case 'ticket.transitioned': {
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const from = entry.data.from as string | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const to = entry.data.to as string | undefined;
			return {
				label: 'Status changed',
				content: (
					<span>
						<strong>{from?.replace(/_/g, ' ') ?? '?'}</strong>
						<ArrowRight className="mx-0.5 inline size-3" aria-hidden="true" />
						<strong>{to?.replace(/_/g, ' ') ?? '?'}</strong>
					</span>
				),
			};
		}
		case 'ticket.comment_created': {
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const content = entry.data.content as string | undefined;
			if (!content) {
				return { label: 'Comment added', content: null };
			}
			if (content.length <= 100 || isExpanded) {
				// B8 fix: render comment content as markdown (same as TicketCommentsSection)
				return {
					label: 'Comment added',
					content: <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>,
				};
			}
			// B8 fix: render truncated content as markdown with an expand button
			return {
				label: 'Comment added',
				content: (
					<div>
						<ReactMarkdown remarkPlugins={[remarkGfm]}>{`${content.slice(0, 100)}...`}</ReactMarkdown>
						<Button
							variant="ghost"
							className={`
         h-auto cursor-pointer p-0 text-xs underline
         hover:text-foreground
       `}
							onClick={() => onExpand(entry.id)}
						>
							Show more
						</Button>
					</div>
				),
			};
		}
		case 'ticket.updated': {
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const changes = entry.data.changes as Record<string, { from: unknown; to: unknown }> | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const fields = entry.data.fields as string[] | undefined;

			if (changes) {
				const fieldEntries = Object.entries(changes).filter(([field]) => field !== 'version');
				if (fieldEntries.length === 0) {
					return { label: 'Ticket updated', content: null };
				}
				return {
					label: 'Ticket updated',
					content: (
						<table className="w-full text-xs">
							<colgroup>
								<col style={{ width: '5rem' }} />
								<col style={{ width: '45%' }} />
								<col />
							</colgroup>
							<tbody>
								{fieldEntries.map(([field, change]) => {
									const toValue = change.to;
									const fromValue = change.from;
									// Use JSON.stringify for objects/arrays, String() for primitives
									const serialize = (v: unknown): string => {
										if (v == null) {
											return '--';
										}
										if (typeof v === 'object') {
											return JSON.stringify(v, null, 2);
										}
										return String(v);
									};
									const fromStr = serialize(fromValue);
									const toStr = serialize(toValue);
									const isMultiLine = fromStr.includes('\n') || toStr.includes('\n');
									const truncate = (s: string, max: number) =>
										s.length > max ? s.slice(0, max) + '...' : s;
									return (
										<tr key={field}>
											<td
												className={`
             py-0.5 pr-3 pl-3 align-top font-medium text-foreground
           `}
											>
												{field}
											</td>
											{isMultiLine ? (
												<>
													<td
														className={`
               py-0.5 pr-2 align-top text-muted-foreground opacity-60
             `}
													>
														<pre className="break-all whitespace-pre-wrap line-through">
															{truncate(fromStr, 120)}
														</pre>
													</td>
													<td className="py-0.5 align-top text-muted-foreground">
														<pre className="break-all whitespace-pre-wrap">
															{truncate(toStr, 120)}
														</pre>
													</td>
												</>
											) : (
												<>
													<td
														className={`
               py-0.5 pr-2 align-top text-muted-foreground opacity-60
             `}
													>
														<span className="line-through">{truncate(fromStr, 40)}</span>
													</td>
													<td className="py-0.5 align-top text-muted-foreground">
														{truncate(toStr, 40)}
													</td>
												</>
											)}
										</tr>
									);
								})}
							</tbody>
						</table>
					),
				};
			}

			if (fields && fields.length > 0) {
				const visibleFields = fields.filter(f => f !== 'version');
				if (visibleFields.length === 0) {
					return { label: 'Ticket updated', content: null };
				}
				return {
					label: 'Ticket updated',
					content: <span className="text-muted-foreground">{visibleFields.join(', ')}</span>,
				};
			}

			return { label: 'Ticket updated', content: null };
		}
		case 'flow.feedback_submitted': {
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const rating = entry.data.rating as number | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const wentWell = entry.data.wentWell as string[] | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const wentWrong = entry.data.wentWrong as string[] | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const suggestions = entry.data.suggestions as string[] | undefined;
			return {
				label: 'Flow feedback submitted',
				content: (
					<div className="space-y-1.5">
						{rating != null && (
							<p className="text-xs">
								Rating: <strong>{rating}/5</strong>
							</p>
						)}
						{wentWell && wentWell.length > 0 && (
							<div className="space-y-0.5">
								<p className="text-xs text-muted-foreground">What went well</p>
								<ul className="list-inside list-disc">
									{wentWell.map((w, i) => (
										<li key={i} className="text-xs">
											{w}
										</li>
									))}
								</ul>
							</div>
						)}
						{wentWrong && wentWrong.length > 0 && (
							<div className="space-y-0.5">
								<p className="text-xs text-muted-foreground">What went wrong</p>
								<ul className="list-inside list-disc">
									{wentWrong.map((w, i) => (
										<li key={i} className="text-xs">
											{w}
										</li>
									))}
								</ul>
							</div>
						)}
						{suggestions && suggestions.length > 0 && (
							<div className="space-y-0.5">
								<p className="text-xs text-muted-foreground">Suggestions</p>
								<ul className="list-inside list-disc">
									{suggestions.map((s, i) => (
										<li key={i} className="text-xs">
											{s}
										</li>
									))}
								</ul>
							</div>
						)}
					</div>
				),
			};
		}
		default:
			throw new Error(`Unexpected switch value`);
	}
}

export function TicketAuditLogSection({
	ticketId,
	sortOrder = 'asc',
	showLabel = true,
}: {
	ticketId: string;
	sortOrder?: 'asc' | 'desc';
	showLabel?: boolean;
}) {
	// React Compiler opt-out: fetchAuditLog is an async fn called from effects without
	// proper dependency tracking; compiler generates invalid code for this pattern.
	'use no memo';

	const [entries, setEntries] = useState<TicketHistoryEntry[]>([]);
	const [loading, setLoading] = useState(true);
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const { transport } = useTransport();

	const onExpand = (id: string) => {
		setExpanded(prev => new Set([...prev, id]));
	};

	const fetchAuditLog = async () => {
		try {
			const response = await ticketsApi.getHistory(ticketId);
			setEntries(response.entries);
		} catch (err) {
			console.error('Failed to fetch audit log:', err);
		} finally {
			setLoading(false);
		}
	};

	// Sort entries based on sortOrder, filtering out ticket.updated when it only covers status
	// (status change is already represented by ticket.transitioned -- avoid duplicates)
	const sortedEntries = useMemo(() => {
		if (!entries) {
			return [];
		}
		const filtered = entries.filter(entry => {
			if (entry.event !== 'ticket.updated') {
				return true;
			}
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const changes = entry.data.changes as Record<string, unknown> | undefined;
			// violations-suppress: ts/no-unsafe-type-cast entry.data is Record<string,unknown> per TicketHistoryEntrySchema; cast required at payload boundary
			const fields = entry.data.fields as string[] | undefined;
			if (changes) {
				const nonVersionKeys = Object.keys(changes).filter(k => k !== 'version');
				if (nonVersionKeys.length === 1 && nonVersionKeys[0] === 'status') {
					return false;
				}
				if (nonVersionKeys.length === 0) {
					return false;
				}
			}
			if (fields) {
				const nonVersionFields = fields.filter(f => f !== 'version' && f !== 'status');
				if (nonVersionFields.length === 0) {
					return false;
				}
			}
			// No structured changes at all -- skip
			if (!changes && !fields) {
				return false;
			}
			return true;
		});
		const sorted = [...filtered];
		sorted.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
		return sortOrder === 'desc' ? sorted.reverse() : sorted;
	}, [entries, sortOrder]);

	useEffect(() => {
		fetchAuditLog();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ticketId]);

	// Real-time refresh on new comments, tasks, or ticket updates
	useEffect(() => {
		const unsubComment = transport.subscribe(
			B2F_TICKET_COMMENT_ADDED,
			() => {
				fetchAuditLog();
			},
			{ ticketId }
		);

		const unsubTicketUpdated = transport.subscribe(
			B2F_TICKET_UPDATED,
			() => {
				fetchAuditLog();
			},
			{ ticketId }
		);

		const unsubTask = transport.subscribe(B2F_TASKS_UPDATED, () => {
			fetchAuditLog();
		});

		return () => {
			unsubComment();
			unsubTicketUpdated();
			unsubTask();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ticketId, transport]);

	if (loading) {
		return (
			<div>
				{showLabel && (
					<p
						className={`
      mb-2 text-xs font-medium tracking-wide text-muted-foreground
    `}
					>
						Audit Log
					</p>
				)}
				<div className="flex flex-col items-center gap-3 py-8 text-muted-foreground">
					<Loader2 className="size-6 animate-spin" />
					<p className="text-sm">Loading...</p>
				</div>
			</div>
		);
	}

	return (
		<div>
			{showLabel && (
				<p
					className={`
     mb-2 text-xs font-medium tracking-wide text-muted-foreground
   `}
				>
					Audit Log
				</p>
			)}
			{sortedEntries.length === 0 ? (
				<p className="text-sm text-muted-foreground">No activity yet</p>
			) : (
				<div>
					{sortedEntries.map(entry => {
						const { label, content } = getAuditEntryData(entry, expanded, onExpand);
						if (entry.event === 'ticket.updated' && !content) {
							return null;
						}
						return (
							<div
								key={entry.id}
								className={`
         border-b py-2 text-xs
         last:border-b-0
       `}
							>
								<div className="flex flex-wrap items-center gap-1.5">
									<span className="font-medium text-foreground">{label}</span>
									{entry.author && (
										<Badge variant="outline" className="text-xs">
											{entry.author}
										</Badge>
									)}
									<span className="text-muted-foreground">{formatRelativeTime(entry.timestamp)}</span>
								</div>
								{content && <div className="mt-1 text-muted-foreground">{content}</div>}
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}
