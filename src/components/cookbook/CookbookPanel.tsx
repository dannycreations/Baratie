import { DownloadCloud, Save, UploadCloud } from 'lucide-react';
import { memo, useCallback, useState } from 'react';

import { ICON_SIZES } from '../../app/constants';
import { useCookbookStore } from '../../stores/useCookbookStore';
import { useModalStore } from '../../stores/useModalStore';
import { useRecipeStore } from '../../stores/useRecipeStore';
import { TooltipButton } from '../shared/Button';
import { FilePicker } from '../shared/input/FilePicker';
import { Modal } from '../shared/Modal';
import { CookbookLoad } from './CookbookLoad';
import { CookbookSave } from './CookbookSave';

import type { JSX } from 'react';

interface SaveHeaderActionsProps {
  readonly onClose: () => void;
}

const SaveHeaderActions = memo<SaveHeaderActionsProps>(({ onClose }): JSX.Element => {
  const isNameEmpty = useCookbookStore((state) => !state.nameInput.trim());
  const isRecipeEmpty = useRecipeStore((state) => state.ingredients.length === 0);
  const exportCurrent = useCookbookStore((state) => state.exportCurrent);
  const upsert = useCookbookStore((state) => state.upsert);

  const isSaveDisabled = isNameEmpty || isRecipeEmpty;

  const handleSave = useCallback((): void => {
    upsert();
    onClose();
  }, [onClose, upsert]);

  return (
    <>
      <TooltipButton
        icon={<DownloadCloud size={ICON_SIZES.SM} />}
        variant="stealth"
        disabled={isSaveDisabled}
        tooltipContent="Export Recipe to JSON"
        onClick={exportCurrent}
      />
      <TooltipButton
        icon={<Save size={ICON_SIZES.SM} />}
        variant="primary"
        disabled={isSaveDisabled}
        tooltipContent="Save to Browser Storage"
        onClick={handleSave}
      />
    </>
  );
});

const LoadHeaderActions = memo((): JSX.Element => {
  const isExportDisabled = useCookbookStore((state) => state.recipes.length === 0);
  const exportAll = useCookbookStore((state) => state.exportAll);
  const importFromFile = useCookbookStore((state) => state.importFromFile);

  return (
    <>
      <FilePicker accept=".json" onFileSelect={importFromFile}>
        {({ trigger }) => (
          <TooltipButton icon={<UploadCloud size={ICON_SIZES.SM} />} variant="stealth" tooltipContent="Import from JSON File" onClick={trigger} />
        )}
      </FilePicker>
      <TooltipButton
        icon={<DownloadCloud size={ICON_SIZES.SM} />}
        variant="stealth"
        disabled={isExportDisabled}
        tooltipContent="Export All Saved Recipes"
        onClick={exportAll}
      />
    </>
  );
});

const clearRecipeName = (): void => {
  useCookbookStore.getState().setName('');
};

export const CookbookPanel = memo((): JSX.Element => {
  const cookbookMode = useModalStore((state) => (state.currentModal?.type === 'cookbook' ? state.currentModal.props.mode : null));
  const closeModal = useModalStore((state) => state.closeModal);

  const [lastMode, setLastMode] = useState<'save' | 'load'>('load');

  const isModalOpen = cookbookMode !== null;
  if (cookbookMode !== null && cookbookMode !== lastMode) {
    setLastMode(cookbookMode);
  }
  const activeMode = cookbookMode ?? lastMode;

  const title = activeMode === 'save' ? 'Add to Cookbook' : 'Open from Cookbook';
  const headerActions = activeMode === 'save' ? <SaveHeaderActions onClose={closeModal} /> : <LoadHeaderActions />;
  const bodyContent =
    activeMode === 'save' ? (
      <CookbookSave isModalOpen={isModalOpen} onClose={closeModal} />
    ) : (
      <CookbookLoad isModalOpen={isModalOpen} onClose={closeModal} />
    );

  return (
    <Modal isOpen={isModalOpen} size="lg" title={title} headerActions={headerActions} onClose={closeModal} onExited={clearRecipeName}>
      {bodyContent}
    </Modal>
  );
});
