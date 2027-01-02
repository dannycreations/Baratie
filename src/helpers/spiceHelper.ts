import { errorHandler } from '../app/container';
import { InputType } from '../core/InputType';
import { clamp } from '../utilities/objectUtil';

import type { IngredientDefinition, SpiceDefinition, SpiceValue } from '../core/IngredientRegistry';

const spiceMapCache = new WeakMap<Readonly<IngredientDefinition>, ReadonlyMap<string, Readonly<SpiceDefinition>>>();

const getSpiceMap = (definition: Readonly<IngredientDefinition>): ReadonlyMap<string, Readonly<SpiceDefinition>> => {
  const cached = spiceMapCache.get(definition);
  if (cached) {
    return cached;
  }

  const result = definition.spices ? new Map(definition.spices.map((s) => [s.id, s])) : new Map<string, Readonly<SpiceDefinition>>();
  spiceMapCache.set(definition, result);
  return result;
};

const findMatchingSelectOption = (
  options: ReadonlyArray<{ readonly label: string; readonly value: SpiceValue }>,
  rawValue: unknown,
): SpiceValue | undefined => {
  for (let i = 0; i < options.length; i++) {
    if (options[i].value === rawValue) {
      return options[i].value;
    }
  }

  const stringValue = String(rawValue);
  for (let i = 0; i < options.length; i++) {
    if (String(options[i].value) === stringValue) {
      return options[i].value;
    }
  }

  return undefined;
};

const validateSingleSpice = (spice: Readonly<SpiceDefinition>, rawValue: unknown): SpiceValue => {
  if (rawValue === undefined || rawValue === null) {
    return spice.value;
  }

  switch (spice.type) {
    case 'number':
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        return clamp(rawValue, spice.min, spice.max);
      }
      return new InputType(rawValue).cast('number', { max: spice.max, min: spice.min, value: spice.value }).value;
    case 'boolean':
      if (typeof rawValue === 'boolean') {
        return rawValue;
      }
      return new InputType(rawValue).cast('boolean', { value: spice.value }).value;
    case 'select': {
      const matched = findMatchingSelectOption(spice.options, rawValue);
      return matched !== undefined ? matched : spice.value;
    }
    case 'string':
    case 'textarea':
      if (typeof rawValue === 'string') {
        return rawValue;
      }
      return new InputType(rawValue).cast('string', { value: spice.value }).value;
  }
};

export const getVisibleSpices = (
  ingredientDefinition: Readonly<IngredientDefinition>,
  currentSpices: Readonly<Record<string, SpiceValue>>,
): ReadonlyArray<SpiceDefinition> => {
  const allSpices = ingredientDefinition.spices;
  if (!allSpices || allSpices.length === 0) {
    return [];
  }

  let hasDependencies = false;
  for (let i = 0; i < allSpices.length; i++) {
    if (allSpices[i].dependsOn && allSpices[i].dependsOn!.length > 0) {
      hasDependencies = true;
      break;
    }
  }

  if (!hasDependencies) {
    return allSpices;
  }

  const spiceMap = getSpiceMap(ingredientDefinition);
  const visibilityCache = new Map<string, boolean>();
  const visiting = new Set<string>();

  const checkVisibility = (spiceId: string): boolean => {
    const cached = visibilityCache.get(spiceId);
    if (cached !== undefined) return cached;
    if (visiting.has(spiceId)) return false;

    const spice = spiceMap.get(spiceId);
    if (!spice || !spice.dependsOn || spice.dependsOn.length === 0) {
      if (spice) visibilityCache.set(spiceId, true);
      return true;
    }

    visiting.add(spiceId);
    const isVisible = spice.dependsOn.every((rule) => {
      const targetId = rule.spiceId;
      if (!checkVisibility(targetId)) return false;

      const targetValue = currentSpices[targetId];
      if (targetValue === undefined || targetValue === null) return false;

      const ruleVal = rule.value;
      return Array.isArray(ruleVal) ? ruleVal.includes(targetValue) : targetValue === ruleVal;
    });
    visiting.delete(spiceId);

    visibilityCache.set(spiceId, isVisible);
    return isVisible;
  };

  const result: Array<SpiceDefinition> = [];
  for (let i = 0; i < allSpices.length; i++) {
    const spice = allSpices[i];
    if (checkVisibility(spice.id)) {
      result.push(spice);
    }
  }
  return result;
};

export const updateAndValidate = (
  ingredientDefinition: Readonly<IngredientDefinition>,
  currentSpices: Readonly<Record<string, SpiceValue>>,
  spiceId: string,
  rawValue: SpiceValue,
): Readonly<Record<string, SpiceValue>> => {
  const spice = getSpiceMap(ingredientDefinition).get(spiceId);
  errorHandler.assert(
    spice,
    `Spice with ID "${spiceId}" is not a valid spice for ingredient "${ingredientDefinition.name}".`,
    'Recipe Change Spice',
    {
      genericMessage: `An internal error occurred while updating options for "${ingredientDefinition.name}".`,
    },
  );

  const validatedValue = validateSingleSpice(spice, rawValue);
  if (Object.is(currentSpices[spiceId], validatedValue)) {
    return currentSpices;
  }

  return { ...currentSpices, [spiceId]: validatedValue };
};

export const validateSpices = (
  ingredientDefinition: Readonly<IngredientDefinition>,
  rawSpices: Readonly<Record<string, unknown>>,
): Record<string, SpiceValue> => {
  const validatedSpices: Record<string, SpiceValue> = {};

  for (const spice of ingredientDefinition.spices ?? []) {
    validatedSpices[spice.id] = validateSingleSpice(spice, rawSpices[spice.id]);
  }
  return validatedSpices;
};
