import { cn } from 'cn';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useDragMoveStore } from '../../stores/useDragMoveStore';

import type { JSX, ReactNode, RefObject } from 'react';

type TooltipPosition = 'top' | 'bottom' | 'left' | 'right';
type TooltipContent = ReactNode | (() => ReactNode);

export interface TooltipProps {
  readonly children?: ReactNode;
  readonly content: TooltipContent;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly position?: TooltipPosition;
  readonly tooltipClasses?: string;
}

interface TooltipPositionStyle {
  readonly left: number;
  readonly top: number;
  readonly arrowLeft?: number;
  readonly arrowTop?: number;
  readonly isPositioned: boolean;
}

interface TooltipPortalProps {
  readonly content: TooltipContent;
  readonly position: TooltipPosition;
  readonly tooltipClasses: string;
  readonly triggerRef: RefObject<HTMLDivElement | null>;
}

const ARROW_SIZE_PX = 5;
const TOOLTIP_GAP_PX = 8;
const TOOLTIP_SHOW_DELAY_MS = 200;
const INITIAL_TOOLTIP_STYLE: TooltipPositionStyle = {
  top: -9999,
  left: -9999,
  isPositioned: false,
};

const TOOLTIP_ARROW_STYLES: Readonly<Record<TooltipPosition, string>> = {
  top: 'absolute top-full h-0 w-0 border-x-transparent border-b-transparent border-t-backdrop',
  bottom: 'absolute bottom-full h-0 w-0 border-x-transparent border-t-transparent border-b-backdrop',
  left: 'absolute left-full h-0 w-0 border-y-transparent border-r-transparent border-l-backdrop',
  right: 'absolute right-full h-0 w-0 border-y-transparent border-l-transparent border-r-backdrop',
};

const TooltipPortal = memo<TooltipPortalProps>(({ content, position, tooltipClasses, triggerRef }): JSX.Element | null => {
  const [style, setStyle] = useState<TooltipPositionStyle>(INITIAL_TOOLTIP_STYLE);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  const resolvedContent = useMemo(() => (typeof content === 'function' ? content() : content), [content]);

  useLayoutEffect(() => {
    if (!resolvedContent) {
      return;
    }

    const calculatePosition = (): void => {
      if (!triggerRef.current || !tooltipRef.current) {
        return;
      }

      const triggerElement = triggerRef.current.firstElementChild || triggerRef.current;
      const triggerRect = triggerElement.getBoundingClientRect();
      const tooltipRect = tooltipRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      let newTop = 0;
      let newLeft = 0;
      let newArrowLeft: number | undefined;
      let newArrowTop: number | undefined;
      const triggerCenterX = triggerRect.left + triggerRect.width / 2;
      const triggerCenterY = triggerRect.top + triggerRect.height / 2;

      switch (position) {
        case 'top':
          newTop = triggerRect.top - tooltipRect.height - TOOLTIP_GAP_PX;
          newLeft = triggerCenterX - tooltipRect.width / 2;
          newArrowLeft = triggerCenterX - ARROW_SIZE_PX;
          break;
        case 'bottom':
          newTop = triggerRect.bottom + TOOLTIP_GAP_PX;
          newLeft = triggerCenterX - tooltipRect.width / 2;
          newArrowLeft = triggerCenterX - ARROW_SIZE_PX;
          break;
        case 'left':
          newTop = triggerCenterY - tooltipRect.height / 2;
          newLeft = triggerRect.left - tooltipRect.width - TOOLTIP_GAP_PX;
          newArrowTop = triggerCenterY - ARROW_SIZE_PX;
          break;
        case 'right':
          newTop = triggerCenterY - tooltipRect.height / 2;
          newLeft = triggerRect.right + TOOLTIP_GAP_PX;
          newArrowTop = triggerCenterY - ARROW_SIZE_PX;
          break;
      }

      newLeft = Math.max(TOOLTIP_GAP_PX, Math.min(newLeft, viewportWidth - tooltipRect.width - TOOLTIP_GAP_PX));
      newTop = Math.max(TOOLTIP_GAP_PX, Math.min(newTop, viewportHeight - tooltipRect.height - TOOLTIP_GAP_PX));
      const finalLeft = Math.round(newLeft);
      const finalTop = Math.round(newTop);

      // The arrow tracks the trigger centre, re-clamped now that the tooltip
      // itself may have been pushed back inside the viewport.
      if (newArrowLeft !== undefined) {
        newArrowLeft = Math.round(Math.max(ARROW_SIZE_PX, Math.min(newArrowLeft - finalLeft, tooltipRect.width - ARROW_SIZE_PX * 3)));
      }
      if (newArrowTop !== undefined) {
        newArrowTop = Math.round(Math.max(ARROW_SIZE_PX, Math.min(newArrowTop - finalTop, tooltipRect.height - ARROW_SIZE_PX * 3)));
      }

      setStyle((prev) => {
        if (
          prev.isPositioned &&
          prev.top === finalTop &&
          prev.left === finalLeft &&
          prev.arrowLeft === newArrowLeft &&
          prev.arrowTop === newArrowTop
        ) {
          return prev;
        }
        return {
          top: finalTop,
          left: finalLeft,
          arrowLeft: newArrowLeft,
          arrowTop: newArrowTop,
          isPositioned: true,
        };
      });
    };

    const onLayoutChange = (): void => {
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = requestAnimationFrame(() => {
        calculatePosition();
        rafRef.current = null;
      });
    };

    calculatePosition();
    window.addEventListener('resize', onLayoutChange);
    window.addEventListener('scroll', onLayoutChange, true);
    return () => {
      window.removeEventListener('resize', onLayoutChange);
      window.removeEventListener('scroll', onLayoutChange, true);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [position, resolvedContent, triggerRef]);

  if (!resolvedContent) {
    return null;
  }

  const arrowClass = TOOLTIP_ARROW_STYLES[position];
  const visibilityClass = style.isPositioned ? 'opacity-100' : 'pointer-events-none opacity-0';

  return createPortal(
    <div
      ref={tooltipRef}
      className={cn('tooltip-base', visibilityClass, tooltipClasses)}
      style={{ position: 'fixed', top: `${style.top}px`, left: `${style.left}px` }}
    >
      {resolvedContent}
      <div
        className={arrowClass}
        style={{
          borderWidth: `${ARROW_SIZE_PX}px`,
          top: style.arrowTop !== undefined ? `${style.arrowTop}px` : undefined,
          left: style.arrowLeft !== undefined ? `${style.arrowLeft}px` : undefined,
        }}
      />
    </div>,
    document.body,
  );
});

export const Tooltip = memo(
  ({ content, children, position = 'top', className = '', tooltipClasses = '', disabled = false }: TooltipProps): JSX.Element => {
    const [isVisible, setIsVisible] = useState(false);

    const timeoutRef = useRef<number | null>(null);
    const triggerRef = useRef<HTMLDivElement>(null);

    const clearTimer = (): void => {
      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    const handleMouseEnter = (): void => {
      if (disabled || !content || useDragMoveStore.getState().draggedItemId) {
        return;
      }
      clearTimer();
      timeoutRef.current = window.setTimeout(() => {
        setIsVisible(true);
      }, TOOLTIP_SHOW_DELAY_MS);
    };

    const handleMouseLeave = (): void => {
      clearTimer();
      setIsVisible(false);
    };

    useEffect(() => {
      return clearTimer;
    }, []);

    return (
      <>
        <div
          ref={triggerRef}
          className={cn('relative inline-flex', className)}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onDragStart={handleMouseLeave}
        >
          {children}
        </div>
        {isVisible && !disabled && !!content && (
          <TooltipPortal content={content} position={position} tooltipClasses={tooltipClasses} triggerRef={triggerRef} />
        )}
      </>
    );
  },
);
