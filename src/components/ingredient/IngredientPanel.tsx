import { cn } from 'cn';
import { Plus, Settings, SlidersHorizontal, Star } from 'lucide-react';
import { memo, useCallback, useMemo } from 'react';

import { CATEGORY_FAVORITES, DATA_TYPE_INGREDIENT, DATA_TYPE_RECIPE_ITEM, ICON_SIZES } from '../../app/constants';
import { errorHandler, ingredientRegistry } from '../../app/container';
import { compareCategoryNames } from '../../helpers/listHelper';
import { useDropZone } from '../../hooks/useDropZone';
import { useSearch } from '../../hooks/useSearch';
import { useDragMoveStore } from '../../stores/useDragMoveStore';
import { useFavoriteStore } from '../../stores/useFavoriteStore';
import { useIngredientStore } from '../../stores/useIngredientStore';
import { useModalStore } from '../../stores/useModalStore';
import { useRecipeStore } from '../../stores/useRecipeStore';
import { TooltipButton } from '../shared/Button';
import { StringInput } from '../shared/input/StringInput';
import { DropZoneLayout } from '../shared/layout/DropZoneLayout';
import { GroupListLayout } from '../shared/layout/ListLayout';
import { SectionLayout } from '../shared/layout/SectionLayout';
import { ScrollArea } from '../shared/ScrollArea';
import { IngredientManager } from './IngredientManager';

import type { DragEvent, JSX } from 'react';
import type { IngredientProps } from '../../core/IngredientRegistry';
import type { GroupListItem } from '../shared/layout/ListLayout';

interface IndexedIngredient {
  readonly item: IngredientProps;
  readonly lowerName: string;
  readonly lowerDescription: string;
  readonly lowerCategory: string;
}

interface IngredientItemActionsProps {
  readonly itemId: string;
  readonly itemName: string;
}

const canAcceptRecipeItem = (dt: DataTransfer): boolean => dt.types.includes(DATA_TYPE_RECIPE_ITEM);
const extractRecipeItemId = (dt: DataTransfer): string | undefined =>
  dt.types.includes(DATA_TYPE_RECIPE_ITEM) ? dt.getData(DATA_TYPE_RECIPE_ITEM) : undefined;

const handleItemDragStart = (event: DragEvent<HTMLElement>, item: GroupListItem): void => {
  errorHandler.assert(item.id, 'Ingredient unique name not found on dragged element.', 'Ingredient Drag');
  event.dataTransfer.setData(DATA_TYPE_INGREDIENT, item.id);
  event.dataTransfer.effectAllowed = 'copy';
};

const IngredientItemActions = memo<IngredientItemActionsProps>(({ itemId, itemName }): JSX.Element => {
  const isFavorite = useFavoriteStore((state) => state.favorites.has(itemId));
  const toggleFavorite = useFavoriteStore((state) => state.toggle);
  const addIngredient = useRecipeStore((state) => state.addIngredient);

  const handleToggleFavorite = useCallback((): void => {
    toggleFavorite(itemId);
  }, [toggleFavorite, itemId]);

  const handleAddIngredient = useCallback((): void => {
    addIngredient(itemId);
  }, [addIngredient, itemId]);

  const starClasses = cn(
    'list-item-group-actions',
    isFavorite ? 'text-favorite-fg hover:text-favorite-fg-hover' : 'text-content-tertiary hover:text-favorite-fg',
  );

  return (
    <>
      <TooltipButton
        icon={<Star size={ICON_SIZES.SM} fill={isFavorite ? 'currentColor' : 'none'} strokeWidth={isFavorite ? 0 : 2} />}
        variant="stealth"
        className={starClasses}
        tooltipContent={isFavorite ? `Remove '${itemName}' from favorites` : `Add '${itemName}' to favorites`}
        tooltipPosition="top"
        onClick={handleToggleFavorite}
      />
      <TooltipButton
        icon={<Plus size={ICON_SIZES.SM} />}
        variant="primary"
        className="list-item-group-actions"
        tooltipContent={`Add '${itemName}' to Recipe`}
        tooltipPosition="top"
        onClick={handleAddIngredient}
      />
    </>
  );
});

const renderItemActions = (item: GroupListItem): JSX.Element => <IngredientItemActions itemId={item.id} itemName={item.name} />;

export const IngredientPanel = memo((): JSX.Element => {
  const favorites = useFavoriteStore((state) => state.favorites);
  const removeIngredient = useRecipeStore((state) => state.removeIngredient);
  const disabledCategories = useIngredientStore((state) => state.disabledCategories);
  const disabledIngredients = useIngredientStore((state) => state.disabledIngredients);
  const registryVersion = useIngredientStore((state) => state.registryVersion);
  const openModal = useModalStore((state) => state.openModal);
  const isIngredientOpen = useModalStore((state) => state.currentModal?.type === 'ingredient');
  const isSettingOpen = useModalStore((state) => state.currentModal?.type === 'settings');
  const setDraggedItemId = useDragMoveStore((state) => state.setDraggedItemId);

  const { query, deferredQuery, onQueryChange, onClear } = useSearch();

  const handleDropRecipe = useCallback(
    (id: string): void => {
      if (id) {
        removeIngredient(id);
      }
      setDraggedItemId(null);
    },
    [removeIngredient, setDraggedItemId],
  );

  const { isDragOver: isDragOverRecipe, dropZoneProps: recipeDropZoneProps } = useDropZone<string, HTMLDivElement>({
    effect: 'move',
    canAccept: canAcceptRecipeItem,
    onExtract: extractRecipeItemId,
    onDrop: handleDropRecipe,
  });

  const indexedIngredients = useMemo<ReadonlyArray<IndexedIngredient>>(() => {
    return ingredientRegistry.getAll().map((item) => ({
      item,
      lowerName: item.name.toLowerCase(),
      lowerDescription: item.description.toLowerCase(),
      lowerCategory: item.category.toLowerCase(),
    }));
  }, [registryVersion]);

  const { filteredIngredients, visibleIngredientsCount } = useMemo(() => {
    const lowerQuery = deferredQuery.toLowerCase().trim();
    const favs: Array<IngredientProps> = [];
    const grouped = new Map<string, Array<IngredientProps>>();
    let visibleCount = 0;

    for (let i = 0; i < indexedIngredients.length; i++) {
      const entry = indexedIngredients[i];
      const { item } = entry;

      if (disabledCategories.has(item.category) || disabledIngredients.has(item.id)) {
        continue;
      }

      visibleCount++;

      const isFav = favorites.has(item.id);
      if (lowerQuery) {
        const matchesItem = entry.lowerName.includes(lowerQuery) || entry.lowerDescription.includes(lowerQuery);
        if (!matchesItem && (isFav || !entry.lowerCategory.includes(lowerQuery))) {
          continue;
        }
      }

      if (isFav) {
        favs.push(item);
        continue;
      }

      const categoryItems = grouped.get(item.category);
      if (categoryItems) {
        categoryItems.push(item);
      } else {
        grouped.set(item.category, [item]);
      }
    }

    const regularEntries = [...grouped.entries()].sort(([categoryA], [categoryB]) => compareCategoryNames(categoryA, categoryB));
    const entries: Array<[string, ReadonlyArray<IngredientProps>]> =
      favs.length > 0 ? [[CATEGORY_FAVORITES, favs], ...regularEntries] : regularEntries;

    return { filteredIngredients: entries, visibleIngredientsCount: visibleCount };
  }, [indexedIngredients, disabledCategories, disabledIngredients, favorites, deferredQuery]);

  const openIngredientModal = useCallback((): void => {
    openModal({ type: 'ingredient', props: undefined });
  }, [openModal]);

  const openSettingModal = useCallback((): void => {
    openModal({ type: 'settings', props: undefined });
  }, [openModal]);

  const totalIngredients = indexedIngredients.length;

  const headerActions = useMemo(
    () => (
      <>
        <TooltipButton
          icon={<SlidersHorizontal size={ICON_SIZES.SM} />}
          variant="stealth"
          tooltipContent={`Manage Ingredients\n${visibleIngredientsCount} of ${totalIngredients} visible`}
          tooltipDisabled={isIngredientOpen}
          tooltipPosition="bottom"
          onClick={openIngredientModal}
        />
        <TooltipButton
          icon={<Settings size={ICON_SIZES.SM} />}
          variant="stealth"
          tooltipContent="Settings"
          tooltipDisabled={isSettingOpen}
          tooltipPosition="bottom"
          onClick={openSettingModal}
        />
      </>
    ),
    [isIngredientOpen, isSettingOpen, openIngredientModal, openSettingModal, totalIngredients, visibleIngredientsCount],
  );

  return (
    <SectionLayout
      headerLeft="Ingredients"
      headerRight={headerActions}
      className="panel-full-height-flex"
      contentClasses="relative flex-col-gap-2 h-full"
    >
      <div className="flex-col-gap-2 h-full text-content-tertiary" {...recipeDropZoneProps}>
        {isDragOverRecipe && <DropZoneLayout mode="overlay" text="Drop to Remove from Recipe" variant="remove" />}
        <div className="flex-col-gap-2 h-full">
          <StringInput
            id="ingredient-search"
            type="search"
            showClearButton
            value={query}
            placeholder="Search Ingredients..."
            onChange={onQueryChange}
            onClear={onClear}
          />
          <ScrollArea className="flex-1-overflow-auto">
            <GroupListLayout
              query={deferredQuery}
              itemsByCategory={filteredIngredients}
              renderItemActions={renderItemActions}
              onItemDragStart={handleItemDragStart}
            />
          </ScrollArea>
        </div>
      </div>
      <IngredientManager />
    </SectionLayout>
  );
});
