import { create } from 'zustand';

import { ERROR_NOTIFICATION_SHOW_MS, STORAGE_COOKBOOK } from '../app/constants';
import { errorHandler, logger, storage } from '../app/container';
import { computeInitialRecipeName, processAndSanitizeRecipes } from '../helpers/cookbookHelper';
import { readFile, sanitizeFileName, triggerDownload } from '../utilities/fileUtil';
import { useModalStore } from './useModalStore';
import { useNotificationStore } from './useNotificationStore';
import { useRecipeStore } from './useRecipeStore';

import type { RecipebookItem } from '../core/IngredientRegistry';
import type { SanitizedRecipesResult } from '../helpers/cookbookHelper';

export interface CookbookModalProps {
  readonly mode: 'save' | 'load';
}

interface CookbookState {
  readonly nameInput: string;
  readonly recipes: ReadonlyArray<RecipebookItem>;
  readonly delete: (id: string) => void;
  readonly exportAll: () => void;
  readonly exportCurrent: () => void;
  readonly importFromFile: (file: File) => Promise<void>;
  readonly init: () => void;
  readonly load: (id: string) => void;
  readonly merge: (recipesToImport: ReadonlyArray<RecipebookItem>) => void;
  readonly open: (mode: CookbookModalProps['mode']) => void;
  readonly setName: (name: string) => void;
  readonly setRecipes: (recipes: ReadonlyArray<RecipebookItem>) => void;
  readonly upsert: () => void;
}

const sortByUpdatedAt = (a: RecipebookItem, b: RecipebookItem): number => b.updatedAt - a.updatedAt;

const persistRecipes = (recipes: ReadonlyArray<RecipebookItem>): boolean => {
  return storage.set(STORAGE_COOKBOOK, recipes, 'Saved Recipes');
};

const countRecipes = (count: number): string => `${count} recipe${count === 1 ? '' : 's'}`;

export const useCookbookStore = create<CookbookState>()((set, get) => ({
  nameInput: '',
  recipes: [],

  delete: (id) => {
    const { show } = useNotificationStore.getState();
    const { recipes } = get();
    const index = recipes.findIndex((recipe) => recipe.id === id);

    if (index === -1) return;

    const recipeToDelete = recipes[index];
    const nextRecipes = recipes.slice(0, index).concat(recipes.slice(index + 1));
    if (!persistRecipes(nextRecipes)) {
      return;
    }

    set({ recipes: nextRecipes });
    show(`Recipe '${recipeToDelete.name}' was deleted.`, 'info', 'Cookbook Action');
  },

  exportAll: () => {
    const { recipes } = get();
    const { show } = useNotificationStore.getState();

    if (recipes.length === 0) {
      show('There are no saved recipes to export.', 'info', 'Export All');
      return;
    }

    triggerDownload(JSON.stringify(recipes, null, 2), 'baratie_cookbook_export.json');
    show(`${countRecipes(recipes.length)} ready for download.`, 'success', 'Export All Successful');
  },

  exportCurrent: () => {
    const { nameInput } = get();
    const { ingredients } = useRecipeStore.getState();
    const { show } = useNotificationStore.getState();
    const trimmedName = nameInput.trim();

    if (!trimmedName) {
      show('The recipe name cannot be empty.', 'warning', 'Export Error');
      return;
    }

    if (ingredients.length === 0) {
      show('Cannot export an empty recipe. Please add ingredients first.', 'warning', 'Export Error');
      return;
    }

    const now = Date.now();
    const recipeToExport: RecipebookItem = {
      id: crypto.randomUUID(),
      name: trimmedName,
      ingredients: ingredients,
      createdAt: now,
      updatedAt: now,
    };
    triggerDownload(JSON.stringify(recipeToExport, null, 2), `${sanitizeFileName(trimmedName, 'recipe')}.json`);
    show(`Recipe '${trimmedName}' is ready for download.`, 'success', 'Export Successful');
  },

  importFromFile: async (file) => {
    const { show } = useNotificationStore.getState();

    if (file.type !== 'application/json' && !file.name.toLowerCase().endsWith('.json')) {
      show('Invalid file type. Please select a .json file.', 'error', 'Import Error');
      return;
    }

    const { result: content } = await errorHandler.attemptAsync<string>(() => {
      return readFile(file, 'readAsText', 'File to String');
    }, 'File Read for Import');
    if (!content) {
      return;
    }

    const { result: jsonData, error: parseError } = errorHandler.attempt<unknown>(() => JSON.parse(content), 'JSON Parsing for Import');
    if (parseError) {
      return;
    }

    const dataToValidate = Array.isArray(jsonData) ? jsonData : [jsonData];
    const { recipes, warnings, hasCorruption }: SanitizedRecipesResult = processAndSanitizeRecipes(dataToValidate, 'fileImport');

    for (const warning of warnings) {
      show(warning, 'warning', 'Import Notice', ERROR_NOTIFICATION_SHOW_MS);
    }

    if (hasCorruption) {
      show('Some recipe entries in the file were malformed and have been skipped.', 'warning', 'Import Notice', ERROR_NOTIFICATION_SHOW_MS);
    }

    if (recipes.length === 0) {
      show('No valid recipes were found in the selected file.', 'warning', 'Import Notice');
      return;
    }

    get().merge(recipes);
  },

  init: () => {
    const { show } = useNotificationStore.getState();
    const storedRecipes = storage.get<ReadonlyArray<unknown>>(STORAGE_COOKBOOK, 'Saved Recipes');

    if (!Array.isArray(storedRecipes)) {
      get().setRecipes([]);
      return;
    }

    const { recipes, hasCorruption }: SanitizedRecipesResult = processAndSanitizeRecipes(storedRecipes, 'storage');

    if (hasCorruption) {
      logger.warn('Corrupted cookbook data in storage; attempting partial recovery.');
      show(
        'Some saved recipes may be corrupted and could not be loaded. Data will be cleaned on next save.',
        'warning',
        'Cookbook Warning',
        ERROR_NOTIFICATION_SHOW_MS,
      );
    }

    get().setRecipes(recipes);
  },

  load: (id) => {
    const { show } = useNotificationStore.getState();
    const recipeToLoad = get().recipes.find((recipe) => recipe.id === id);

    if (!recipeToLoad) {
      return;
    }

    useRecipeStore.getState().setRecipe(recipeToLoad.ingredients, recipeToLoad.id);
    show(`Recipe '${recipeToLoad.name}' loaded.`, 'success', 'Cookbook Action');
  },

  merge: (recipesToImport: ReadonlyArray<RecipebookItem>) => {
    const { show } = useNotificationStore.getState();
    const { recipes } = get();
    logger.info('Merging imported recipes...', {
      importedCount: recipesToImport.length,
      existingCount: recipes.length,
    });

    const mergedById = new Map<string, RecipebookItem>(recipes.map((recipe) => [recipe.id, recipe]));
    let added = 0;
    let updated = 0;
    let skipped = 0;

    for (const recipeItem of recipesToImport) {
      const existingItem = mergedById.get(recipeItem.id);

      if (!existingItem) {
        mergedById.set(recipeItem.id, recipeItem);
        added++;
        continue;
      }

      if (recipeItem.updatedAt <= existingItem.updatedAt) {
        skipped++;
        continue;
      }

      mergedById.set(recipeItem.id, recipeItem);
      updated++;
    }

    if (added === 0 && updated === 0) {
      const summary = skipped > 0 ? `${countRecipes(skipped)} skipped (duplicates or outdated).` : 'No new recipes to import.';
      show(summary, 'info', 'Import Notice');
      return;
    }

    const mergedList: ReadonlyArray<RecipebookItem> = [...mergedById.values()].sort(sortByUpdatedAt);

    const summary = [
      added > 0 ? `${countRecipes(added)} added.` : '',
      updated > 0 ? `${countRecipes(updated)} updated.` : '',
      skipped > 0 ? `${countRecipes(skipped)} skipped (older versions).` : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (!persistRecipes(mergedList)) {
      return;
    }

    set({ recipes: mergedList });
    show(summary, 'success', 'Import Complete');
  },

  open: (mode) => {
    if (mode === 'save') {
      const { recipes } = get();
      const { activeRecipeId, ingredients } = useRecipeStore.getState();
      set({ nameInput: computeInitialRecipeName(ingredients, activeRecipeId, recipes) });
    }

    useModalStore.getState().openModal({ type: 'cookbook', props: { mode } });
  },

  setName: (nameInput) => {
    set({ nameInput });
  },

  setRecipes: (recipes) => {
    set({ recipes: [...recipes].sort(sortByUpdatedAt) });
  },

  upsert: () => {
    const { nameInput, recipes } = get();
    const { ingredients, activeRecipeId, setActiveRecipeId } = useRecipeStore.getState();
    const { show } = useNotificationStore.getState();
    const trimmedName = nameInput.trim();

    if (!trimmedName) {
      show('The recipe name cannot be empty.', 'warning', 'Save Error');
      return;
    }

    const existingIndex = activeRecipeId ? recipes.findIndex((recipe) => recipe.id === activeRecipeId) : -1;
    const recipeToUpdate = existingIndex !== -1 ? recipes[existingIndex] : null;
    const isNameMatching = recipeToUpdate?.name.trim().toLowerCase() === trimmedName.toLowerCase();
    const isUpdateAction = !!recipeToUpdate && isNameMatching && ingredients.length > 0;
    const now = Date.now();

    const finalRecipe: RecipebookItem = isUpdateAction
      ? { ...recipeToUpdate, name: trimmedName, ingredients, updatedAt: now }
      : { id: crypto.randomUUID(), name: trimmedName, ingredients, createdAt: now, updatedAt: now };

    const nextRecipes = isUpdateAction ? [...recipes] : [...recipes, finalRecipe];
    if (isUpdateAction) {
      nextRecipes[existingIndex] = finalRecipe;
    }
    nextRecipes.sort(sortByUpdatedAt);

    if (!persistRecipes(nextRecipes)) {
      return;
    }

    set({ recipes: nextRecipes });
    setActiveRecipeId(finalRecipe.id);

    let message = `Recipe '${trimmedName}' was saved.`;
    if (isUpdateAction) {
      message = `Recipe '${trimmedName}' was updated.`;
    } else if (recipeToUpdate) {
      message = `Recipe '${trimmedName}' saved as a new copy.`;
    }

    show(message, 'success', 'Cookbook Action');
  },
}));
