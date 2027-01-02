const categoryCollator = new Intl.Collator();

export const slugifyId = (value: string): string => value.replace(/\s+/g, '-').toLowerCase();

export const compareCategoryNames = (a: string, b: string): number => categoryCollator.compare(a, b);

export const groupAndFilterList = <
  T extends {
    readonly name: string;
    readonly description: string;
  },
>(
  items: ReadonlyArray<T>,
  getCategory: (item: T) => string,
  query: string,
): Array<[string, Array<T>]> => {
  const lowerQuery = query.toLowerCase().trim();
  const grouped = new Map<string, Array<T>>();
  const categoryMatches = lowerQuery ? new Map<string, boolean>() : null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const category = getCategory(item);

    if (categoryMatches) {
      let isCategoryMatch = categoryMatches.get(category);
      if (isCategoryMatch === undefined) {
        isCategoryMatch = category.toLowerCase().includes(lowerQuery);
        categoryMatches.set(category, isCategoryMatch);
      }

      if (!isCategoryMatch && !item.name.toLowerCase().includes(lowerQuery) && !item.description.toLowerCase().includes(lowerQuery)) {
        continue;
      }
    }

    const categoryItems = grouped.get(category);
    if (categoryItems) {
      categoryItems.push(item);
    } else {
      grouped.set(category, [item]);
    }
  }

  return [...grouped.entries()].sort(([categoryA], [categoryB]) => categoryCollator.compare(categoryA, categoryB));
};
