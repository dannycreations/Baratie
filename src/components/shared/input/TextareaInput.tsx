import { cn } from 'cn';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useDropZone } from '../../../hooks/useDropZone';
import { OVERSCAN_LINES, useLineNumber } from '../../../hooks/useLineNumber';
import { DropZoneLayout } from '../layout/DropZoneLayout';

import type { ChangeEvent, JSX, RefObject } from 'react';

const canAcceptFile = (dt: DataTransfer): boolean => dt.types.includes('Files');
const extractFirstFile = (dt: DataTransfer): File | undefined => dt.files?.[0];
const SCROLL_UPDATE_ROW_THRESHOLD = OVERSCAN_LINES / 2;

const scrollToBottom = (element: HTMLTextAreaElement): void => {
  if (element.scrollHeight > element.clientHeight) {
    element.scrollTop = element.scrollHeight;
  }
};

interface LineNumberGutterProps {
  readonly value: string;
  readonly textarea: HTMLTextAreaElement | null;
}

const LineNumberGutter = memo<LineNumberGutterProps>(({ value, textarea }): JSX.Element => {
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const lastScrollRowRef = useRef(0);
  const lineHeightRef = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);

  const virtualizedLines = useLineNumber({ value, textarea, scrollTop });

  useLayoutEffect(() => {
    lineHeightRef.current = virtualizedLines.lineHeight;
    if (textarea && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = textarea.scrollTop;
    }
  }, [textarea, virtualizedLines]);

  useEffect(() => {
    if (!textarea) {
      return;
    }

    const handleScroll = (): void => {
      const newScrollTop = textarea.scrollTop;
      if (lineNumbersRef.current) {
        lineNumbersRef.current.scrollTop = newScrollTop;
      }

      const lineHeight = lineHeightRef.current;
      if (lineHeight <= 0) {
        setScrollTop(newScrollTop);
        return;
      }

      if (newScrollTop === 0 && lastScrollRowRef.current !== 0) {
        lastScrollRowRef.current = 0;
        setScrollTop(0);
        return;
      }

      const newRow = Math.floor(newScrollTop / lineHeight);
      if (Math.abs(newRow - lastScrollRowRef.current) >= SCROLL_UPDATE_ROW_THRESHOLD) {
        lastScrollRowRef.current = newRow;
        setScrollTop(newScrollTop);
      }
    };

    textarea.addEventListener('scroll', handleScroll, { passive: true });
    return () => textarea.removeEventListener('scroll', handleScroll);
  }, [textarea]);

  return (
    <div ref={lineNumbersRef} className="input-textarea-gutter">
      <div style={{ paddingTop: `${virtualizedLines.paddingTop}px`, paddingBottom: `${virtualizedLines.paddingBottom}px` }}>
        {virtualizedLines.visibleItems.map(({ key, number }) => (
          <div key={key} style={{ height: virtualizedLines.lineHeight }}>
            {number ?? ''}
          </div>
        ))}
      </div>
    </div>
  );
});

interface TextareaInputProps {
  readonly value: string;
  readonly onChange?: (value: string) => void;
  readonly onFileDrop?: (file: File) => void;
  readonly showLineNumbers?: boolean;
  readonly wrapperClasses?: string;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly readOnly?: boolean;
  readonly rows?: number;
  readonly id?: string;
  readonly textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

export const TextareaInput = memo<TextareaInputProps>(
  ({
    value,
    onChange,
    onFileDrop,
    wrapperClasses = '',
    showLineNumbers = false,
    disabled,
    placeholder = '',
    readOnly,
    rows,
    id,
    textareaRef: externalRef,
  }): JSX.Element => {
    const [textareaEl, setTextareaEl] = useState<HTMLTextAreaElement | null>(null);
    const snapRafRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (snapRafRef.current !== null) {
          cancelAnimationFrame(snapRafRef.current);
          snapRafRef.current = null;
        }
      };
    }, []);

    const setTextareaRef = useCallback(
      (node: HTMLTextAreaElement | null): void => {
        if (externalRef) {
          externalRef.current = node;
        }
        if (showLineNumbers) {
          setTextareaEl(node);
        }
      },
      [externalRef, showLineNumbers],
    );

    const { isDragOver, dropZoneProps } = useDropZone<File, HTMLDivElement>({
      disabled: disabled || !onFileDrop,
      canAccept: canAcceptFile,
      onExtract: extractFirstFile,
      onDrop: onFileDrop,
    });

    const handleChange = useCallback(
      (event: ChangeEvent<HTMLTextAreaElement>): void => {
        const target = event.target;
        onChange?.(target.value);

        const isDelete = event.nativeEvent instanceof InputEvent && event.nativeEvent.inputType.startsWith('delete');
        if (isDelete || target.selectionEnd !== target.value.length) {
          return;
        }

        scrollToBottom(target);

        if (snapRafRef.current === null) {
          snapRafRef.current = requestAnimationFrame(() => {
            snapRafRef.current = null;
            scrollToBottom(target);
          });
        }
      },
      [onChange],
    );

    return (
      <div className={cn('input-textarea-container', disabled && 'opacity-50', wrapperClasses)} {...(onFileDrop ? dropZoneProps : undefined)}>
        {showLineNumbers && <LineNumberGutter value={value} textarea={textareaEl} />}
        <textarea
          ref={setTextareaRef}
          id={id}
          value={value}
          className="input-textarea-element"
          disabled={disabled}
          placeholder={placeholder}
          readOnly={readOnly}
          rows={rows}
          onChange={handleChange}
        />
        {isDragOver && onFileDrop && <DropZoneLayout mode="overlay" text="Drop file" variant="add" />}
      </div>
    );
  },
);
