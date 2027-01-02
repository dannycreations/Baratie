import { DownloadCloud, FileText, Trash2 } from 'lucide-react';
import { memo, useCallback, useMemo, useRef } from 'react';

import { ICON_SIZES } from '../../app/constants';
import { errorHandler, ingredientRegistry } from '../../app/container';
import { InputType } from '../../core/InputType';
import { useKitchenStore } from '../../stores/useKitchenStore';
import { useRecipeStore } from '../../stores/useRecipeStore';
import { readFile, triggerDownload } from '../../utilities/fileUtil';
import { CopyButton, TooltipButton } from '../shared/Button';
import { FilePicker } from '../shared/input/FilePicker';
import { TextareaInput } from '../shared/input/TextareaInput';
import { SectionLayout } from '../shared/layout/SectionLayout';
import { SpiceLayout } from '../shared/layout/SpiceLayout';

import type { JSX, ReactNode, RefObject } from 'react';
import type { SpiceValue } from '../../core/IngredientRegistry';
import type { FilePickerRenderProps } from '../shared/input/FilePicker';

interface KitchenPanelProps {
  readonly type: 'input' | 'output';
}

const OutputCopyButton = memo((): JSX.Element => {
  const outputData = useKitchenStore((state) => state.outputData);
  return <CopyButton textToCopy={outputData} tooltipPosition="left" />;
});

const OutputDataContent = memo((): ReactNode => {
  const config = useKitchenStore((state) => state.outputPanelConfig);
  const data = useKitchenStore((state) => state.outputData);
  const placeholder = (config?.mode === 'textarea' ? config.placeholder : undefined) || 'Your Results Will Be Presented Here.';

  return <TextareaInput value={data} readOnly placeholder={placeholder} showLineNumbers wrapperClasses="flex-1-min-0" />;
});

interface InputTextareaProps {
  readonly disabled: boolean;
  readonly placeholder: string;
  readonly onFileRead: (file: File) => Promise<void>;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
}

const InputTextarea = memo<InputTextareaProps>(({ disabled, placeholder, onFileRead, textareaRef }): JSX.Element => {
  const data = useKitchenStore((state) => state.inputData);
  const setInputData = useKitchenStore((state) => state.setInputData);

  return (
    <TextareaInput
      value={data}
      disabled={disabled}
      placeholder={placeholder}
      showLineNumbers
      wrapperClasses="flex-1-min-0"
      onChange={setInputData}
      onFileDrop={onFileRead}
      textareaRef={textareaRef}
    />
  );
});

interface InputSpiceEditorProps {
  readonly targetIngredientId: string;
  readonly onFileRead: (file: File) => Promise<void>;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
}

const InputSpiceEditor = memo<InputSpiceEditorProps>(({ targetIngredientId, onFileRead, textareaRef }): JSX.Element => {
  const startUpdateBatch = useKitchenStore((state) => state.startUpdateBatch);
  const endUpdateBatch = useKitchenStore((state) => state.endUpdateBatch);
  const updateSpice = useRecipeStore((state) => state.updateSpice);
  const targetIngredient = useRecipeStore((state) => state.ingredients.find((ingredient) => ingredient.id === targetIngredientId));

  const handleSpiceChange = useCallback(
    (spiceId: string, rawValue: SpiceValue): void => {
      updateSpice(targetIngredientId, spiceId, rawValue);
    },
    [targetIngredientId, updateSpice],
  );

  if (!targetIngredient) {
    return <InputTextarea disabled={false} placeholder="Place Raw Ingredients Here." onFileRead={onFileRead} textareaRef={textareaRef} />;
  }

  const definition = ingredientRegistry.get(targetIngredient.ingredientId);
  errorHandler.assert(definition, 'Could not find definition for target ingredient in spice editor.');

  return (
    <SpiceLayout
      ingredient={definition}
      currentSpices={targetIngredient.spices}
      onSpiceChange={handleSpiceChange}
      onLongPressStart={startUpdateBatch}
      onLongPressEnd={endUpdateBatch}
    />
  );
});

interface InputDataContentProps {
  readonly onFileRead: (file: File) => Promise<void>;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
}

const InputDataContent = memo<InputDataContentProps>(({ onFileRead, textareaRef }): ReactNode => {
  const config = useKitchenStore((state) => state.inputPanelConfig);

  if (config?.mode === 'spiceEditor') {
    return <InputSpiceEditor targetIngredientId={config.targetIngredientId} onFileRead={onFileRead} textareaRef={textareaRef} />;
  }

  const isTextareaDisabled = config?.mode === 'textarea' && (config.disabled ?? false);
  const placeholder = (config?.mode === 'textarea' && config.placeholder) || 'Place Raw Ingredients Here.';

  return <InputTextarea disabled={isTextareaDisabled} placeholder={placeholder} onFileRead={onFileRead} textareaRef={textareaRef} />;
});

export const KitchenPanel = memo<KitchenPanelProps>(({ type }): JSX.Element => {
  const isInput = type === 'input';
  const config = useKitchenStore((state) => (isInput ? state.inputPanelConfig : state.outputPanelConfig));
  const isEmpty = useKitchenStore((state) => (isInput ? state.inputData.length === 0 : state.outputData.length === 0));

  const importOperationRef = useRef<number>(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const title = config?.title?.() || (isInput ? 'Input' : 'Output');

  const handleFileRead = useCallback(async (file: File): Promise<void> => {
    const operationId = ++importOperationRef.current;

    const { result: buffer, error } = await errorHandler.attemptAsync(() => {
      return readFile(file, 'readAsArrayBuffer', 'File to ArrayBuffer');
    }, `Read File: ${file.name}`);

    if (operationId !== importOperationRef.current || error || !buffer) {
      return;
    }

    const stringResult = new InputType(buffer).cast('string');
    useKitchenStore.getState().setInputData(stringResult.value);
  }, []);

  const handleClearInput = useCallback((): void => {
    importOperationRef.current++;
    useKitchenStore.getState().setInputData('');
    inputRef.current?.focus();
  }, []);

  const handleDownloadOutput = useCallback((): void => {
    const data = useKitchenStore.getState().outputData;
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
    const fileName = `baratie_output_${timestamp}.txt`;
    triggerDownload(data, fileName);
  }, []);

  const renderFilePickerTrigger = useCallback(
    ({ trigger }: FilePickerRenderProps) => (
      <TooltipButton
        icon={<FileText size={ICON_SIZES.SM} />}
        variant="stealth"
        tooltipContent="Open File..."
        tooltipPosition="left"
        onClick={trigger}
      />
    ),
    [],
  );

  const renderActions = useMemo(() => {
    if (!isInput) {
      const defaultOutputActions: ReactNode[] = [
        <TooltipButton
          key="download-button"
          icon={<DownloadCloud size={ICON_SIZES.SM} />}
          variant="stealth"
          disabled={isEmpty}
          tooltipContent="Save Output"
          tooltipPosition="left"
          onClick={handleDownloadOutput}
        />,
        <OutputCopyButton key="copy-button" />,
      ];

      if (config?.mode === 'custom' && typeof config.actions === 'function') {
        return config.actions(defaultOutputActions);
      }

      return defaultOutputActions;
    }

    const showClearButton = !config || (config.mode === 'textarea' && 'showClear' in config && config.showClear);

    const defaultInputActions: ReactNode[] = [
      <FilePicker key="file-picker" accept="*/*" onFileSelect={handleFileRead}>
        {renderFilePickerTrigger}
      </FilePicker>,
    ];

    if (showClearButton) {
      defaultInputActions.push(
        <TooltipButton
          key="clear-button"
          icon={<Trash2 size={ICON_SIZES.SM} />}
          variant="danger"
          disabled={isEmpty}
          tooltipContent="Clear Input"
          tooltipPosition="left"
          onClick={handleClearInput}
        />,
      );
    }

    if (config?.mode === 'custom' && typeof config.actions === 'function') {
      return config.actions(defaultInputActions);
    }

    return defaultInputActions;
  }, [config, handleClearInput, handleDownloadOutput, handleFileRead, isEmpty, isInput, renderFilePickerTrigger]);

  const renderContent = useMemo((): ReactNode => {
    if (config?.mode === 'custom' && typeof config.content === 'function') {
      return config.content();
    }

    return isInput ? <InputDataContent onFileRead={handleFileRead} textareaRef={inputRef} /> : <OutputDataContent />;
  }, [config, isInput, handleFileRead]);

  return (
    <SectionLayout headerLeft={title} headerRight={renderActions} className="panel-half-height" contentClasses="flex-col-gap-2 h-full">
      {renderContent}
    </SectionLayout>
  );
});
