import { memo, useMemo } from 'react';

import type { JSX, ReactNode } from 'react';

interface HighlightTextProps {
  readonly text: string;
  readonly highlight: string;
}

export const HighlightText = memo<HighlightTextProps>(({ text, highlight }): JSX.Element => {
  const content = useMemo((): ReactNode => {
    const trimmed = highlight.trim();
    if (!trimmed || !text) {
      return text;
    }

    const lowerText = text.toLowerCase();
    const lowerHighlight = trimmed.toLowerCase();

    if (lowerText.length !== text.length || lowerHighlight.length !== trimmed.length) {
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
      return parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="highlight-mark">
            {part}
          </mark>
        ) : (
          part
        ),
      );
    }

    const matchLen = lowerHighlight.length;
    let index = lowerText.indexOf(lowerHighlight);
    if (index === -1) {
      return text;
    }

    const nodes: Array<ReactNode> = [];
    let cursor = 0;

    while (index !== -1) {
      if (index > cursor) {
        nodes.push(text.slice(cursor, index));
      }
      nodes.push(
        <mark key={index} className="highlight-mark">
          {text.slice(index, index + matchLen)}
        </mark>,
      );
      cursor = index + matchLen;
      index = lowerText.indexOf(lowerHighlight, cursor);
    }

    if (cursor < text.length) {
      nodes.push(text.slice(cursor));
    }

    return nodes;
  }, [text, highlight]);

  return <>{content}</>;
});
