import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { STORAGE_FILTERS } from '../app/constants';
import { ingredientRegistry } from '../app/container';
import { areSetsEqual, isObjectLike, isString } from '../utilities/objectUtil';
import { createSetHandlers, persistStore } from '../utilities/storeUtil';

interface IngredientState {
  readonly disabledCategories: ReadonlySet<string>;
  readonly disabledIngredients: ReadonlySet<string>;
  readonly registryVersion: number;
  readonly isHydrated: boolean;
  readonly init: () => void;
  readonly refreshRegistry: () => void;
  readonly toggleCategory: (category: string) => void;
  readonly toggleIngredient: (id: string) => void;
}

export const useIngredientStore = create<IngredientState>()(
  subscribeWithSelector((set, get) => {
    const categoryHandlers = createSetHandlers<IngredientState, 'disabledCategories', string>(set, 'disabledCategories');
    const ingredientHandlers = createSetHandlers<IngredientState, 'disabledIngredients', string>(set, 'disabledIngredients');

    return {
      disabledCategories: new Set(),
      disabledIngredients: new Set(),
      registryVersion: 0,
      isHydrated: false,

      init: () => {
        const { disabledCategories, disabledIngredients } = get();
        if (disabledCategories.size === 0 && disabledIngredients.size === 0) {
          return;
        }

        const allCategories = ingredientRegistry.getAllCategories();

        let validCategories: Set<string> | null = null;
        for (const category of disabledCategories) {
          if (!allCategories.has(category)) {
            if (!validCategories) {
              validCategories = new Set(disabledCategories);
            }
            validCategories.delete(category);
          }
        }

        let validIngredients: Set<string> | null = null;
        for (const id of disabledIngredients) {
          if (!ingredientRegistry.get(id)) {
            if (!validIngredients) {
              validIngredients = new Set(disabledIngredients);
            }
            validIngredients.delete(id);
          }
        }

        if (validCategories || validIngredients) {
          set({
            ...(validCategories && { disabledCategories: validCategories }),
            ...(validIngredients && { disabledIngredients: validIngredients }),
          });
        }
      },

      refreshRegistry: () => {
        set((state) => ({ registryVersion: state.registryVersion + 1 }));
      },

      toggleCategory: categoryHandlers.toggle,
      toggleIngredient: ingredientHandlers.toggle,
    };
  }),
);

persistStore(useIngredientStore, {
  key: STORAGE_FILTERS,
  context: 'Ingredient Filters',
  autoHydrate: true,
  pick: (state) => state,
  equalityFn: (a, b) => areSetsEqual(a.disabledCategories, b.disabledCategories) && areSetsEqual(a.disabledIngredients, b.disabledIngredients),
  serialize: (state) => ({
    disabledCategories: [...state.disabledCategories],
    disabledIngredients: [...state.disabledIngredients],
  }),
  deserialize: (stored) => {
    if (!isObjectLike(stored)) {
      return null;
    }
    const categories = Array.isArray(stored.disabledCategories) ? stored.disabledCategories.filter(isString) : [];
    const ingredients = Array.isArray(stored.disabledIngredients) ? stored.disabledIngredients.filter(isString) : [];
    return {
      disabledCategories: new Set(categories),
      disabledIngredients: new Set(ingredients),
      isHydrated: true,
    };
  },
  onHydrate: (state) => {
    if (!state.isHydrated) {
      useIngredientStore.setState({ isHydrated: true });
    }
  },
});
