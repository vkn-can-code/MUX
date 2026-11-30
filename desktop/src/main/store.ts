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
