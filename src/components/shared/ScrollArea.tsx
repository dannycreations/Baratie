import { cn } from 'cn';
import { useLayoutEffect, useRef, useState } from 'react';

import type { JSX, ReactNode } from 'react';

interface OverflowStatus {
  readonly hasOverflowX: boolean;
  readonly hasOverflowY: boolean;
}

const IS_TOUCH_DEVICE = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

const INITIAL_STATUS: OverflowStatus = {
  hasOverflowX: false,
  hasOverflowY: false,
};

interface ScrollAreaProps {
  readonly children?: ReactNode;
  readonly className?: string;
}

export const ScrollArea = ({ children, className }: ScrollAreaProps): JSX.Element => {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<OverflowStatus>(INITIAL_STATUS);

  useLayoutEffect(() => {
    const element = ref.current;
    if (IS_TOUCH_DEVICE || !element) {
      return;
    }

    let rafId: number | null = null;

    const checkOverflow = (): void => {
      if (rafId !== null) {
        return;
      }

      rafId = requestAnimationFrame(() => {
        rafId = null;
        const hasOverflowX = element.scrollWidth > element.clientWidth;
        const hasOverflowY = element.scrollHeight > element.clientHeight;

        setStatus((currentStatus) => {
          if (currentStatus.hasOverflowX === hasOverflowX && currentStatus.hasOverflowY === hasOverflowY) {
            return currentStatus;
          }
          return { hasOverflowX, hasOverflowY };
        });
      });
    };

    checkOverflow();

    const resizeObserver = new ResizeObserver(checkOverflow);
    resizeObserver.observe(element);

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      resizeObserver.disconnect();
    };
  }, []);

  let overflowClasses = '';
  if (IS_TOUCH_DEVICE) {
    overflowClasses = 'scrollbar-hidden';
  } else if (status.hasOverflowY && !status.hasOverflowX) {
    overflowClasses = 'overflow-x-hidden pr-1';
  } else if (status.hasOverflowX && !status.hasOverflowY) {
    overflowClasses = 'overflow-y-hidden';
  } else if (status.hasOverflowY) {
    overflowClasses = 'pr-1';
  }

  return (
    <div ref={ref} className={cn(className, overflowClasses)}>
      {children}
    </div>
  );
};
