import { exposeAniListContext } from "./anilist/anilist-context";
import { exposeAppContext } from "./app/app-context";
import { exposeDownloadContext } from "./download/download-context";
import { exposeExternalContext } from "./external/external-context";
import { exposeMalContext } from "./mal/mal-context";
import { exposeNotificationsContext } from "./notifications/notifications-context";
import { exposePrivacyContext } from "./privacy/privacy-context";
import { exposeProfilesContext } from "./profiles/profiles-context";
import { exposeRecentlyWatchedContext } from "./recently-watched/recently-watched-context";
import { exposeSkipTimesContext } from "./skip-times/skip-times-context";
import { exposeStreamProviderContext } from "./stream-provider/stream-provider-context";
import { exposeThemeContext } from "./theme/theme-context";
import { exposeUpscaleContext } from "./upscale/upscale-context";
import { exposeWindowControls } from "./window/window-context";

export default function exposeContexts() {
  exposeThemeContext();
  exposePrivacyContext();
  exposeStreamProviderContext();
  exposeAniListContext();
  exposeRecentlyWatchedContext();
  exposeExternalContext();
  exposeAppContext();
  exposeWindowControls();
  exposeDownloadContext();
  exposeSkipTimesContext();
  exposeNotificationsContext();
  exposeProfilesContext();
  exposeMalContext();
  exposeUpscaleContext();
}
