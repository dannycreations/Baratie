import { safeParse } from 'valibot';
import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { STORAGE_EXTENSIONS } from '../app/constants';
import { ingredientRegistry, logger, storage } from '../app/container';
import {
  fetchAndValidateManifest,
  formatGitHubRepoId,
  isCacheValid,
  isModuleEntry,
  loadAndExecuteExtension,
  parseGitHubUrl,
  shallowExtensionStorable,
  StorableExtensionSchema,
} from '../helpers/extensionHelper';
import { hasOwnKeys, isObjectLike, isString } from '../utilities/objectUtil';
import { createListHandlers, persistStore } from '../utilities/storeUtil';
import { useModalStore } from './useModalStore';
import { useNotificationStore } from './useNotificationStore';

import type { Extension, GitHubRepoInfo, ManifestModule, StorableExtension } from '../helpers/extensionHelper';

export interface ExtensionState {
  readonly extensions: ReadonlyArray<Extension>;
  readonly add: (url: string, options?: Readonly<{ force?: boolean; onProgress?: (percentage: number) => void }>) => Promise<void>;
  readonly cancelPendingInstall: () => void;
  readonly init: () => Promise<void>;
  readonly installSelectedModules: (id: string, selectedModules: ReadonlyArray<ManifestModule>) => Promise<void>;
  readonly refresh: (
    id: string,
    options?: Readonly<{
      force?: boolean;
      context?: 'add' | 'refresh';
      repoInfo?: GitHubRepoInfo;
      onProgress?: (percentage: number) => void;
    }>,
  ) => Promise<void>;
  readonly remove: (id: string) => void;
  readonly upsert: (extension: Readonly<Partial<Extension> & { id: string }>) => void;
}

export const useExtensionStore = create<ExtensionState>()(
  subscribeWithSelector((set, get) => {
    const handlers = createListHandlers<ExtensionState, 'extensions', 'id', Extension>(set, 'extensions', 'id');
    const isStillInstalled = (id: string): boolean => get().extensions.some((ext) => ext.id === id);

    return {
      extensions: [],

      add: async (url, options) => {
        const { show } = useNotificationStore.getState();
        const repoInfo = parseGitHubUrl(url);

        if (!repoInfo) {
          show('Invalid GitHub URL. Use `owner/repo`, `owner/repo@branch`, or a full GitHub URL.', 'error', 'Add Extension Error');
          return;
        }

        const { extensions, refresh } = get();
        const id = formatGitHubRepoId(repoInfo);
        const existing = extensions.find((ext) => ext.id === id);

        if (existing && isCacheValid(existing.fetchedAt) && !options?.force) {
          show('This extension is already installed and up-to-date.', 'info', 'Add Extension');
          return;
        }

        await refresh(id, { ...options, context: 'add', repoInfo });
      },

      cancelPendingInstall: () => {
        const pendingExtension = get().extensions.find((e) => e.status === 'awaiting');

        if (!pendingExtension) {
          logger.warn('Attempted to cancel non-existent pending extension.');
          return;
        }

        if (pendingExtension.ingredients && pendingExtension.ingredients.length > 0) {
          ingredientRegistry.unregister(pendingExtension.ingredients);
        }

        const displayName = pendingExtension.name || pendingExtension.id;
        logger.info(`Installation cancelled for extension '${displayName}'. Removing from store.`);
        handlers.remove(pendingExtension.id);
      },

      init: async () => {
        const rawExtensions = storage.get<Array<unknown>>(STORAGE_EXTENSIONS, 'Extensions') || [];
        const extensions: Array<Extension> = [];
        let hadCorruption = false;

        for (const rawExt of rawExtensions) {
          const { success, output } = safeParse(StorableExtensionSchema, rawExt);
          if (success) {
            extensions.push({ ...output, status: 'loading' });
            continue;
          }

          hadCorruption = true;

          if (!isObjectLike(rawExt) || !isString(rawExt.id)) {
            continue;
          }

          const id = rawExt.id;
          const name = isString(rawExt.name) ? rawExt.name : id;

          extensions.push({
            id,
            name,
            status: 'error',
            errors: ['Corrupted data in storage. Please refresh the extension.'],
          });
        }

        if (hadCorruption) {
          logger.warn('Corrupted extension data in storage; some extensions may be marked as errored.');
        }

        handlers.setAll(extensions);

        const loadTasks: Array<Promise<void>> = [];
        for (const ext of extensions) {
          if (ext.status === 'error') {
            continue;
          }

          const loading = isCacheValid(ext.fetchedAt)
            ? loadAndExecuteExtension(ext, () => isStillInstalled(ext.id)).then((result) => {
                if (result) {
                  handlers.upsert({ id: ext.id, ...result });
                }
              })
            : get().refresh(ext.id, { force: true });

          loadTasks.push(
            loading.catch((err) => {
              logger.error('Error during extension init:', err);
            }),
          );
        }

        await Promise.all(loadTasks);
      },

      installSelectedModules: async (id, selectedModules) => {
        const extension = get().extensions.find((ext) => ext.id === id);

        if (!extension) {
          logger.error(`Attempted to install modules for a non-existent extension: ${id}`);
          return;
        }

        const updatedExtension: Extension = { ...extension, status: 'loading', entry: [...selectedModules] };
        handlers.upsert(updatedExtension);

        const result = await loadAndExecuteExtension(updatedExtension, () => isStillInstalled(id), {
          previousIngredients: extension.ingredients,
        });
        if (result) {
          handlers.upsert({ id, ...result });
        }
      },

      refresh: async (id, options) => {
        const storeExtension = get().extensions.find((ext) => ext.id === id);
        const isNew = !storeExtension;
        const isRefreshing = options?.context === 'refresh' || (options?.context === 'add' && !isNew);
        const stillInstalled = (): boolean => isStillInstalled(id);

        logger.info(`${isRefreshing ? 'Refreshing' : 'Fetching'} extension: ${storeExtension?.name || id}`);

        handlers.upsert({ id, status: 'loading', name: isNew ? 'Fetching...' : storeExtension.name, fetchedAt: undefined });

        const repoInfo = options?.repoInfo ?? parseGitHubUrl(id);
        if (!repoInfo) {
          handlers.upsert({ id, status: 'error', errors: ['Invalid GitHub URL format.'], name: storeExtension?.name || 'Error' });
          return;
        }

        try {
          const manifest = await fetchAndValidateManifest(repoInfo);

          if (!stillInstalled()) {
            return;
          }

          const isModuleBased = isModuleEntry(manifest.entry);

          if (isModuleBased && !options?.force) {
            handlers.upsert({ id, name: manifest.name, status: 'awaiting', manifest, scripts: {} });
            if (useModalStore.getState().currentModal?.type !== 'extension') {
              useModalStore.getState().openModal({
                type: 'extension',
                props: { id, manifest },
              });
            }
            return;
          }

          const entryToUse = isModuleBased && storeExtension?.entry ? storeExtension.entry : manifest.entry;
          const extToLoad: Extension = {
            id,
            name: isNew ? 'Fetching...' : storeExtension.name,
            status: 'loading',
            manifest,
            entry: entryToUse,
            scripts: {},
            ...(storeExtension?.ingredients !== undefined && { ingredients: storeExtension.ingredients }),
          };

          const result = await loadAndExecuteExtension(extToLoad, stillInstalled, {
            repoInfo,
            previousIngredients: storeExtension?.ingredients,
            onProgress: options?.onProgress,
          });

          if (!result) {
            return;
          }

          const displayName = result.status === 'error' ? storeExtension?.name || 'Error' : manifest.name;
          handlers.upsert({
            id,
            ...result,
            manifest,
            entry: entryToUse,
            scripts: result.scripts ?? {},
            name: displayName,
          });
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (stillInstalled()) {
            handlers.upsert({ id, status: 'error', errors: [errorMessage], name: storeExtension?.name || 'Error' });
          }
          logger.error(`Error refreshing extension ${id}:`, error);
        }
      },

      remove: (id) => {
        const { show } = useNotificationStore.getState();
        const extension = get().extensions.find((ext) => ext.id === id);

        if (!extension) {
          logger.warn(`Attempted to remove non-existent extension with id: ${id}`);
          return;
        }

        const displayName = extension.name || id;
        const ingredientsToRemove = extension.ingredients || [];

        if (ingredientsToRemove.length > 0) {
          ingredientRegistry.unregister(ingredientsToRemove);
        }

        handlers.remove(id);
        show(`Extension '${displayName}' has been successfully uninstalled.`, 'success', 'Extension Manager');
      },

      upsert: handlers.upsert,
    };
  }),
);

persistStore(useExtensionStore, {
  key: STORAGE_EXTENSIONS,
  context: 'Extensions',
  pick: (state): ReadonlyArray<StorableExtension> => {
    const result: Array<StorableExtension> = [];
    for (const ext of state.extensions) {
      if (
        (ext.status === 'loaded' || ext.status === 'partial') &&
        ext.name &&
        typeof ext.fetchedAt === 'number' &&
        ext.scripts &&
        hasOwnKeys(ext.scripts)
      ) {
        result.push({
          id: ext.id,
          name: ext.name,
          ...(ext.entry !== undefined && { entry: ext.entry }),
          scripts: ext.scripts,
          fetchedAt: ext.fetchedAt,
        });
      }
    }
    return result;
  },
  equalityFn: shallowExtensionStorable,
});
