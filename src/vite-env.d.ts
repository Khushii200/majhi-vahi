/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Where the bill-reading server lives, if not on the same site. */
  readonly VITE_API_URL?: string;
  /** "1" for the static GitHub Pages build. */
  readonly VITE_STATIC?: string;
}
