import { type EditMode, EditModesContent } from '../_framework/EditModesContent';

export function S11Content({ editMode }: { editMode: EditMode }) {
	return <EditModesContent editMode={editMode} getDeleteConfirmMessage={() => 'Delete this item?'} />;
}
