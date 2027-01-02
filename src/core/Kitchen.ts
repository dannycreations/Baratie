import { KEY_REPEAT_STEP } from '../app/constants';
import { errorHandler, ingredientRegistry, logger } from '../app/container';
import { useKitchenStore } from '../stores/useKitchenStore';
import { useRecipeStore } from '../stores/useRecipeStore';
import { hasOwnKeys, isObjectLike } from '../utilities/objectUtil';
import { AppError } from './ErrorHandler';
import { InputType } from './InputType';

import type {
  IngredientContext,
  IngredientDefinition,
  IngredientItem,
  InputPanelConfig,
  OutputPanelConfig,
  PanelControlConfig,
} from './IngredientRegistry';

export type CookingStatusType = 'idle' | 'error' | 'success' | 'warning';

interface RecipeLoopState {
  cookedData: InputType;
  globalError: boolean;
  hasWarnings: boolean;
  lastInputConfig: InputPanelConfig | null;
  lastInputPanelId: string | null;
  lastOutputConfig: OutputPanelConfig | null;
  localStatuses: Record<string, CookingStatusType>;
  localWarnings: Record<string, string | null>;
}

interface IngredientRunResult {
  readonly nextData: InputType;
  readonly status: CookingStatusType;
  readonly panelInstruction?: PanelControlConfig;
  readonly warningMessage?: string | null;
}

const isPromiseLike = (value: unknown): value is PromiseLike<InputType> => isObjectLike(value) && typeof value.then === 'function';

export class Kitchen {
  private isCooking = false;
  private hasPendingCook = false;
  private timeoutId: number | null = null;
  private intervalMs = 0;

  public initAutoCook(): () => void {
    const cookIfEnabled = (): void => {
      if (!useKitchenStore.getState().isAutoCookEnabled) {
        return;
      }

      this.cook();
    };

    let prevInput = useKitchenStore.getState().inputData;
    let prevBatching = useKitchenStore.getState().isBatchingUpdates;
    const unsubscribeKitchen = useKitchenStore.subscribe((state) => {
      if (state.inputData === prevInput && state.isBatchingUpdates === prevBatching) {
        return;
      }
      prevInput = state.inputData;
      prevBatching = state.isBatchingUpdates;
      cookIfEnabled();
    });

    let prevIngredients = useRecipeStore.getState().ingredients;
    let prevPaused = useRecipeStore.getState().pausedIngredientIds;
    const unsubscribeRecipe = useRecipeStore.subscribe((state) => {
      if (state.ingredients === prevIngredients && state.pausedIngredientIds === prevPaused) {
        return;
      }
      prevIngredients = state.ingredients;
      prevPaused = state.pausedIngredientIds;
      cookIfEnabled();
    });

    if (useKitchenStore.getState().isAutoCookEnabled) {
      cookIfEnabled();
    }

    return () => {
      unsubscribeKitchen();
      unsubscribeRecipe();
    };
  }

  public async cook(): Promise<void> {
    const kitchenState = useKitchenStore.getState();
    if (kitchenState.isBatchingUpdates) {
      return;
    }
    if (this.isCooking) {
      logger.info('Cook request queued; another cook is in progress.');
      this.hasPendingCook = true;
      return;
    }

    const recipe = useRecipeStore.getState().ingredients;
    const inputData = kitchenState.inputData;

    if (recipe.length === 0) {
      if (this.intervalMs > 0) {
        this.setCookingInterval(0);
      }

      const hasStaleState =
        kitchenState.inputPanelConfig !== null ||
        kitchenState.inputPanelId !== null ||
        kitchenState.outputPanelConfig !== null ||
        hasOwnKeys(kitchenState.ingredientStatuses) ||
        hasOwnKeys(kitchenState.ingredientWarnings);

      if (hasStaleState) {
        useKitchenStore.setState({
          ingredientStatuses: {},
          ingredientWarnings: {},
          inputPanelConfig: null,
          inputPanelId: null,
          outputData: inputData,
          outputPanelConfig: null,
        });
      } else if (kitchenState.outputData !== inputData) {
        useKitchenStore.setState({ outputData: inputData });
      }
      return;
    }

    this.isCooking = true;
    this.hasPendingCook = false;
    logger.info('Starting cook.');

    try {
      this.clearScheduledCook();

      const loop = await this.executeRecipeLoop(recipe, inputData);

      logger.info(`Cook finished with globalError=${loop.globalError}, hasWarnings=${loop.hasWarnings}.`);
      useKitchenStore.setState({
        ingredientStatuses: loop.localStatuses,
        ingredientWarnings: loop.localWarnings,
        inputPanelConfig: loop.lastInputConfig,
        inputPanelId: loop.lastInputPanelId,
        outputData: loop.cookedData.cast('string').value,
        outputPanelConfig: loop.lastOutputConfig,
      });

      if (this.intervalMs > 0 && !recipe.some((ing) => ing.name === KEY_REPEAT_STEP)) {
        this.setCookingInterval(0);
      }
    } catch (error) {
      logger.error('Error during automatic cook execution:', error);
    } finally {
      this.isCooking = false;
      if (this.hasPendingCook) {
        this.hasPendingCook = false;
        void this.cook();
      } else {
        this.scheduleNextCook();
      }
    }
  }

  public setCookingInterval(ms: number): void {
    const newMs = Math.max(0, ms);
    if (newMs === this.intervalMs) {
      return;
    }

    this.intervalMs = newMs;
    logger.info(`Cooking interval set to ${this.intervalMs}ms.`);

    if (!this.isCooking) {
      this.scheduleNextCook();
    }
  }

  public toggleAutoCook(): void {
    const kitchenStore = useKitchenStore.getState();
    const wasEnabled = kitchenStore.isAutoCookEnabled;
    kitchenStore.toggleAutoCookState();

    if (wasEnabled) {
      this.clearScheduledCook('Auto-cook disabled, pending scheduled cook cancelled.');
      this.hasPendingCook = false;
      return;
    }

    this.cook();
  }

  public async executeSubRecipe(recipe: ReadonlyArray<IngredientItem>, initialInput: string, context?: Partial<IngredientContext>): Promise<string> {
    let cookedData: InputType = new InputType(initialInput);

    for (let index = 0; index < recipe.length; index++) {
      const ingredient = recipe[index];
      const definition = ingredientRegistry.get(ingredient.ingredientId);
      errorHandler.assert(definition, `Definition for '${ingredient.name}' not found during sub-recipe execution.`);

      const providedCtx = context ? { ...context, currentIndex: index, ingredient, initialInput, recipe } : undefined;
      const rawRes = this.runIngredient(ingredient, definition, cookedData, recipe, index, initialInput, providedCtx);
      const res = rawRes instanceof Promise ? await rawRes : rawRes;

      if (res.status === 'error') {
        throw new AppError(res.nextData.cast('string').value, 'Sub-recipe Execution');
      }

      cookedData = res.nextData;
    }
    return cookedData.cast('string').value;
  }

  private updateLoopStateFromResult(state: RecipeLoopState, res: IngredientRunResult, id: string): void {
    const { nextData, status, warningMessage, panelInstruction } = res;

    state.cookedData = nextData;
    state.localStatuses[id] = status;

    if (warningMessage) {
      state.localWarnings[id] = warningMessage;
    }

    if (status === 'error') {
      state.globalError = true;
    }

    if (status === 'warning') {
      state.hasWarnings = true;
    }

    if (!panelInstruction) {
      return;
    }

    if (panelInstruction.panelType === 'output') {
      state.lastOutputConfig = panelInstruction.config;
      return;
    }

    state.lastInputConfig = panelInstruction.config;
    state.lastInputPanelId = panelInstruction.config.mode === 'spiceEditor' ? panelInstruction.config.targetIngredientId : null;
  }

  private createInitialLoopState(init: string): RecipeLoopState {
    return {
      cookedData: new InputType(init),
      globalError: false,
      hasWarnings: false,
      lastInputConfig: null,
      lastInputPanelId: null,
      lastOutputConfig: null,
      localStatuses: {},
      localWarnings: {},
    };
  }

  private async executeRecipeLoop(recipe: ReadonlyArray<IngredientItem>, init: string): Promise<RecipeLoopState> {
    const state = this.createInitialLoopState(init);
    const pausedIds = useRecipeStore.getState().pausedIngredientIds;
    const len = recipe.length;

    for (let i = 0; i < len; i++) {
      const ing = recipe[i];
      if (pausedIds.has(ing.id)) {
        state.localStatuses[ing.id] = 'idle';
        continue;
      }

      const def = ingredientRegistry.get(ing.ingredientId);
      if (!def) {
        const msg = `Ingredient '${ing.name}' is misconfigured.`;
        state.cookedData = new InputType(`Error: ${msg}`);
        state.localStatuses[ing.id] = 'error';
        state.globalError = true;
        break;
      }

      const rawRes = this.runIngredient(ing, def, state.cookedData, recipe, i, init);
      const res = rawRes instanceof Promise ? await rawRes : rawRes;
      this.updateLoopStateFromResult(state, res, ing.id);

      if (state.globalError) {
        break;
      }
    }
    return state;
  }

  private toIngredientRunResult(defName: string, data: InputType, result: unknown): IngredientRunResult {
    if (!(result instanceof InputType)) {
      throw new Error(`Ingredient '${defName}' returned an invalid result type.`);
    }

    if (result.warningMessage !== undefined) {
      return {
        nextData: data,
        status: 'warning',
        warningMessage: result.warningMessage,
      };
    }

    return {
      status: 'success',
      nextData: result,
      panelInstruction: result.panelControl,
    };
  }

  private toErrorRunResult(error: unknown): IngredientRunResult {
    const msg = error instanceof Error ? error.message : String(error);
    return { nextData: new InputType(`Error: ${msg}`), status: 'error' };
  }

  private runIngredient(
    ing: IngredientItem,
    def: IngredientDefinition,
    data: InputType,
    recipe: ReadonlyArray<IngredientItem>,
    idx: number,
    init: string,
    providedCtx?: IngredientContext,
  ): IngredientRunResult | Promise<IngredientRunResult> {
    const ctx = providedCtx ?? { currentIndex: idx, ingredient: ing, initialInput: init, recipe };
    try {
      const result = def.run(data, ing.spices, ctx);

      if (result instanceof InputType) {
        return this.toIngredientRunResult(def.name, data, result);
      }

      if (isPromiseLike(result)) {
        return Promise.resolve(result)
          .then((resolved) => this.toIngredientRunResult(def.name, data, resolved))
          .catch((error) => this.toErrorRunResult(error));
      }

      return {
        nextData: new InputType(`Error: Ingredient '${def.name}' returned an invalid result type.`),
        status: 'error',
      };
    } catch (error) {
      return this.toErrorRunResult(error);
    }
  }

  private clearScheduledCook(logMessage?: string): void {
    if (this.timeoutId === null) return;

    clearTimeout(this.timeoutId);
    this.timeoutId = null;

    if (logMessage) {
      logger.info(logMessage);
    }
  }

  private scheduleNextCook(): void {
    this.clearScheduledCook();

    if (this.intervalMs <= 0) return;
    if (!useKitchenStore.getState().isAutoCookEnabled) return;

    this.timeoutId = window.setTimeout(() => this.cook(), this.intervalMs);

    logger.info(`Next cook scheduled in ${this.intervalMs}ms.`);
  }
}
