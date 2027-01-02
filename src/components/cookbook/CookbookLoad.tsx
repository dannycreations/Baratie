import { Save } from 'lucide-react';
import { memo, useCallback, useMemo, useRef } from 'react';

import { ICON_SIZES } from '../../app/constants';
import { useAutoFocus } from '../../hooks/useAutoFocus';
import { useSearch } from '../../hooks/useSearch';
import { useCookbookStore } from '../../stores/useCookbookStore';
import { StringInput } from '../shared/input/StringInput';
import { ScrollArea } from '../shared/ScrollArea';
import { EmptyView } from '../shared/View';
import { CookbookItem } from './CookbookItem';

import type { JSX } from 'react';

interface CookbookLoadProps {
  readonly isModalOpen: boolean;
  readonly onClose: () => void;
}

export const CookbookLoad = memo<CookbookLoadProps>(({ isModalOpen, onClose }): JSX.Element => {
  const recipes = useCookbookStore((state) => state.recipes);
  const deleteRecipe = useCookbookStore((state) => state.delete);
  const load = useCookbookStore((state) => state.load);

  const searchRef = useRef<HTMLInputElement>(null);
  useAutoFocus(searchRef, isModalOpen);

  const { query, deferredQuery, onQueryChange, onClear } = useSearch();

  const filteredRecipes = useMemo(() => {
    const lowerQuery = deferredQuery.toLowerCase().trim();
    if (!lowerQuery) {
      return recipes;
    }

    return recipes.filter((recipe) => recipe.name.toLowerCase().includes(lowerQuery));
  }, [recipes, deferredQuery]);

  const handleLoad = useCallback(
    (id: string): void => {
      load(id);
      onClose();
    },
    [load, onClose],
  );

  const totalRecipes = recipes.length;

  const listContent = useMemo(() => {
    if (filteredRecipes.length > 0) {
      return (
        <ul className="list-container">
          {filteredRecipes.map((recipe) => (
            <CookbookItem key={recipe.id} recipe={recipe} onDelete={deleteRecipe} onLoad={handleLoad} query={deferredQuery} />
          ))}
        </ul>
      );
    }

    return (
      <EmptyView
        className="h-full"
        icon={totalRecipes === 0 ? <Save size={ICON_SIZES.LG} /> : undefined}
        title={totalRecipes > 0 ? 'No Matches Found' : 'Cookbook is Empty'}
      >
        {totalRecipes === 0 ? 'Build a recipe and save it to your cookbook!' : `No recipes found for "${deferredQuery}".`}
      </EmptyView>
    );
  }, [filteredRecipes, deleteRecipe, handleLoad, deferredQuery, totalRecipes]);

  return (
    <div className="flex-col-gap-2 h-full">
      <div className="shrink-0 border-b border-border-primary pb-2">
        <StringInput
          id="recipe-search"
          type="search"
          showClearButton
          inputRef={searchRef}
          value={query}
          placeholder="Search Saved Recipes..."
          onChange={onQueryChange}
          onClear={onClear}
        />
      </div>
      <ScrollArea className="flex-1-overflow-auto">{listContent}</ScrollArea>
    </div>
  );
});
