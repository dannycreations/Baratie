import { cn } from 'cn';
import { ChevronRight } from 'lucide-react';
import { memo, useCallback, useState } from 'react';

import { ICON_SIZES } from '../../../app/constants';
import { useSettingStore } from '../../../stores/useSettingStore';
import { Accordion } from '../Accordion';
import { HighlightText } from '../HighlightText';
import { Tooltip } from '../Tooltip';
import { EmptyView } from '../View';

import type { DragEvent, JSX, KeyboardEvent, ReactNode } from 'react';

export interface GroupListItem {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly description: string;
}

interface GroupListPropsBase {
  readonly query: string;
  readonly isItemDisabled?: (item: GroupListItem) => boolean;
  readonly onItemDragStart?: (event: DragEvent<HTMLElement>, item: GroupListItem) => void;
  readonly renderItemActions?: (item: GroupListItem) => ReactNode;
  readonly renderItemPrefix?: (item: GroupListItem) => ReactNode;
}

interface GroupListProps extends GroupListPropsBase {
  readonly itemsByCategory: ReadonlyArray<readonly [string, ReadonlyArray<GroupListItem>]>;
  readonly disabled?: boolean;
  readonly renderHeader?: (category: string, items: ReadonlyArray<GroupListItem>) => JSX.Element;
}

type GroupItemProps = GroupListPropsBase & {
  readonly item: GroupListItem;
};

type CategorySectionProps = GroupListPropsBase & {
  readonly category: string;
  readonly items: ReadonlyArray<GroupListItem>;
  readonly isExpanded: boolean;
  readonly onToggle: (category: string) => void;
  readonly renderHeader?: (category: string, items: ReadonlyArray<GroupListItem>) => JSX.Element;
  readonly disabled?: boolean;
};

const GroupItemLayout = memo<GroupItemProps>(({ item, isItemDisabled, renderItemPrefix, renderItemActions, onItemDragStart, query }) => {
  const isDisabled = isItemDisabled?.(item) ?? false;
  const isDraggable = !isDisabled && !!onItemDragStart;

  const nameClass = cn('list-item-title list-item-interactive text-content-secondary', isDisabled && 'line-through');

  const handleDragStart = useCallback(
    (event: DragEvent<HTMLElement>): void => {
      if (!isDraggable) {
        return;
      }
      onItemDragStart?.(event, item);
    },
    [isDraggable, onItemDragStart, item],
  );

  const lazyTooltip = useCallback((): ReactNode => <HighlightText highlight={query} text={item.description} />, [query, item.description]);
  const tooltipContent = query ? lazyTooltip : item.description;
  const titleContent = query ? <HighlightText highlight={query} text={item.name} /> : item.name;
  const rightColumn = renderItemActions?.(item);

  return (
    <li data-item-id={item.id} draggable={isDraggable} onDragStart={handleDragStart}>
      <div className="list-item-container group">
        <div className="flex min-w-0 grow items-center gap-2">
          {renderItemPrefix?.(item)}
          <div className="flex-1-min-0">
            <Tooltip content={tooltipContent} position="top" tooltipClasses="max-w-xs">
              <h3 className={nameClass}>{titleContent}</h3>
            </Tooltip>
          </div>
        </div>
        {rightColumn && <div className="list-item-actions">{rightColumn}</div>}
      </div>
    </li>
  );
});

const CategorySection = memo<CategorySectionProps>((props) => {
  const {
    category,
    items,
    isExpanded,
    onToggle,
    query,
    isItemDisabled,
    renderItemActions,
    renderItemPrefix,
    onItemDragStart,
    renderHeader,
    disabled,
  } = props;

  const handleToggle = useCallback(() => {
    onToggle(category);
  }, [onToggle, category]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        handleToggle();
      }
    },
    [handleToggle],
  );

  const chevron = (
    <ChevronRight
      className={cn('transform transition-transform duration-200 ease-in-out', isExpanded ? 'rotate-90' : 'rotate-0')}
      size={ICON_SIZES.MD}
    />
  );

  const header = renderHeader ? (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-expanded={isExpanded}
      aria-disabled={disabled || undefined}
      className={cn(
        'list-item-container outline-none hover:bg-surface-hover text-content-secondary',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      )}
      onClick={disabled ? undefined : handleToggle}
      onKeyDown={disabled ? undefined : handleKeyDown}
    >
      {renderHeader(category, items)}
      {chevron}
    </div>
  ) : (
    <button
      type="button"
      aria-expanded={isExpanded}
      className="list-item-container outline-none hover:bg-surface-hover text-content-secondary cursor-pointer"
      onClick={handleToggle}
      disabled={disabled}
    >
      <span className="truncate font-medium">{category}</span>
      {chevron}
    </button>
  );

  return (
    <section className="overflow-hidden rounded-md">
      {header}
      <Accordion isExpanded={isExpanded}>
        {() => (
          <div className="bg-surface-muted p-2">
            <ul className="list-container">
              {items.map((item) => (
                <GroupItemLayout
                  key={item.id}
                  item={item}
                  query={query}
                  isItemDisabled={isItemDisabled}
                  renderItemActions={renderItemActions}
                  renderItemPrefix={renderItemPrefix}
                  onItemDragStart={onItemDragStart}
                />
              ))}
            </ul>
          </div>
        )}
      </Accordion>
    </section>
  );
});

export const GroupListLayout = memo<GroupListProps>(
  ({ itemsByCategory, query, renderHeader, renderItemActions, renderItemPrefix, onItemDragStart, isItemDisabled, disabled }): JSX.Element => {
    const multipleOpen = useSettingStore((state) => state.multipleOpen);
    const [expandedCategories, setExpandedCategories] = useState<ReadonlySet<string>>(() => new Set());
    const trimmedQuery = query.trim();
    const hasQuery = trimmedQuery.length > 0;

    const handleCategoryToggle = useCallback(
      (category: string): void => {
        setExpandedCategories((current) => {
          const isExpanded = current.has(category);
          if (isExpanded) {
            const next = new Set(current);
            next.delete(category);
            return next;
          }

          const next = multipleOpen ? new Set(current) : new Set<string>();
          next.add(category);
          return next;
        });
      },
      [multipleOpen],
    );

    if (itemsByCategory.length === 0) {
      return (
        <EmptyView className="flex-col-center grow py-3">{hasQuery ? `No items match search for "${query}".` : 'No items available.'}</EmptyView>
      );
    }

    return (
      <div className="list-container">
        {itemsByCategory.map(([category, items]) => (
          <CategorySection
            key={category}
            category={category}
            items={items}
            isExpanded={hasQuery || expandedCategories.has(category)}
            onToggle={handleCategoryToggle}
            query={trimmedQuery}
            renderHeader={renderHeader}
            isItemDisabled={isItemDisabled}
            onItemDragStart={onItemDragStart}
            renderItemActions={renderItemActions}
            renderItemPrefix={renderItemPrefix}
            disabled={disabled}
          />
        ))}
      </div>
    );
  },
);
