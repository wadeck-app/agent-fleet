import { type EditMode, EditModesContent } from '../_framework/EditModesContent';

export function SEditContent({ editMode }: { editMode: EditMode }) {
	return <EditModesContent editMode={editMode} getDeleteConfirmMessage={item => `Delete product "${item.name}"?`} />;
}
