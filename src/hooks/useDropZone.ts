import { useCallback, useState } from 'react';

import type { DragEvent } from 'react';

interface DropZoneProps<T> {
  readonly disabled?: boolean;
  readonly effect?: 'copy' | 'move' | 'link';
  readonly canAccept?: (dataTransfer: DataTransfer) => boolean;
  readonly onDrop?: (data: T) => void;
  readonly onExtract: (dataTransfer: DataTransfer) => T | undefined;
}

interface DropZoneReturn<E extends HTMLElement> {
  readonly isDragOver: boolean;
  readonly dropZoneProps: {
    readonly onDragEnter: (event: DragEvent<E>) => void;
    readonly onDragLeave: (event: DragEvent<E>) => void;
    readonly onDragOver: (event: DragEvent<E>) => void;
    readonly onDrop: (event: DragEvent<E>) => void;
  };
}

export const useDropZone = <T, E extends HTMLElement>({
  canAccept,
  onExtract,
  onDrop,
  disabled = false,
  effect = 'copy',
}: DropZoneProps<T>): DropZoneReturn<E> => {
  const [isDragOver, setIsDragOver] = useState(false);

  const accepts = useCallback(
    (dataTransfer: DataTransfer): boolean => (canAccept ? canAccept(dataTransfer) : onExtract(dataTransfer) !== undefined),
    [canAccept, onExtract],
  );

  const handleDragEnter = useCallback(
    (event: DragEvent<E>): void => {
      if (disabled || !accepts(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setIsDragOver(true);
    },
    [disabled, accepts],
  );

  const handleDragLeave = useCallback((event: DragEvent<E>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setIsDragOver(false);
  }, []);

  const handleDragOver = useCallback(
    (event: DragEvent<E>): void => {
      if (event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      event.dataTransfer.dropEffect = !disabled && accepts(event.dataTransfer) ? effect : 'none';
    },
    [disabled, accepts, effect],
  );

  const handleDrop = useCallback(
    (event: DragEvent<E>): void => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragOver(false);
      if (disabled || !onDrop) {
        return;
      }

      const data = onExtract(event.dataTransfer);
      if (data !== undefined) {
        onDrop(data);
      }
    },
    [disabled, onExtract, onDrop],
  );

  return {
    isDragOver,
    dropZoneProps: {
      onDragEnter: handleDragEnter,
      onDragLeave: handleDragLeave,
      onDragOver: handleDragOver,
      onDrop: handleDrop,
    },
  };
};
