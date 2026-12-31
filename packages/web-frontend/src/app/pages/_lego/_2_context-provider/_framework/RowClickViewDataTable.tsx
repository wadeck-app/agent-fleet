import type { ColumnDef } from '@framework/lego/types/ColTypes';
import type { DataTableFeature } from '@framework/lego/types/FeatureTypes';
import type { Product } from '@shared/api/products.contract';

import { useProductDomain } from './ProductDomainContext';
import { ViewDataTable } from './ViewDataTable';

/**
 * ===========================================================================================
 * ROW-CLICK VIEW DATA TABLE
 * ===========================================================================================
 *
 * Extension of ViewDataTable that adds row-click selection behavior.
 * Used in master-detail scenarios where clicking a row should update context.selectedItem.
 *
 * Unlike SelectableViewDataTable, this does NOT add an extra "Actions" column.
 * Rows are clickable and update the selected item via context.actions.selectItem().
 *
 * ===========================================================================================
 */

export interface RowClickViewDataTableProps<T = Product> {
	columns: ColumnDef<T>[];
	features: DataTableFeature[];
}

export function RowClickViewDataTable<T extends Product = Product>({
	columns,
	features,
}: RowClickViewDataTableProps<T>) {
	const context = useProductDomain();

	/**
	 * Handle row click to select item
	 */
	const handleRowClick = (item: T) => {
		void context.actions.selectItem(item.id);
	};

	return (
		<ViewDataTable<T>
			columns={columns}
			features={features}
			enableRowClick
			onRowClick={handleRowClick}
			getRowClassName={() => 'cursor-pointer hover:bg-accent/20'}
		/>
	);
}
