import './styles.css';

import { cn } from 'cn';
import { StrictMode, useEffect } from 'react';
import { createRoot as createReactRoot } from 'react-dom/client';

import { CookbookPanel } from '../components/cookbook/CookbookPanel';
import { IngredientPanel } from '../components/ingredient/IngredientPanel';
import { KitchenPanel } from '../components/kitchen/KitchenPanel';
import { ErrorBoundary } from '../components/main/ErrorBoundary';
import { LoadingScreen } from '../components/main/LoadingScreen';
import { NotificationPanel } from '../components/main/NotificationPanel';
import { RecipePanel } from '../components/recipe/RecipePanel';
import { SettingPanel } from '../components/setting/SettingPanel';
import { ScrollArea } from '../components/shared/ScrollArea';
import { formatGitHubRepoId, parseGitHubUrl } from '../helpers/extensionHelper';
import { internalIngredients } from '../ingredients';
import { useDragMoveStore } from '../stores/useDragMoveStore';
import { useExtensionStore } from '../stores/useExtensionStore';
import { useTaskStore } from '../stores/useTaskStore';
import { useThemeStore } from '../stores/useThemeStore';
import { isString } from '../utilities/objectUtil';
import { errorHandler, ingredientRegistry, kitchen, taskRegistry } from './container';

import type { JSX } from 'react';
import type { GitHubRepoInfo } from '../helpers/extensionHelper';

export interface BaratieOptions {
  readonly disableIngredients?: boolean;
  readonly defaultExtensions?: string | ReadonlyArray<string>;
}

const Baratie = (): JSX.Element => {
  const isAppReady = useTaskStore((state) => state.isInitialized);
  const theme = useThemeStore((state) => state.id);
  const isDragging = useDragMoveStore((state) => !!state.draggedItemId);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    document.body.classList.toggle('grabbing', isDragging);
    return () => {
      document.body.classList.remove('grabbing');
    };
  }, [isDragging]);

  useEffect(() => {
    if (!isAppReady) {
      return;
    }

    return kitchen.initAutoCook();
  }, [isAppReady]);

  const mainContentClass = cn('main-content-wrapper', isAppReady ? 'opacity-100' : 'opacity-0');

  return (
    <>
      <LoadingScreen />
      <main className={mainContentClass}>
        <ScrollArea className="main-layout-root">
          <section className="section-column md:flex-row">
            <IngredientPanel />
            <RecipePanel />
          </section>

          <section className="section-column">
            <KitchenPanel type="input" />
            <KitchenPanel type="output" />
          </section>
        </ScrollArea>

        <NotificationPanel />
        <CookbookPanel />
        <SettingPanel />
      </main>
    </>
  );
};

export const createRoot = (element: HTMLElement | null, options: Readonly<BaratieOptions> = {}): void => {
  errorHandler.assert(element, 'Could not find the root element to mount the application.', 'Baratie Mount');

  const { disableIngredients, defaultExtensions } = options;

  if (!disableIngredients) {
    taskRegistry.register({
      type: 'preInit',
      message: 'Stocking rare ingredients...',
      handler: () => {
        try {
          ingredientRegistry.startBatch();
          for (const definition of internalIngredients) {
            ingredientRegistry.register(definition, 'baratie');
          }
        } finally {
          ingredientRegistry.endBatch();
        }
      },
    });
  }

  if (defaultExtensions) {
    taskRegistry.register({
      type: 'postInit',
      message: 'Gathering exotic provisions...',
      isConcurrent: true,
      handler: async () => {
        const { refresh, extensions } = useExtensionStore.getState();
        const { setLoadingMessage } = useTaskStore.getState();
        const rawExtensions = Array.isArray(defaultExtensions) ? defaultExtensions : [defaultExtensions];
        const seenIds = new Set(extensions.map((ext) => ext.id));
        const targets: Array<{ readonly id: string; readonly repoInfo: GitHubRepoInfo }> = [];

        for (const raw of rawExtensions) {
          if (!isString(raw)) {
            continue;
          }
          const repoInfo = parseGitHubUrl(raw);
          if (!repoInfo) {
            continue;
          }
          const id = formatGitHubRepoId(repoInfo);
          if (seenIds.has(id)) {
            continue;
          }
          seenIds.add(id);
          targets.push({ id, repoInfo });
        }

        const totalExtensions = targets.length;
        if (totalExtensions === 0) {
          return;
        }

        const progressMap = new Array<number>(totalExtensions).fill(0);
        let totalProgress = 0;

        const updateProgress = (index: number, p: number): void => {
          totalProgress += p - progressMap[index];
          progressMap[index] = p;
          const percent = Math.min(100, Math.round((totalProgress / totalExtensions) * 100));
          setLoadingMessage(`Gathering exotic provisions... ${percent}%`);
        };

        await Promise.all(
          targets.map(async (target, index) => {
            await refresh(target.id, {
              force: true,
              context: 'add',
              repoInfo: target.repoInfo,
              onProgress: (p) => updateProgress(index, p),
            });
            updateProgress(index, 1);
          }),
        );
      },
    });
  }

  taskRegistry.init();

  const root = createReactRoot(element);
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <Baratie />
      </ErrorBoundary>
    </StrictMode>,
  );
};
