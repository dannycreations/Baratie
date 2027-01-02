const canonicalStringifyFn = (obj: unknown, seen: Set<unknown>): string => {
  if (obj === null || typeof obj !== 'object') {
    return typeof obj === 'function' ? '' : JSON.stringify(obj);
  }

  if (seen.has(obj)) return '[Circular]';
  seen.add(obj);

  try {
    if (Array.isArray(obj)) {
      const len = obj.length;
      if (len === 0) return '[]';
      let res = '[' + canonicalStringifyFn(obj[0], seen);
      for (let i = 1; i < len; i++) {
        res += ',' + canonicalStringifyFn(obj[i], seen);
      }
      return res + ']';
    }

    const keys = Object.keys(obj).sort();
    const len = keys.length;
    let res = '{';
    let first = true;
    for (let i = 0; i < len; i++) {
      const key = keys[i];
      const value = (obj as Record<string, unknown>)[key];
      if (typeof value === 'function' || value === undefined) continue;

      if (!first) res += ',';
      res += JSON.stringify(key) + ':' + canonicalStringifyFn(value, seen);
      first = false;
    }
    return res + '}';
  } finally {
    seen.delete(obj);
  }
};

export const getObjectHash = (obj: object, namespace?: string): string => {
  const stringToHash = (namespace || '') + canonicalStringifyFn(obj, new Set());
  let hash = 2166136261 >>> 0;

  for (let i = 0, len = stringToHash.length; i < len; i++) {
    hash ^= stringToHash.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
};

export const isObjectLike = (value?: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

export const isString = (value: unknown): value is string => typeof value === 'string';

export const hasOwnKeys = (value: object): boolean => {
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      return true;
    }
  }
  return false;
};

export const clamp = (value: number, min?: number, max?: number): number => {
  let result = value;
  if (min !== undefined) result = Math.max(min, result);
  if (max !== undefined) result = Math.min(max, result);
  return result;
};

export const shallowEqual = <T>(a: T, b: T): boolean => {
  if (a === b) return true;
  if (!isObjectLike(a) || !isObjectLike(b)) return false;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  const len = keysA.length;
  if (len !== keysB.length) return false;

  for (let i = 0; i < len; i++) {
    const key = keysA[i];
    if ((a as Record<string, unknown>)[key] !== (b as Record<string, unknown>)[key]) {
      return false;
    }
  }
  return true;
};

export const isArrayEqual = <T>(
  a: ReadonlyArray<T> | undefined,
  b: ReadonlyArray<T> | undefined,
  itemEqual: (i1: T, i2: T) => boolean = Object.is,
): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!itemEqual(a[i], b[i])) {
      return false;
    }
  }
  return true;
};

export const areSetsEqual = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean => {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) {
      return false;
    }
  }
  return true;
};

export const toggleSetItem = <T>(set: ReadonlySet<T>, item: T): Set<T> => {
  const nextSet = new Set(set);
  if (nextSet.has(item)) {
    nextSet.delete(item);
  } else {
    nextSet.add(item);
  }
  return nextSet;
};
