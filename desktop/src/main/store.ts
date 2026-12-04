import { app } from "electron";
import Store from "electron-store";
import path from "node:path";

/**
 * The app was renamed Openanime -> MUX. Electron names the data folder after the
 * product name, so without this every existing user would start with an empty app
 * (no history, settings, downloads list, AniList login). Keep the original folder.
 *
 * Done here, right before the store opens its file: this is the first code that
 * touches the data folder, and it doesn't depend on import order elsewhere.
 */
app.setPath("userData", path.join(app.getPath("appData"), "Openanime"));
// Development only: MUX_DEV_USER_DATA gives the dev app its own data folder, so it
// can run next to an installed MUX without sharing its data or single-instance lock.
if (!app.isPackaged && process.env.MUX_DEV_USER_DATA) {
  app.setPath("userData", process.env.MUX_DEV_USER_DATA);
}

interface AppStoreSchema {
  "anilist.accessToken"?: string;
  "privacy.incognito"?: boolean;
  "stream.provider"?:
    | "hianime"
    | "allanime"
    | "anidb"
    | "animepahe"
    | "animeparadise"
    | "reanime"
    | "senshi";
}

type StoreApi = {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  delete: (key: string) => void;
};

export const appStore: StoreApi = new Store<AppStoreSchema>({
  name: "openanime",
}) as unknown as StoreApi;
