import { useState } from 'react';

import { Button } from '@framework/components/primitives/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@framework/components/primitives/Card';
import type { CreateProduct, Product } from '@shared/api/products.contract';
import { Plus } from 'lucide-react';

import { ProductDialogAdapter } from '@app/pages/_lego/_shared/ProductDialogAdapter';
import { ProductForm } from '@app/pages/_lego/_shared/ProductForm';
import { productsService } from '@app/pages/_lego/_shared/api/ProductsService';

import { PipelineBody } from './PipelineBody';
import { PipelineContent } from './PipelineContent';
import { usePipelineContext } from './PipelineContext';
import { PipelineCrudBody } from './PipelineCrudBody';
import { PipelineSearch } from './PipelineSearch';
import { PipelineToolbar } from './PipelineToolbar';

export type EditMode = 'dialog' | 'inline' | 'below';

export interface EditModesContentProps {
	editMode: EditMode;
	getDeleteConfirmMessage: (item: Product) => string;
}

export function EditModesContent({ editMode, getDeleteConfirmMessage }: EditModesContentProps) {
	const { refresh } = usePipelineContext<Product>();
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editingItem, setEditingItem] = useState<Product | null>(null);

	const handleCreate = () => {
		setEditingItem(null);
		setDialogOpen(true);
	};

	const handleEdit = (item: Product) => {
		setEditingItem(item);
		if (editMode !== 'below') {
			setDialogOpen(true);
		}
	};

	const handleDelete = async (item: Product) => {
		if (confirm(getDeleteConfirmMessage(item))) {
			await productsService.deleteProduct(item.id);
			refresh();
		}
	};

	const handleDialogClose = () => {
		setDialogOpen(false);
		setEditingItem(null);
		refresh();
	};

	const handleDialogSave = async (data: unknown) => {
		console.log('Save:', data);
	};

	const handleSaveBelow = async (data: CreateProduct) => {
		if (editingItem) {
			await productsService.updateProduct(editingItem.id, { ...data, version: editingItem.version });
			setEditingItem(null);
			refresh();
		}
	};

	return (
		<>
			<PipelineContent>
				<PipelineToolbar>
					<PipelineSearch />
					<Button onClick={handleCreate}>
						<Plus className="size-4" />
						Add
					</Button>
				</PipelineToolbar>
				{editMode === 'below' ? (
					<PipelineBody showPagination onRowClick={handleEdit} showCursor />
				) : (
					<PipelineCrudBody showPagination onEdit={handleEdit} onDelete={handleDelete} />
				)}
			</PipelineContent>

			{dialogOpen && (
				<ProductDialogAdapter item={editingItem} onSave={handleDialogSave} onClose={handleDialogClose} />
			)}

			{editMode === 'below' && editingItem && (
				<Card>
					<CardHeader>
						<CardTitle>Edit Product: {editingItem.name}</CardTitle>
					</CardHeader>
					<CardContent>
						<ProductForm
							initialData={editingItem}
							onSubmit={handleSaveBelow}
							onCancel={() => setEditingItem(null)}
							submitLabel="Update Product"
						/>
					</CardContent>
				</Card>
			)}
		</>
	);
}
