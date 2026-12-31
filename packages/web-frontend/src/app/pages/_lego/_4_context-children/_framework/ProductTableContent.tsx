import type { Product } from '@shared/api/products.contract';

import { ProductDialogAdapter } from '@app/pages/_lego/_shared/ProductDialogAdapter';

import { DataTable } from './DataTable';
import { useDataTable } from './DataTableContext';

/**
 * Full product table (search, columns, create, bulk, pagination) with its edit dialog.
 * Used by the S3 and S10 scenarios.
 */
export function ProductTableContent() {
	const ctx = useDataTable<Product>();

	const handleSave = async (data: unknown) => {
		if (ctx.editingItem) {
			await ctx.service.updateProduct?.(ctx.editingItem.id, data);
		} else {
			await ctx.service.createProduct?.(data);
		}
		ctx.setDialogOpen(false);
		ctx.refresh();
	};

	return (
		<>
			<DataTable.Content>
				<DataTable.Toolbar>
					<DataTable.Search />
					<DataTable.ColumnVisibility />
					<DataTable.CreateButton dialog={ProductDialogAdapter} />
				</DataTable.Toolbar>
				<DataTable.BulkBar />
				<DataTable.Body />
				<DataTable.Footer>
					<DataTable.Pagination defaultSize={10} pageSizes={[10, 20, 50]} />
				</DataTable.Footer>
			</DataTable.Content>
			{ctx.dialogOpen && (
				<ProductDialogAdapter
					item={ctx.editingItem}
					onSave={handleSave}
					onClose={() => ctx.setDialogOpen(false)}
				/>
			)}
		</>
	);
}
