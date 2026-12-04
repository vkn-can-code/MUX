import { Theme } from "@/shared/types/theme";

const THEME_KEY = "theme";
/** Set while incognito is on: the app shows the light theme whatever is chosen. */
let incognitoLight = false;

export interface ThemePreferences {
  system: Theme;
  local: Theme | null;
}

export async function getCurrentTheme(): Promise<ThemePreferences> {
  const currentTheme = await window.theme.current();
  const localTheme = localStorage.getItem(THEME_KEY) as Theme | null;

  return {
    system: currentTheme,
    local: localTheme,
  };
}

export async function setTheme(newTheme: Theme) {
  // Incognito keeps the light look; the choice is saved and applies when it ends.
  if (incognitoLight) {
    localStorage.setItem(THEME_KEY, newTheme);
    return;
  }
  switch (newTheme) {
    case "dark":
      await window.theme.dark();
      updateDocumentTheme(true);
      break;
    case "light":
      await window.theme.light();
      updateDocumentTheme(false);
      break;
    case "system": {
      const isDarkMode = await window.theme.system();
      updateDocumentTheme(isDarkMode);
      break;
    }
  }

  localStorage.setItem(THEME_KEY, newTheme);
}

export async function toggleTheme() {
  if (incognitoLight) return;
  const isDarkMode = await window.theme.toggle();
  const newTheme = isDarkMode ? "dark" : "light";

  updateDocumentTheme(isDarkMode);
  localStorage.setItem(THEME_KEY, newTheme);
}

/**
 * Incognito shows the whole app in the light theme, so it's obvious nothing is
 * being saved. The user's own theme choice is kept and comes back when it ends.
 */
export function applyIncognitoTheme(on: boolean) {
  if (on === incognitoLight) return;
  incognitoLight = on;
  document.documentElement.classList.toggle("incognito", on);
  if (on) {
    updateDocumentTheme(false);
    void window.theme.light();
  } else {
    void syncThemeWithLocal();
  }
}

/** Paint dark immediately, then honor a saved light or system choice. */
export function applyStoredThemeClass() {
  if (localStorage.getItem("privacy.incognito") === "1") {
    incognitoLight = true;
    document.documentElement.classList.add("incognito");
    updateDocumentTheme(false);
    return;
  }
  const stored = localStorage.getItem(THEME_KEY);
  const theme: Theme = stored === "light" || stored === "system" ? stored : "dark";
  const isDark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  updateDocumentTheme(isDark);
}

export async function syncThemeWithLocal() {
  if (incognitoLight) {
    updateDocumentTheme(false);
    await window.theme.light();
    return;
  }
  const { local } = await getCurrentTheme();
  if (!local) {
    await setTheme("dark");
    return;
  }

  await setTheme(local);
}

function updateDocumentTheme(isDarkMode: boolean) {
  // A theme change that was already in flight can't undo incognito's light look.
  if (incognitoLight) isDarkMode = false;
  if (!isDarkMode) {
    document.documentElement.classList.remove("dark");
  } else {
    document.documentElement.classList.add("dark");
  }
}
