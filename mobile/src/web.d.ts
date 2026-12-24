/* What the web app's bundler gives its modules — for the types of app/src only: none of it is asked for here. */
declare module '*?url' {
  const url: string;
  export default url;
}
declare module 'jsbarcode/bin/barcodes/CODE128/CODE128B';
interface ImportMeta {
  readonly env?: { readonly DEV?: boolean };
}
