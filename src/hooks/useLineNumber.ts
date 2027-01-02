import { useLayoutEffect, useMemo, useState } from 'react';

interface LineNumberProps {
  readonly value: string;
  readonly scrollTop: number;
  readonly textarea: HTMLTextAreaElement | null;
}

interface VirtualItem {
  readonly key: number;
  readonly number: number | null;
}

interface VirtualResult {
  readonly lineHeight: number;
  readonly paddingTop: number;
  readonly paddingBottom: number;
  readonly visibleItems: ReadonlyArray<VirtualItem>;
}

interface TextareaMetrics {
  readonly lineHeight: number;
  readonly charWidth: number;
  readonly contentWidth: number;
  readonly clientHeight: number;
}

export const OVERSCAN_LINES = 10;

const EMPTY_RESULT: VirtualResult = {
  lineHeight: 0,
  paddingTop: 0,
  paddingBottom: 0,
  visibleItems: [],
};

let sharedCanvasContext: CanvasRenderingContext2D | null | undefined;

const getSharedCanvasContext = (): CanvasRenderingContext2D | null => {
  if (sharedCanvasContext === undefined) {
    sharedCanvasContext = document.createElement('canvas').getContext('2d');
  }
  return sharedCanvasContext;
};

const findStartLogicalLineIndex = (prefixSum: ReadonlyArray<number>, targetVisualLine: number): number => {
  let low = 0;
  let high = prefixSum.length - 1;
  let resultIndex = prefixSum.length;

  while (low <= high) {
    const mid = low + Math.floor((high - low) / 2);
    if (prefixSum[mid] >= targetVisualLine) {
      resultIndex = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  return resultIndex;
};

export const selectVisibleLineItems = (prefixSum: ReadonlyArray<number>, startIndex: number, endIndex: number): Array<VirtualItem> => {
  if (startIndex >= endIndex || prefixSum.length === 0) {
    return [];
  }

  const visibleItems: Array<VirtualItem> = [];
  const startLogicalIndex = findStartLogicalLineIndex(prefixSum, startIndex + 1);
  let currentVisualLine = startLogicalIndex > 0 ? prefixSum[startLogicalIndex - 1] : 0;

  for (let logicalIndex = startLogicalIndex; logicalIndex < prefixSum.length; logicalIndex++) {
    const lineEnd = prefixSum[logicalIndex];
    const visibleStart = Math.max(currentVisualLine, startIndex);
    const visibleEnd = Math.min(lineEnd, endIndex);

    for (let visualIndex = visibleStart; visualIndex < visibleEnd; visualIndex++) {
      visibleItems.push({
        key: visualIndex,
        number: visualIndex === currentVisualLine ? logicalIndex + 1 : null,
      });
    }

    if (lineEnd >= endIndex) {
      break;
    }

    currentVisualLine = lineEnd;
  }

  return visibleItems;
};

const computeVisualLinePrefixSum = (value: string, maxLineChars: number): Array<number> => {
  const prefixSum: Array<number> = [];
  let visualLineCount = 0;
  let lineStart = 0;
  const len = value.length;

  while (true) {
    const newlineIndex = value.indexOf('\n', lineStart);
    const lineEnd = newlineIndex === -1 ? len : newlineIndex;
    const lineLength = lineEnd - lineStart;

    visualLineCount += maxLineChars > 0 ? Math.max(1, Math.ceil(lineLength / maxLineChars)) : 1;
    prefixSum.push(visualLineCount);

    if (newlineIndex === -1) {
      break;
    }
    lineStart = newlineIndex + 1;
  }

  return prefixSum;
};

export const useLineNumber = ({ textarea, value, scrollTop }: LineNumberProps): VirtualResult => {
  const [metrics, setMetrics] = useState<TextareaMetrics | null>(null);

  useLayoutEffect(() => {
    if (!textarea) {
      return;
    }

    let cancelled = false;

    const measure = (): void => {
      if (cancelled) {
        return;
      }

      const styles = window.getComputedStyle(textarea);
      const context = getSharedCanvasContext();
      let charWidth = 8;
      if (context) {
        context.font = styles.font;
        charWidth = context.measureText('M').width;
      }

      const xPadding = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
      const contentWidth = textarea.clientWidth - xPadding;
      const parsedLineHeight = parseFloat(styles.lineHeight);
      const lineHeight = Number.isFinite(parsedLineHeight) && parsedLineHeight > 0 ? parsedLineHeight : 24;
      const clientHeight = textarea.clientHeight;

      setMetrics((prev) => {
        if (
          prev &&
          prev.lineHeight === lineHeight &&
          prev.charWidth === charWidth &&
          prev.contentWidth === contentWidth &&
          prev.clientHeight === clientHeight
        ) {
          return prev;
        }
        return { lineHeight, charWidth, contentWidth, clientHeight };
      });
    };

    measure();
    document.fonts.ready.then(measure).catch(measure);
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(textarea);

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
    };
  }, [textarea]);

  const hasMetrics = metrics !== null;
  const maxLineChars = metrics && metrics.charWidth > 0 ? Math.floor(metrics.contentWidth / metrics.charWidth) : 0;

  const visualLinePrefixSum = useMemo((): ReadonlyArray<number> => {
    if (!hasMetrics) {
      return [];
    }

    return computeVisualLinePrefixSum(value, maxLineChars);
  }, [hasMetrics, maxLineChars, value]);

  return useMemo((): VirtualResult => {
    if (!metrics || metrics.lineHeight === 0) {
      return EMPTY_RESULT;
    }

    const { lineHeight, clientHeight } = metrics;
    const totalVisualLines = visualLinePrefixSum[visualLinePrefixSum.length - 1];
    const startIndex = Math.max(0, Math.floor(scrollTop / lineHeight) - OVERSCAN_LINES);
    const endIndex = Math.min(totalVisualLines, Math.ceil((scrollTop + clientHeight) / lineHeight) + OVERSCAN_LINES);

    return {
      lineHeight,
      paddingTop: startIndex * lineHeight,
      paddingBottom: Math.max(0, (totalVisualLines - endIndex) * lineHeight),
      visibleItems: startIndex < endIndex ? selectVisibleLineItems(visualLinePrefixSum, startIndex, endIndex) : [],
    };
  }, [metrics, scrollTop, visualLinePrefixSum]);
};
