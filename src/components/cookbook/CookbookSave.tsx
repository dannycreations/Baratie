import { memo, useCallback, useRef } from 'react';

import { useAutoFocus } from '../../hooks/useAutoFocus';
import { useCookbookStore } from '../../stores/useCookbookStore';
import { useRecipeStore } from '../../stores/useRecipeStore';
import { StringInput } from '../shared/input/StringInput';
import { FormLayout } from '../shared/layout/FormLayout';

import type { JSX, KeyboardEvent } from 'react';

interface CookbookSaveProps {
  readonly isModalOpen: boolean;
  readonly onClose: () => void;
}

export const CookbookSave = memo<CookbookSaveProps>(({ isModalOpen, onClose }): JSX.Element => {
  const nameInput = useCookbookStore((state) => state.nameInput);
  const setName = useCookbookStore((state) => state.setName);
  const upsert = useCookbookStore((state) => state.upsert);
  const isRecipeEmpty = useRecipeStore((state) => state.ingredients.length === 0);

  const nameRef = useRef<HTMLInputElement>(null);
  useAutoFocus(nameRef, isModalOpen);

  const handleClear = useCallback((): void => {
    setName('');
  }, [setName]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>): void => {
      if (event.key === 'Enter' && nameInput.trim() && !isRecipeEmpty) {
        upsert();
        onClose();
      }
    },
    [nameInput, isRecipeEmpty, upsert, onClose],
  );

  return (
    <div className="flex-col-gap-2">
      <FormLayout label="Recipe Name:" inputId="recipeName" inputWrapperClasses="w-full">
        {(id) => (
          <StringInput
            id={id}
            inputRef={nameRef}
            type="text"
            value={nameInput}
            placeholder="Enter Recipe Name..."
            showClearButton
            onChange={setName}
            onKeyDown={handleKeyDown}
            onClear={handleClear}
          />
        )}
      </FormLayout>
      {isRecipeEmpty && (
        <p className="info-message-box text-warning-fg">Your recipe is empty. Add ingredients from the panel on the left before saving.</p>
      )}
    </div>
  );
});
