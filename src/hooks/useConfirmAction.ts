import { useCallback, useEffect, useRef, useState } from 'react';

import { useControlTimer } from './useControlTimer';

interface ConfirmActionReturn {
  readonly isConfirm: boolean;
  readonly trigger: () => void;
}

export const useConfirmAction = (callback: () => void, timeout: number): ConfirmActionReturn => {
  const [isConfirm, setIsConfirm] = useState(false);

  const isConfirmRef = useRef(false);
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const resetConfirm = useCallback(() => {
    isConfirmRef.current = false;
    setIsConfirm(false);
  }, []);

  const trigger = useCallback(() => {
    if (isConfirmRef.current) {
      isConfirmRef.current = false;
      setIsConfirm(false);
      callbackRef.current();
      return;
    }

    isConfirmRef.current = true;
    setIsConfirm(true);
  }, []);

  useControlTimer({ active: isConfirm, callback: resetConfirm, duration: timeout });

  return {
    isConfirm,
    trigger,
  };
};
