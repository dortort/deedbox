/** Named as pdfmake names them. */
export interface Fonts {
  normal: Uint8Array<ArrayBuffer>;
  bold: Uint8Array<ArrayBuffer>;
  italics: Uint8Array<ArrayBuffer>;
  bolditalics: Uint8Array<ArrayBuffer>;
}

const FILES: Readonly<Record<keyof Fonts, string>> = {
  normal: 'Roboto-Regular.ttf',
  bold: 'Roboto-Medium.ttf',
  italics: 'Roboto-Italic.ttf',
  bolditalics: 'Roboto-MediumItalic.ttf',
};

/** The build copies them out of the package. The development server has them in place. */
const FOLDER = import.meta.env.DEV ? 'node_modules/pdfmake/fonts/Roboto/' : 'vendor/fonts/';

let loading: Promise<Fonts> | null = null;

async function load(): Promise<Fonts> {
  const folder = new URL(`${import.meta.env.BASE_URL}${FOLDER}`, document.baseURI);
  const files = await Promise.all(
    Object.entries(FILES).map(async ([style, name]) => {
      const response = await fetch(new URL(name, folder));
      if (!response.ok) throw new Error(`the font ${name} did not load`);
      return [style, new Uint8Array(await response.arrayBuffer())];
    }),
  );
  return Object.fromEntries(files) as Fonts;
}

/** Once for all documents. A failed load is tried again with the next one. */
export function loadFonts(): Promise<Fonts> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
