/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** «Диагностика iPhone» in the build (src/devtools/diag; true in every build since 03/12, false leaves its code out). */
declare const __DIAG__: boolean;
/** The commit the build was made from ('' when git cannot say). */
declare const __BUILD_COMMIT__: string;
