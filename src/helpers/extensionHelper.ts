import { array, intersect, nonEmpty, number, object, optional, pipe, record, safeParse, string, union } from 'valibot';

import { ingredientRegistry, logger } from '../app/container';
import { hasOwnKeys, isArrayEqual, isObjectLike, shallowEqual } from '../utilities/objectUtil';

import type { InferInput } from 'valibot';
import type { IngredientDefinition } from '../core/IngredientRegistry';

export interface GitHubRepoInfo {
  readonly owner: string;
  readonly repo: string;
  readonly ref: string;
}

export interface LoadExtensionOptions {
  readonly repoInfo?: GitHubRepoInfo;
  readonly previousIngredients?: ReadonlyArray<string>;
  readonly onProgress?: (progress: number) => void;
}

const EXTENSION_CACHE_MS = 86_400_000;
const GH_URL_SHORTHAND_REGEX =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:(?:\/tree\/|@|#)([\w.-]+))?\/?$|^([\w.-]+)\/([\w.-]+)(?:(?:@|#)([\w.-]+))?$/;

const NonEmptyString = pipe(string(), nonEmpty());

const ManifestModuleSchema = object({
  name: NonEmptyString,
  category: NonEmptyString,
  description: NonEmptyString,
  entry: NonEmptyString,
});

export type ManifestModule = InferInput<typeof ManifestModuleSchema>;

const EntrySchema = union([NonEmptyString, pipe(array(NonEmptyString), nonEmpty()), pipe(array(ManifestModuleSchema), nonEmpty())]);

export const ExtensionManifestSchema = object({
  name: NonEmptyString,
  entry: EntrySchema,
});

export type ExtensionManifest = InferInput<typeof ExtensionManifestSchema>;

const BaseExtensionSchema = object({
  id: NonEmptyString,
  name: NonEmptyString,
  entry: optional(EntrySchema),
});

type BaseExtension = InferInput<typeof BaseExtensionSchema>;

export const StorableExtensionSchema = intersect([
  BaseExtensionSchema,
  object({
    fetchedAt: number(),
    scripts: record(string(), NonEmptyString),
  }),
]);

export type StorableExtension = InferInput<typeof StorableExtensionSchema>;

type StoredExtensionData = Pick<StorableExtension, 'fetchedAt' | 'scripts'>;

export type Extension = BaseExtension &
  Partial<StoredExtensionData> & {
    readonly status: 'loading' | 'loaded' | 'error' | 'partial' | 'awaiting';
    readonly errors?: ReadonlyArray<string>;
    readonly ingredients?: ReadonlyArray<string>;
    readonly manifest?: ExtensionManifest;
  };

export type ExtensionLoadResult = Pick<Extension, 'status' | 'errors' | 'ingredients' | 'scripts' | 'fetchedAt'>;

export const isModuleEntry = (entry: Extension['entry']): entry is Array<ManifestModule> =>
  Array.isArray(entry) && entry.length > 0 && isObjectLike(entry[0]);

const executeScript = (scriptContent: string, api: typeof window.Baratie): void => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('Baratie', scriptContent)(api);
  } catch (error) {
    throw new Error(`Execution failed: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const fetchProvider = async (repoInfo: GitHubRepoInfo, path: string): Promise<Response> => {
  const repo = `${repoInfo.owner}/${repoInfo.repo}`;
  const ref = `${repoInfo.ref}/${path}`;
  const primaryUrl = `https://raw.githubusercontent.com/${repo}/${ref}?t=${Date.now()}`;

  try {
    logger.debug(`Fetching from primary provider: ${primaryUrl}`);
    const response = await fetch(primaryUrl, { cache: 'reload' });

    if (response.ok) {
      return response;
    }

    logger.warn(`Primary provider fetch failed with status ${response.status}. Trying mirror.`);
  } catch (error) {
    logger.warn('Primary provider fetch failed with an error. Trying mirror.', error);
  }

  const fallbackUrl = `https://cdn.jsdelivr.net/gh/${repo}@${ref}?t=${Date.now()}`;
  logger.debug(`Fetching from mirror provider: ${fallbackUrl}`);

  return fetch(fallbackUrl, { cache: 'reload' });
};

export const isCacheValid = (fetchedAt?: number): boolean => {
  if (typeof fetchedAt !== 'number') return false;

  return Date.now() - fetchedAt < EXTENSION_CACHE_MS;
};

export const parseGitHubUrl = (url: string): GitHubRepoInfo | null => {
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return null;

  const match = trimmedUrl.match(GH_URL_SHORTHAND_REGEX);
  if (!match) return null;

  const owner = match[1] || match[4];
  const repo = match[2] || match[5];
  const ref = match[3] || match[6] || 'latest';

  if (match[4] && match[4].includes('.')) return null;
  return { owner, repo, ref };
};

export const formatGitHubRepoId = (repoInfo: GitHubRepoInfo): string => `${repoInfo.owner}/${repoInfo.repo}@${repoInfo.ref}`;

export const fetchAndValidateManifest = async (repoInfo: GitHubRepoInfo): Promise<ExtensionManifest> => {
  const response = await fetchProvider(repoInfo, 'manifest.json');
  if (!response.ok) {
    throw new Error('Could not fetch manifest');
  }

  const manifestJson: unknown = await response.json();
  const validationResult = safeParse(ExtensionManifestSchema, manifestJson);
  if (!validationResult.success) {
    throw new Error(`Invalid manifest file: ${validationResult.issues[0].message}`);
  }
  return validationResult.output;
};

export const loadAndExecuteExtension = async (
  extension: Readonly<Extension>,
  isStillInstalled: () => boolean,
  options: LoadExtensionOptions = {},
): Promise<ExtensionLoadResult | null> => {
  const { id, name, entry, scripts: cachedScripts } = extension;
  const { previousIngredients, onProgress } = options;

  let rawEntryPoints: ReadonlyArray<string>;
  if (Array.isArray(entry)) {
    rawEntryPoints = isModuleEntry(entry) ? entry.map((m) => m.entry) : (entry as ReadonlyArray<string>);
  } else if (entry) {
    rawEntryPoints = [entry];
  } else {
    rawEntryPoints = Object.keys(cachedScripts ?? {});
  }

  const entryPoints: Array<string> = [];
  const seenEntries = new Set<string>();
  for (const ep of rawEntryPoints) {
    const trimmed = ep.trim();
    if (trimmed && !seenEntries.has(trimmed)) {
      seenEntries.add(trimmed);
      entryPoints.push(trimmed);
    }
  }

  if (entryPoints.length === 0) {
    return { status: 'error', errors: ['Extension is missing entry point(s) in its manifest or cache.'] };
  }

  const scriptsToFetch = entryPoints.filter((ep) => !cachedScripts?.[ep]);
  const repoInfo = options.repoInfo ?? parseGitHubUrl(id);
  if (scriptsToFetch.length > 0 && !repoInfo) {
    return { status: 'error', errors: ['Invalid GitHub URL format.'] };
  }

  const newlyRegisteredKeys: Array<string> = [];
  const errorLogs: Array<string> = [];
  const fetchedScripts: Record<string, string> = {};
  const fetchErrors = new Map<string, string>();
  let successCount = 0;

  const registerIngredient = <T>(definition: IngredientDefinition<T>, _namespace?: string): string => {
    const registeredId = ingredientRegistry.register(definition, id);
    newlyRegisteredKeys.push(registeredId);
    return registeredId;
  };

  const customBaratieApi = {
    ...window.Baratie,
    ingredient: new Proxy(window.Baratie.ingredient, {
      get(target, prop) {
        if (prop === 'register') {
          return registerIngredient;
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }),
  };

  let completedSteps = 0;
  const totalSteps = scriptsToFetch.length + entryPoints.length;

  const incrementProgress = (): void => {
    completedSteps++;
    onProgress?.(totalSteps > 0 ? completedSteps / totalSteps : 1);
  };

  if (scriptsToFetch.length > 0 && repoInfo) {
    await Promise.all(
      scriptsToFetch.map(async (entryPoint) => {
        try {
          const response = await fetchProvider(repoInfo, entryPoint);

          if (!response.ok) {
            throw new Error(`Fetch failed: ${response.statusText || response.status}`);
          }

          fetchedScripts[entryPoint] = await response.text();
        } catch (error) {
          fetchErrors.set(entryPoint, error instanceof Error ? error.message : String(error));
          logger.warn(`Failed to fetch script '${entryPoint}':`, error);
        } finally {
          incrementProgress();
        }
      }),
    );

    if (!isStillInstalled()) {
      logger.info(`Extension '${name || id}' was removed during load. Aborting update.`);
      return null;
    }
  }

  try {
    ingredientRegistry.startBatch();
    for (const entryPoint of entryPoints) {
      try {
        const scriptContent = cachedScripts?.[entryPoint] || fetchedScripts[entryPoint];

        if (!scriptContent) {
          throw new Error(fetchErrors.get(entryPoint) ?? 'Script content not found after fetch.');
        }

        executeScript(scriptContent, customBaratieApi);
        successCount++;
      } catch (error) {
        errorLogs.push(`Error in '${entryPoint}': ${error instanceof Error ? error.message : String(error)}`);
      }

      incrementProgress();
    }

    if (previousIngredients && previousIngredients.length > 0) {
      const newlyRegisteredSet = new Set(newlyRegisteredKeys);
      const staleIngredients = previousIngredients.filter((key) => !newlyRegisteredSet.has(key));
      if (staleIngredients.length > 0) {
        ingredientRegistry.unregister(staleIngredients);
      }
    }
  } finally {
    ingredientRegistry.endBatch();
  }

  const hasFetchedScripts = hasOwnKeys(fetchedScripts);
  const shouldStampFetchedAt = hasFetchedScripts || extension.fetchedAt === undefined;
  let finalStatus: Extension['status'] = 'error';
  if (successCount > 0) {
    finalStatus = errorLogs.length > 0 ? 'partial' : 'loaded';
  }

  const nameForLog = name || id;

  if (finalStatus === 'loaded') {
    logger.info(`Extension '${nameForLog}' loaded successfully with ${newlyRegisteredKeys.length} ingredient(s).`);
  } else if (finalStatus === 'partial') {
    logger.warn(`Extension '${nameForLog}' partially loaded with ${errorLogs.length} error(s).`, errorLogs);
  } else {
    logger.error(`Extension '${nameForLog}' failed to load with ${errorLogs.length} error(s).`, errorLogs);
  }

  return {
    status: finalStatus,
    errors: errorLogs,
    ingredients: newlyRegisteredKeys,
    ...(hasFetchedScripts && { scripts: { ...cachedScripts, ...fetchedScripts } }),
    ...((finalStatus === 'loaded' || finalStatus === 'partial') && shouldStampFetchedAt && { fetchedAt: Date.now() }),
  };
};

const areEntriesEqual = (a: Extension['entry'], b: Extension['entry']): boolean => {
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
  return isArrayEqual(a as ReadonlyArray<string | ManifestModule>, b as ReadonlyArray<string | ManifestModule>, (i1, i2) =>
    typeof i1 === 'string' || typeof i2 === 'string' ? i1 === i2 : shallowEqual(i1, i2),
  );
};

export const shallowExtensionStorable = (a: ReadonlyArray<StorableExtension>, b: ReadonlyArray<StorableExtension>): boolean => {
  return isArrayEqual(a, b, (extA, extB) => {
    return (
      extA.id === extB.id &&
      extA.name === extB.name &&
      extA.fetchedAt === extB.fetchedAt &&
      shallowEqual(extA.scripts, extB.scripts) &&
      areEntriesEqual(extA.entry, extB.entry)
    );
  });
};
