// The Node.js half of src/instrumentation.ts, which says why.
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

setDefaultAutoSelectFamilyAttemptTimeout(2_500);

// Copy federated posts' images into the site's storage as the content
// scanners clear them (lib/mediaCache/prefetch.ts). Loaded lazily so a
// failure to load it can never stop the server starting.
void import("@/lib/mediaCache/prefetch")
  .then((m) => m.startFederatedImagePrefetch())
  .catch((err) => console.warn(`media cache: prefetch not started: ${err instanceof Error ? err.message : String(err)}`));
