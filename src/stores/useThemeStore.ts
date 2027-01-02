import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { STORAGE_THEME, THEME_VARIANT } from '../app/constants';
import { storage } from '../app/container';
import { isObjectLike } from '../utilities/objectUtil';
import { persistStore } from '../utilities/storeUtil';

export type ThemeId = (typeof THEME_VARIANT)[number]['id'];

interface ThemeState {
  readonly id: ThemeId;
  readonly setTheme: (id: ThemeId) => void;
}

const DEFAULT_THEME_ID = THEME_VARIANT[0].id;

const getInitialThemeId = (): ThemeId => {
  const stored = storage.get<unknown>(STORAGE_THEME, 'Theme');
  const candidate = isObjectLike(stored) ? stored.id : stored;
  const themeConfig = THEME_VARIANT.find((theme) => theme.id === candidate);
  return themeConfig ? themeConfig.id : DEFAULT_THEME_ID;
};

const applyThemeColorMeta = (id: ThemeId): void => {
  if (typeof document === 'undefined') {
    return;
  }
  const themeConfig = THEME_VARIANT.find((t) => t.id === id);
  const themeColorMeta = themeConfig ? document.getElementById('theme-color-meta') : null;
  if (themeConfig && themeColorMeta) {
    themeColorMeta.setAttribute('content', themeConfig.color);
  }
};

export const useThemeStore = create<ThemeState>()(
  subscribeWithSelector((set) => {
    const id = getInitialThemeId();

    return {
      id,

      setTheme: (newId) => {
        applyThemeColorMeta(newId);
        set({ id: newId });
      },
    };
  }),
);

persistStore(useThemeStore, {
  key: STORAGE_THEME,
  context: 'Theme Preference',
  pick: (state) => ({ id: state.id }),
  onHydrate: (state) => {
    applyThemeColorMeta(state.id);
  },
});
