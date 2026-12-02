/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** The test build with «Диагностика iPhone» (`npm run build:diag`); false everywhere else — its code is left out. */
declare const __DIAG__: boolean;
/** The commit of the test build ('' in any other build). */
declare const __BUILD_COMMIT__: string;
