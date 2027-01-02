import { useCallback, useEffect, useRef } from 'react';

interface LongPressOptions {
  readonly delay?: number;
  readonly onStart?: () => void;
  readonly onEnd?: () => void;
}

interface LongPressHandlers {
  readonly onMouseDown: () => void;
  readonly onMouseUp: () => void;
  readonly onMouseLeave: () => void;
  readonly onTouchStart: () => void;
  readonly onTouchEnd: () => void;
  readonly onTouchCancel: () => void;
}

export const useLongPress = (callback: () => void, { delay = 300, onStart, onEnd }: LongPressOptions = {}): LongPressHandlers => {
  const timeoutRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);
  const isPressingRef = useRef(false);
  const callbackRef = useRef(callback);
  const onStartRef = useRef(onStart);
  const onEndRef = useRef(onEnd);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    onStartRef.current = onStart;
    onEndRef.current = onEnd;
  }, [onStart, onEnd]);

  const stop = useCallback((shouldCallOnEnd = true) => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (intervalRef.current !== null) {
      clearTimeout(intervalRef.current);
      intervalRef.current = null;
    }
    if (shouldCallOnEnd && isPressingRef.current) {
      isPressingRef.current = false;
      onEndRef.current?.();
    }
  }, []);

  const start = useCallback(() => {
    stop(false);
    isPressingRef.current = true;
    onStartRef.current?.();
    callbackRef.current();

    const initialInterval = 120;
    const minInterval = 30;
    const acceleration = 1.1;

    let currentInterval = initialInterval;

    const repeater = (): void => {
      callbackRef.current();
      currentInterval = Math.max(minInterval, currentInterval / acceleration);
      intervalRef.current = window.setTimeout(repeater, currentInterval);
    };

    timeoutRef.current = window.setTimeout(repeater, delay);
  }, [delay, stop]);

  useEffect(() => {
    return () => stop(true);
  }, [stop]);

  const endPress = useCallback((): void => stop(true), [stop]);

  return {
    onMouseDown: start,
    onMouseUp: endPress,
    onMouseLeave: endPress,
    onTouchStart: start,
    onTouchEnd: endPress,
    onTouchCancel: endPress,
  };
};
