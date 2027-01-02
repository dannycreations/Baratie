import { stringToUint8Array, uint8ArrayToBase64, uint8ArrayToHex } from '../utilities/cryptoUtil';
import { clamp, isObjectLike } from '../utilities/objectUtil';

import type { PanelControlConfig, PanelCustomConfig } from './IngredientRegistry';

type InputDataType = 'array' | 'arraybuffer' | 'base64' | 'boolean' | 'bytearray' | 'hex' | 'number' | 'object' | 'string';

type InputRenderProps = Omit<PanelControlConfig, 'config'> & Omit<PanelCustomConfig, 'mode'>;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const toUtf8OrHex = (data: Uint8Array): string => {
  try {
    return textDecoder.decode(data);
  } catch {
    return uint8ArrayToHex(data);
  }
};

const castFail = <U>(val: unknown, target: string, options?: Readonly<{ value?: unknown }>): U => {
  if (typeof options?.value !== 'undefined') {
    return options.value as U;
  }
  throw new Error(`Cannot cast to ${target}: Invalid type (${typeof val})`);
};

export class InputType<T = unknown> {
  public readonly value: T;
  public readonly panelControl?: PanelControlConfig;
  public readonly warningMessage?: string | null;

  public constructor(value: T, panelControl?: PanelControlConfig, warning?: string | null) {
    this.value = value;
    this.panelControl = panelControl;
    this.warningMessage = warning;
  }

  public cast<T = unknown>(type: 'array', options?: Readonly<{ value?: ReadonlyArray<T> }>): InputType<ReadonlyArray<T>>;
  public cast(type: 'arraybuffer', options?: Readonly<{ value?: ArrayBuffer }>): InputType<ArrayBuffer>;
  public cast(type: 'base64', options?: Readonly<{ value?: string }>): InputType<string>;
  public cast(type: 'boolean', options?: Readonly<{ value?: boolean }>): InputType<boolean>;
  public cast(type: 'bytearray', options?: Readonly<{ value?: Uint8Array }>): InputType<Uint8Array>;
  public cast(type: 'hex', options?: Readonly<{ value?: string }>): InputType<string>;
  public cast(type: 'number', options?: Readonly<{ max?: number; min?: number; value?: number }>): InputType<number>;
  public cast(type: 'object', options?: Readonly<{ value?: object }>): InputType<object>;
  public cast(type: 'string', options?: Readonly<{ value?: string }>): InputType<string>;
  public cast(
    type: InputDataType,
    options?: Readonly<{
      max?: number;
      min?: number;
      value?: unknown;
    }>,
  ): InputType<unknown> {
    switch (type) {
      case 'array':
        return this.castToArray(options);
      case 'arraybuffer':
        return this.castToArrayBuffer(options);
      case 'base64':
        return this.castToBase64(options);
      case 'boolean':
        return this.castToBoolean(options);
      case 'bytearray':
        return this.castToByteArray(options);
      case 'hex':
        return this.castToHex(options);
      case 'number':
        return this.castToNumber(options);
      case 'object':
        return this.castToObject(options);
      case 'string':
        return this.castToString();
      default: {
        const unhandled = String(type);
        return this.cloneValue(castFail<unknown>(this.value, unhandled, options));
      }
    }
  }

  public get type(): InputDataType {
    const value = this.value;
    const type = typeof value;
    if (type === 'string') return 'string';
    if (type === 'number') return 'number';
    if (type === 'boolean') return 'boolean';
    if (value instanceof Uint8Array) return 'bytearray';
    if (value instanceof ArrayBuffer) return 'arraybuffer';
    if (Array.isArray(value)) return 'array';
    if (isObjectLike(value)) return 'object';
    throw new Error(`Cannot determine InputDataType: Unknown value type (${type})`);
  }

  public update<U>(newValue: U): InputType<U> {
    return new InputType(newValue, this.panelControl, this.warningMessage);
  }

  /**
   * Attaches a custom rendering instruction for the Input or Output panel
   * without changing the underlying value.
   *
   * Intended for extensions: call this from an ingredient's `run()` handler
   * to replace the default panel content with your own title, actions, and
   * content renderers.
   *
   * @param panelControl - Which panel to target (`panelType` and `providerId`)
   * and what to render in it (`title`, `actions`, `content`).
   * @returns A new instance holding the same value and warning message, with
   * the panel instruction attached.
   */
  public render(panelControl: InputRenderProps): InputType<T> {
    const panelInstruction: PanelControlConfig = {
      panelType: panelControl.panelType,
      providerId: panelControl.providerId,
      config: {
        mode: 'custom',
        title: panelControl.title,
        actions: panelControl.actions,
        content: panelControl.content,
      },
    };

    return new InputType(this.value, panelInstruction, this.warningMessage);
  }

  public warning(message?: string): InputType<T> {
    return new InputType(this.value, this.panelControl, message || null);
  }

  private castToArray(options?: Readonly<{ value?: unknown }>): InputType<ReadonlyArray<unknown>> {
    const val = this.value;
    if (Array.isArray(val)) return this as unknown as InputType<ReadonlyArray<unknown>>;
    const parsed = this.tryParseJson();
    if (Array.isArray(parsed)) return this.cloneValue(parsed);
    return this.cloneValue(castFail<ReadonlyArray<unknown>>(val, 'array', options));
  }

  private castToArrayBuffer(options?: Readonly<{ value?: unknown }>): InputType<ArrayBuffer> {
    if (this.value instanceof ArrayBuffer) {
      return this as unknown as InputType<ArrayBuffer>;
    }
    try {
      const bytes = this.asUint8Array();
      const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? (bytes.buffer as ArrayBuffer) : bytes.slice().buffer;
      return this.cloneValue(buffer);
    } catch {
      return this.cloneValue(castFail<ArrayBuffer>(this.value, 'ArrayBuffer', options));
    }
  }

  private castToBase64(options?: Readonly<{ value?: unknown }>): InputType<string> {
    const val = this.value;
    try {
      const bytes = typeof val === 'string' ? textEncoder.encode(val) : this.asUint8Array();
      return this.cloneValue(uint8ArrayToBase64(bytes));
    } catch {
      return this.cloneValue(castFail<string>(val, 'Base64', options));
    }
  }

  private castToBoolean(options?: Readonly<{ value?: unknown }>): InputType<boolean> {
    const val = this.value;
    if (typeof val === 'boolean') return this as unknown as InputType<boolean>;
    if (!val) return this.cloneValue(false);

    const str = String(val).trim().toLowerCase();
    const isTrue = str === 'true' || str === '1';
    if (isTrue || str === 'false' || str === '0') return this.cloneValue(isTrue);

    return this.cloneValue(castFail<boolean>(val, 'boolean', options));
  }

  private castToByteArray(options?: Readonly<{ value?: unknown }>): InputType<Uint8Array> {
    if (this.value instanceof Uint8Array) {
      return this as unknown as InputType<Uint8Array>;
    }
    try {
      return this.cloneValue(this.asUint8Array());
    } catch {
      return this.cloneValue(castFail<Uint8Array>(this.value, 'Uint8Array', options));
    }
  }

  private castToHex(options?: Readonly<{ value?: unknown }>): InputType<string> {
    const val = this.value;
    try {
      const bytes = typeof val === 'string' ? textEncoder.encode(val) : this.asUint8Array();
      return this.cloneValue(uint8ArrayToHex(bytes));
    } catch {
      return this.cloneValue(castFail<string>(val, 'Hex', options));
    }
  }

  private castToNumber(
    options?: Readonly<{
      max?: number;
      min?: number;
      value?: unknown;
    }>,
  ): InputType<number> {
    const val = this.value;
    const { min, max } = options || {};
    let num: number;

    if (typeof val === 'number') {
      if (Number.isFinite(val) && min === undefined && max === undefined) {
        return this as unknown as InputType<number>;
      }
      num = val;
    } else if (typeof val === 'boolean') {
      num = val ? 1 : 0;
    } else {
      num = Number(val);
    }

    if (!Number.isFinite(num)) {
      return this.cloneValue(castFail<number>(val, 'number', options));
    }

    return this.cloneValue(clamp(num, min, max));
  }

  private castToObject(options?: Readonly<{ value?: unknown }>): InputType<object> {
    if (isObjectLike(this.value) && !Array.isArray(this.value)) {
      return this as unknown as InputType<object>;
    }
    const parsed = this.tryParseJson();
    if (isObjectLike(parsed) && !Array.isArray(parsed)) {
      return this.cloneValue(parsed);
    }
    return this.cloneValue(castFail<object>(this.value, 'object', options));
  }

  private castToString(): InputType<string> {
    const val = this.value;
    if (typeof val === 'string') return this as unknown as InputType<string>;
    if (val instanceof Uint8Array) return this.cloneValue(toUtf8OrHex(val));
    if (val instanceof ArrayBuffer) return this.cloneValue(toUtf8OrHex(new Uint8Array(val)));
    if (isObjectLike(val)) {
      try {
        const str = JSON.stringify(val);
        return this.cloneValue(str);
      } catch {}
    }
    return this.cloneValue(val === null || val === undefined ? '' : String(val));
  }

  private tryParseJson(): unknown {
    if (typeof this.value === 'string') {
      try {
        return JSON.parse(this.value);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  private asUint8Array(): Uint8Array {
    if (this.value instanceof Uint8Array) {
      return this.value;
    }
    if (this.value instanceof ArrayBuffer) {
      return new Uint8Array(this.value);
    }
    if (typeof this.value === 'string') {
      return stringToUint8Array(this.value);
    }
    throw new Error('Not binary data');
  }

  private cloneValue<U>(newValue: U): InputType<U> {
    return new InputType(newValue, this.panelControl, this.warningMessage);
  }
}
