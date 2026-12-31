// Client-side Vite environment & asset module declarations
// (Avoids tsconfig.json "types": ["vite/client"] TS2688 resolution issues on CI/Vercel)

declare module "*?url" {
  const src: string;
  export default src;
}
declare module "*?raw" {
  const content: string;
  export default content;
}
declare module "*?inline" {
  const src: string;
  export default src;
}
declare module "*.css" {}
declare module "*.scss" {}
declare module "*.sass" {}
declare module "*.less" {}
declare module "*.svg" {
  const src: string;
  export default src;
}
declare module "*.png" {
  const src: string;
  export default src;
}
declare module "*.jpg" {
  const src: string;
  export default src;
}
declare module "*.jpeg" {
  const src: string;
  export default src;
}
declare module "*.webp" {
  const src: string;
  export default src;
}
declare module "*.woff" {
  const src: string;
  export default src;
}
declare module "*.woff2" {
  const src: string;
  export default src;
}

interface ImportMetaEnv {
  readonly BASE_URL: string;
  readonly MODE: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly SSR: boolean;
  [key: string]: unknown;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
  readonly dirname: string;
  readonly filename: string;
  readonly url: string;
}
