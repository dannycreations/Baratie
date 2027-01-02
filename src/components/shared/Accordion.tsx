import { cn } from 'cn';
import { useEffect, useState } from 'react';

import type { JSX, ReactNode } from 'react';

// Matches the 300ms grid-template-rows transition on .accordion-grid in styles.css.
const ACCORDION_EXIT_MS = 300;

interface AccordionProps {
  readonly isExpanded: boolean;
  readonly children: () => ReactNode;
}

export const Accordion = ({ isExpanded, children }: AccordionProps): JSX.Element => {
  const [isMounted, setIsMounted] = useState(isExpanded);
  const [isOpen, setIsOpen] = useState(isExpanded);

  if (isExpanded && !isMounted) {
    setIsMounted(true);
  }

  useEffect(() => {
    if (isExpanded) {
      const rafId = requestAnimationFrame(() => {
        setIsOpen(true);
      });
      return () => cancelAnimationFrame(rafId);
    }

    setIsOpen(false);
    if (!isMounted) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setIsMounted(false);
    }, ACCORDION_EXIT_MS);
    return () => clearTimeout(timerId);
  }, [isExpanded, isMounted]);

  return (
    <div className={cn('accordion-grid', isExpanded && isOpen && 'expanded')}>
      <div className="accordion-content">{isMounted ? children() : null}</div>
    </div>
  );
};
