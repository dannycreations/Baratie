import { AppError } from '../core/ErrorHandler';
import { isObjectLike } from './objectUtil';

const REDACTION_PATTERN = /[a-zA-Z0-9+/=]{30,}/g;

export const createErrorObject = (error: Error, seen: Set<Error> = new Set()): Record<string, unknown> => {
  if (seen.has(error)) {
    return {
      message: '[Circular]',
      name: error.name,
    };
  }

  seen.add(error);
  try {
    const errorObject: Record<string, unknown> = {
      message: error.message,
      name: error.name,
    };

    if (error instanceof AppError) {
      if (error.context) {
        errorObject.context = error.context;
      }
      if (error.userMessage) {
        errorObject.userMessage = error.userMessage;
      }
    }

    if ('cause' in error && error.cause) {
      const cause = error.cause;
      errorObject.cause = cause instanceof Error ? createErrorObject(cause, seen) : String(cause);
    }

    if (error.stack) {
      errorObject.stack = splitLines(error.stack);
    }

    return errorObject;
  } finally {
    seen.delete(error);
  }
};

export const splitLines = (text: string): string[] => {
  if (!text) return [];
  return text.split('\n').map((l) => l.trim());
};

export const objectStringify = (data: unknown, space?: string | number): string => {
  if (data === null || data === undefined) return String(data);
  if (typeof data !== 'object') return String(data);

  const ancestors: Array<object> = [];
  const replacer = function (this: unknown, _key: string, value: unknown): unknown {
    const normalized = value instanceof Error ? createErrorObject(value) : value;
    if (!isObjectLike(normalized)) {
      return normalized;
    }

    if (ancestors.length > 0) {
      const parentIndex = ancestors.indexOf(this as object);
      if (parentIndex !== -1) {
        ancestors.length = parentIndex + 1;
      }
    }

    if (ancestors.includes(normalized)) {
      return '[Circular]';
    }

    ancestors.push(normalized);
    return normalized;
  };

  try {
    const jsonString = JSON.stringify(data, replacer, space);
    return jsonString !== undefined ? jsonString.replace(REDACTION_PATTERN, '[REDACTED]') : 'undefined';
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e));
    const fallback: Record<string, unknown> = {
      note: 'Could not stringify the object, possibly due to circular references.',
      stringifyError: error.message,
    };
    if (data instanceof Error) {
      fallback.name = data.name;
      fallback.message = data.message;
    }
    return JSON.stringify(fallback, null, space);
  }
};
