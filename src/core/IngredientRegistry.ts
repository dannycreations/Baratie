import { logger } from '../app/container';
import { useIngredientStore } from '../stores/useIngredientStore';
import { getObjectHash } from '../utilities/objectUtil';

import type { ReactNode } from 'react';
import type { InputType } from './InputType';

const nameCollator = new Intl.Collator();

export type SpiceValue = string | number | boolean;

export interface IngredientItem {
  readonly id: string;
  readonly ingredientId: string;
  readonly name: string;
  readonly spices: Readonly<Record<string, SpiceValue>>;
}

export interface IngredientContext {
  readonly currentIndex: number;
  readonly initialInput: string;
  readonly ingredient: IngredientItem;
  readonly recipe: ReadonlyArray<IngredientItem>;
}

export interface IngredientDefinition<T = unknown> {
  readonly name: string;
  readonly category: string;
  readonly description: string;
  readonly spices?: ReadonlyArray<SpiceDefinition>;
  readonly run: (input: InputType, spices: T, context: IngredientContext) => InputType | Promise<InputType>;
}

export interface IngredientProps<T = unknown> extends IngredientDefinition<T> {
  readonly id: string;
}

interface PanelBaseConfig {
  readonly title?: () => ReactNode;
}

interface PanelTextareaConfig extends PanelBaseConfig {
  readonly mode: 'textarea';
  readonly placeholder: string;
}

export interface PanelCustomConfig extends PanelBaseConfig {
  readonly mode: 'custom';
  readonly actions?: (defaultActions: ReadonlyArray<ReactNode>) => ReadonlyArray<ReactNode>;
  readonly content?: () => ReactNode;
}

export type OutputPanelConfig = PanelTextareaConfig | PanelCustomConfig;

interface InputPanelTextareaConfig extends PanelTextareaConfig {
  readonly disabled?: boolean;
  readonly showClear: boolean;
}

interface InputPanelSpiceEditorConfig extends PanelBaseConfig {
  readonly mode: 'spiceEditor';
  readonly targetIngredientId: string;
}

export type InputPanelConfig = InputPanelTextareaConfig | InputPanelSpiceEditorConfig | PanelCustomConfig;

export type PanelControlConfig =
  | {
      readonly panelType: 'input';
      readonly providerId: string;
      readonly config: InputPanelConfig;
    }
  | {
      readonly panelType: 'output';
      readonly providerId: string;
      readonly config: OutputPanelConfig;
    };

export interface RecipebookItem {
  readonly id: string;
  readonly name: string;
  readonly ingredients: ReadonlyArray<IngredientItem>;
  readonly createdAt: number;
  readonly updatedAt: number;
}

interface BaseSpice<SpiceType extends 'boolean' | 'number' | 'select' | 'string' | 'textarea', ValueType> {
  readonly id: string;
  readonly label: string;
  readonly type: SpiceType;
  readonly value: ValueType;
  readonly description?: string;
  readonly placeholder?: string;
  readonly dependsOn?: ReadonlyArray<{
    readonly spiceId: string;
    readonly value: SpiceValue | ReadonlyArray<SpiceValue>;
  }>;
}

type BooleanSpice = Omit<BaseSpice<'boolean', boolean>, 'placeholder'>;

interface NumberSpice extends BaseSpice<'number', number> {
  readonly max?: number;
  readonly min?: number;
  readonly step?: number;
}

type SelectSpice = Omit<BaseSpice<'select', SpiceValue>, 'placeholder'> & {
  readonly options: ReadonlyArray<{
    readonly label: string;
    readonly value: SpiceValue;
  }>;
};

type StringSpice = BaseSpice<'string' | 'textarea', string>;

export type SpiceDefinition = StringSpice | NumberSpice | BooleanSpice | SelectSpice;

export class IngredientRegistry {
  private ingredients: Map<string, IngredientProps> = new Map();
  private nameToIdMap: Map<string, string> = new Map();
  private categories: ReadonlySet<string> | null = null;
  private sortedArray: ReadonlyArray<IngredientProps> | null = null;
  private batchDepth = 0;
  private isDirty = false;

  public startBatch(): void {
    this.batchDepth++;
  }

  public endBatch(): void {
    this.batchDepth--;
    if (this.batchDepth > 0) {
      return;
    }

    this.batchDepth = 0;
    if (this.isDirty) {
      this.isDirty = false;
      this.invalidate();
    }
  }

  public get(id: string): IngredientProps | undefined {
    return this.ingredients.get(id);
  }

  public getAll(): ReadonlyArray<IngredientProps> {
    if (this.sortedArray) {
      return this.sortedArray;
    }

    this.sortedArray = Array.from(this.ingredients.values()).sort((a, b) => nameCollator.compare(a.name, b.name));

    return this.sortedArray;
  }

  public getByName(name: string): IngredientProps | undefined {
    const id = this.nameToIdMap.get(name);
    if (!id) {
      return undefined;
    }

    return this.ingredients.get(id);
  }

  public filterExisting(ids: ReadonlyArray<string>): Array<string> {
    return ids.filter((id) => this.ingredients.has(id));
  }

  public getAllCategories(): ReadonlySet<string> {
    if (this.categories) {
      return this.categories;
    }

    const categorySet = new Set<string>();
    for (const ingredient of this.ingredients.values()) {
      categorySet.add(ingredient.category);
    }

    this.categories = categorySet;

    return categorySet;
  }

  public register<T>(definition: IngredientDefinition<T>, namespace?: string): string {
    const { run: _run, ...restOfDefinition } = definition;
    const id = getObjectHash(restOfDefinition, namespace);

    const existing = this.ingredients.get(id);
    const isSameIngredient = existing?.name === definition.name;

    if (existing && !isSameIngredient) {
      logger.warn(`IngredientRegistry: ID collision for "${definition.name}" with existing "${existing.name}". Overwriting.`);
      if (this.nameToIdMap.get(existing.name) === id) {
        this.nameToIdMap.delete(existing.name);
      }
    }

    this.ingredients.set(id, { ...definition, id } as IngredientProps);

    if (!isSameIngredient) {
      this.nameToIdMap.set(definition.name, id);
    }

    this.invalidate();

    return id;
  }

  public unregister(ids: ReadonlyArray<string>): void {
    let changed = false;
    for (const id of ids) {
      const ing = this.ingredients.get(id);
      if (!ing) {
        continue;
      }

      if (this.nameToIdMap.get(ing.name) === id) {
        this.nameToIdMap.delete(ing.name);
      }
      this.ingredients.delete(id);
      changed = true;
      logger.info(`Unregistered ingredient: ${id}`);
    }

    if (!changed) {
      return;
    }

    this.invalidate();
  }

  private invalidate(): void {
    if (this.batchDepth > 0) {
      this.isDirty = true;
      return;
    }

    this.categories = null;
    this.sortedArray = null;
    useIngredientStore.getState().refreshRegistry();
  }
}
