import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { STORAGE_RECIPE } from '../app/constants';
import { errorHandler, ingredientRegistry, logger, storage } from '../app/container';
import { updateAndValidate, validateSpices } from '../helpers/spiceHelper';
import { isArrayEqual, isString } from '../utilities/objectUtil';
import { createListHandlers, createSetHandlers, persistStore } from '../utilities/storeUtil';
import { useIngredientStore } from './useIngredientStore';
import { useNotificationStore } from './useNotificationStore';
import { useSettingStore } from './useSettingStore';
import { useTaskStore } from './useTaskStore';

import type { IngredientItem, SpiceValue } from '../core/IngredientRegistry';

interface RecipeState {
  readonly activeRecipeId: string | null;
  readonly editingIds: ReadonlySet<string>;
  readonly ingredients: ReadonlyArray<IngredientItem>;
  readonly pausedIngredientIds: ReadonlySet<string>;
  readonly addIngredient: (ingredientId: string, initialSpices?: Readonly<Record<string, unknown>>) => void;
  readonly clearEditingIds: () => void;
  readonly clearRecipe: () => void;
  readonly init: () => void;
  readonly removeIngredient: (id: string) => void;
  readonly reorderIngredients: (draggedId: string, targetId: string) => void;
  readonly setActiveRecipeId: (id: string | null) => void;
  readonly toggleEditingId: (id: string) => void;
  readonly setRecipe: (ingredients: ReadonlyArray<IngredientItem>, activeRecipeId: string | null) => void;
  readonly toggleIngredientPause: (id: string) => void;
  readonly updateSpice: (id: string, spiceId: string, rawValue: SpiceValue) => void;
}

export const useRecipeStore = create<RecipeState>()(
  subscribeWithSelector((set, get) => {
    const editingHandlers = createSetHandlers<RecipeState, 'editingIds', string>(set, 'editingIds');
    const pausedHandlers = createSetHandlers<RecipeState, 'pausedIngredientIds', string>(set, 'pausedIngredientIds');

    const ingredientHandlers = createListHandlers<RecipeState, 'ingredients', 'id', IngredientItem>(set, 'ingredients', 'id');

    return {
      activeRecipeId: null,
      editingIds: new Set(),
      ingredients: [],
      pausedIngredientIds: new Set(),

      addIngredient: (ingredientId, initialSpices) => {
        const ingredientDefinition = ingredientRegistry.get(ingredientId);
        errorHandler.assert(ingredientDefinition, `Ingredient definition not found for ID: ${ingredientId}`, 'Recipe Add Ingredient', {
          genericMessage: `Ingredient "${ingredientId}" could not be added because its definition is missing.`,
        });

        const validSpices = validateSpices(ingredientDefinition, initialSpices || {});
        const newIngredient: IngredientItem = {
          id: crypto.randomUUID(),
          ingredientId: ingredientDefinition.id,
          name: ingredientDefinition.name,
          spices: validSpices,
        };

        set((state) => ({ ingredients: [...state.ingredients, newIngredient] }));
      },

      clearEditingIds: editingHandlers.clear,

      clearRecipe: () => {
        set({
          ingredients: [],
          activeRecipeId: null,
          editingIds: new Set(),
          pausedIngredientIds: new Set(),
        });
      },

      init: () => {
        if (!useSettingStore.getState().persistRecipe) {
          return;
        }

        const stored = storage.get<{
          ingredients: ReadonlyArray<IngredientItem>;
          activeRecipeId: unknown;
        }>(STORAGE_RECIPE, 'Current Recipe');

        if (!stored || !Array.isArray(stored.ingredients)) {
          return;
        }

        get().setRecipe(stored.ingredients, isString(stored.activeRecipeId) ? stored.activeRecipeId : null);
      },

      removeIngredient: (id) => {
        set((state) => {
          const nextIngredients = state.ingredients.filter((ingredient) => ingredient.id !== id);
          if (nextIngredients.length === state.ingredients.length) {
            logger.warn(`Attempted to remove non-existent ingredient with id: ${id}`);
            return state;
          }

          let nextEditingIds = state.editingIds;
          if (state.editingIds.has(id)) {
            const next = new Set(state.editingIds);
            next.delete(id);
            nextEditingIds = next;
          }

          let nextPausedIds = state.pausedIngredientIds;
          if (state.pausedIngredientIds.has(id)) {
            const next = new Set(state.pausedIngredientIds);
            next.delete(id);
            nextPausedIds = next;
          }

          return {
            ingredients: nextIngredients,
            editingIds: nextEditingIds,
            pausedIngredientIds: nextPausedIds,
            ...(nextIngredients.length === 0 && state.activeRecipeId ? { activeRecipeId: null } : {}),
          };
        });
      },

      reorderIngredients: ingredientHandlers.reorder,

      setActiveRecipeId: (activeRecipeId) => {
        set({ activeRecipeId });
      },

      setRecipe: (ingredients, activeRecipeId) => {
        const validIngredients = ingredients.map((ingredient) => {
          const ingredientDefinition = ingredientRegistry.get(ingredient.ingredientId);

          if (!ingredientDefinition) {
            logger.warn(
              `Ingredient definition not found for ID "${ingredient.ingredientId}" (${ingredient.name}) during setRecipe. Options may not be correctly validated.`,
            );
            return ingredient;
          }

          const validatedSpices = validateSpices(ingredientDefinition, ingredient.spices);
          return { ...ingredient, spices: validatedSpices };
        });

        set({
          ingredients: validIngredients,
          activeRecipeId,
          editingIds: new Set(),
          pausedIngredientIds: new Set(),
        });
      },

      toggleEditingId: (id) => {
        if (useSettingStore.getState().multipleOpen) {
          editingHandlers.toggle(id);
          return;
        }

        const isOpen = get().editingIds.has(id);
        set({ editingIds: isOpen ? new Set() : new Set([id]) });
      },

      toggleIngredientPause: pausedHandlers.toggle,

      updateSpice: (id, spiceId, rawValue) => {
        const { ingredients } = get();
        const index = ingredients.findIndex((ingredient) => ingredient.id === id);
        const ingredientToUpdate = index !== -1 ? ingredients[index] : undefined;
        errorHandler.assert(ingredientToUpdate, `Ingredient with ID "${id}" not found for spice change.`, 'Recipe Change Spice');

        const ingredientDefinition = ingredientRegistry.get(ingredientToUpdate.ingredientId);
        errorHandler.assert(
          ingredientDefinition,
          `Ingredient definition not found for ID "${ingredientToUpdate.ingredientId}".`,
          'Recipe Change Spice',
        );

        const newValidSpices = updateAndValidate(ingredientDefinition, ingredientToUpdate.spices, spiceId, rawValue);
        if (newValidSpices === ingredientToUpdate.spices) {
          return;
        }

        const nextIngredients = [...ingredients];
        nextIngredients[index] = { ...ingredientToUpdate, spices: newValidSpices };
        set({ ingredients: nextIngredients });
      },
    };
  }),
);

useIngredientStore.subscribe(
  (state) => state.registryVersion,
  () => {
    if (!useIngredientStore.getState().isHydrated || !useTaskStore.getState().isInitialized) {
      return;
    }

    const { ingredients, setRecipe, activeRecipeId } = useRecipeStore.getState();
    if (ingredients.length === 0) {
      return;
    }

    let updatedIngredients: Array<IngredientItem> | null = null;
    for (let i = 0; i < ingredients.length; i++) {
      const ing = ingredients[i];
      if (!ingredientRegistry.get(ing.ingredientId)) {
        if (!updatedIngredients) {
          updatedIngredients = ingredients.slice(0, i);
        }
        continue;
      }
      if (updatedIngredients) {
        updatedIngredients.push(ing);
      }
    }

    if (!updatedIngredients) {
      return;
    }

    useNotificationStore
      .getState()
      .show(
        `${ingredients.length - updatedIngredients.length} ingredient(s) were removed from your recipe because their extension was uninstalled.`,
        'info',
        'Recipe Updated',
      );
    setRecipe(updatedIngredients, activeRecipeId);
  },
);

persistStore(useRecipeStore, {
  key: STORAGE_RECIPE,
  context: 'Current Recipe',
  pick: (state) => state,
  equalityFn: (a, b) => a.activeRecipeId === b.activeRecipeId && isArrayEqual(a.ingredients, b.ingredients),
  serialize: (state) => ({
    ingredients: state.ingredients,
    activeRecipeId: state.activeRecipeId,
  }),
  shouldPersist: () => useSettingStore.getState().persistRecipe,
});
