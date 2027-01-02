import { cn } from 'cn';
import { ChevronDown } from 'lucide-react';
import { memo, useCallback } from 'react';

import { ICON_SIZES } from '../../../app/constants';

import type { ChangeEventHandler, JSX } from 'react';
import type { SpiceValue } from '../../../core/IngredientRegistry';

interface SelectInputProps<T extends SpiceValue> {
  readonly id: string;
  readonly options: ReadonlyArray<{
    readonly label: string;
    readonly value: T;
  }>;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}

export const SelectInput = memo(
  <T extends SpiceValue>({ id, value, onChange, options, disabled = false, className }: SelectInputProps<T>): JSX.Element => {
    const handleChange = useCallback<ChangeEventHandler<HTMLSelectElement>>(
      (event) => {
        const stringValue = event.target.value;
        const selectedValue = options.find((opt) => String(opt.value) === stringValue)?.value;
        if (selectedValue !== undefined) {
          onChange(selectedValue);
        }
      },
      [options, onChange],
    );

    const finalWrapperClass = cn('relative', className);

    return (
      <div className={finalWrapperClass}>
        <select
          id={id}
          value={String(value)}
          className="input-base input-base-padding appearance-none pr-8 cursor-pointer"
          disabled={disabled}
          onChange={handleChange}
        >
          {options.map((option) => (
            <option key={String(option.value)} value={String(option.value)} className="input-select-option">
              {option.label}
            </option>
          ))}
        </select>
        <div className="flex-y-center pointer-events-none absolute inset-y-0 right-0 px-2 text-content-tertiary">
          <ChevronDown size={ICON_SIZES.SM} />
        </div>
      </div>
    );
  },
);
