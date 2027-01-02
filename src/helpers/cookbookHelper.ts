import { array, boolean, nonEmpty, number, object, optional, pipe, record, safeParse, string, union } from 'valibot';

import { ingredientRegistry, logger } from '../app/container';
import { validateSpices } from './spiceHelper';

import type { InferInput } from 'valibot';
import type { IngredientDefinition, IngredientItem, IngredientProps, RecipebookItem, SpiceValue } from '../core/IngredientRegistry';

const SpiceValueSchema = union([string(), number(), boolean()]);

const RawIngredientSchema = object({
  id: pipe(string(), nonEmpty('Ingredient ID cannot be empty.')),
  ingredientId: optional(string()),
  name: pipe(string(), nonEmpty('Ingredient name cannot be empty.')),
  spices: record(string(), optional(SpiceValueSchema)),
});

type RawIngredient = InferInput<typeof RawIngredientSchema>;

const RecipeBookItemSchema = object({
  id: pipe(string(), nonEmpty()),
  name: pipe(string(), nonEmpty()),
  ingredients: array(RawIngredientSchema),
  createdAt: number(),
  updatedAt: number(),
});

type RawRecipeBookItem = InferInput<typeof RecipeBookItemSchema>;

interface SanitizationResult {
  readonly recipe: RecipebookItem;
  readonly warning: string | null;
}

export interface SanitizedRecipesResult {
  readonly recipes: ReadonlyArray<RecipebookItem>;
  readonly warnings: ReadonlySet<string>;
  readonly hasCorruption: boolean;
}

const recipeNameFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

const findIngredientDefinition = (rawIngredient: RawIngredient, source: 'fileImport' | 'storage', recipeName: string): IngredientProps | null => {
  const { ingredientId, name } = rawIngredient;

  if (ingredientId) {
    const defById = ingredientRegistry.get(ingredientId);
    if (defById) {
      return defById;
    }
  }

  const defByName = ingredientRegistry.getByName(name);

  if (!defByName) {
    logger.warn(`Skipping unknown ingredient '${name}' from ${source} for recipe '${recipeName}'. Its definition could not be found.`);
    return null;
  }

  if (ingredientId) {
    logger.warn(
      `Ingredient '${name}' in recipe '${recipeName}' from ${source} had a stale ID ('${ingredientId}'). It has been matched by name and updated to the new ID ('${defByName.id}').`,
    );
  }

  return defByName;
};

const areSpicesEqual = (
  definition: Readonly<IngredientDefinition>,
  spicesA: Readonly<Record<string, SpiceValue>>,
  spicesB: Readonly<Record<string, SpiceValue>>,
): boolean => {
  const spices = definition.spices;
  if (!spices || spices.length === 0) {
    return true;
  }

  for (let i = 0; i < spices.length; i++) {
    const spiceDef = spices[i];
    const valueA = spicesA[spiceDef.id] ?? spiceDef.value;
    const valueB = spicesB[spiceDef.id] ?? spiceDef.value;
    if (valueA !== valueB) {
      return false;
    }
  }

  return true;
};

const areRecipesEquivalent = (a: ReadonlyArray<IngredientItem>, b: ReadonlyArray<IngredientItem>): boolean => {
  if (a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length; i++) {
    const itemA = a[i];
    const itemB = b[i];
    if (itemA.ingredientId !== itemB.ingredientId) {
      return false;
    }

    const definition = ingredientRegistry.get(itemA.ingredientId);
    if (definition && !areSpicesEqual(definition, itemA.spices, itemB.spices)) {
      return false;
    }
  }

  return true;
};

export const computeInitialRecipeName = (
  ingredients: ReadonlyArray<IngredientItem>,
  activeRecipeId: string | null,
  recipes: ReadonlyArray<RecipebookItem>,
): string => {
  if (ingredients.length === 0) {
    return '';
  }

  if (activeRecipeId) {
    const activeRecipe = recipes.find((recipe) => recipe.id === activeRecipeId);
    if (activeRecipe) {
      return activeRecipe.name;
    }
  }

  const existingRecipe = recipes.find((r) => areRecipesEquivalent(ingredients, r.ingredients));
  if (existingRecipe) {
    return existingRecipe.name;
  }

  return `My Recipe ${recipeNameFormatter.format(new Date())}`;
};

const sanitizeIngredient = (rawIngredient: RawIngredient, source: 'fileImport' | 'storage', recipeName: string): IngredientItem | null => {
  const definition = findIngredientDefinition(rawIngredient, source, recipeName);

  if (!definition) {
    return null;
  }

  const validatedSpices = validateSpices(definition, rawIngredient.spices);
  return { id: rawIngredient.id, name: definition.name, ingredientId: definition.id, spices: validatedSpices };
};

const sanitizeRecipe = (rawRecipe: RawRecipeBookItem, source: 'fileImport' | 'storage'): SanitizationResult => {
  const { id, name, createdAt, updatedAt, ingredients: rawIngredients } = rawRecipe;
  const validIngredients: Array<IngredientItem> = [];

  for (const raw of rawIngredients) {
    const validIngredient = sanitizeIngredient(raw, source, name);

    if (!validIngredient) {
      continue;
    }

    validIngredients.push(validIngredient);
  }

  const ingredientDifference = rawIngredients.length - validIngredients.length;
  let warning: string | null = null;
  if (ingredientDifference > 0) {
    const pluralSuffix = ingredientDifference === 1 ? '' : 's';
    const verb = ingredientDifference === 1 ? 'was' : 'were';
    warning = `Recipe '${name}' had ${ingredientDifference} invalid ingredient${pluralSuffix} that ${verb} removed.`;
  }

  const recipe: RecipebookItem = { id, name, ingredients: validIngredients, createdAt, updatedAt };
  return { recipe, warning };
};

export const processAndSanitizeRecipes = (rawItems: ReadonlyArray<unknown>, source: 'fileImport' | 'storage'): SanitizedRecipesResult => {
  const allWarnings = new Set<string>();
  const sanitizedRecipes: Array<RecipebookItem> = [];
  let corruptionCount = 0;

  for (const rawItem of rawItems) {
    const itemValidation = safeParse(RecipeBookItemSchema, rawItem);

    if (!itemValidation.success) {
      corruptionCount++;
      continue;
    }

    const { recipe, warning } = sanitizeRecipe(itemValidation.output, source);

    sanitizedRecipes.push(recipe);

    if (warning) {
      allWarnings.add(warning);
    }
  }

  return { recipes: sanitizedRecipes, warnings: allWarnings, hasCorruption: corruptionCount > 0 };
};
