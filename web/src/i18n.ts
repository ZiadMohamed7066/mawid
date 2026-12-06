import ar from "./dictionaries/ar.json";
import en from "./dictionaries/en.json";

// Pattern from the Next.js internationalization guide: every page lives under /[lang]
// and reads its text from a dictionary. TypeScript errors if ar.json misses a key from en.json.
export type Dict = typeof en;
const dictionaries: Record<"ar" | "en", Dict> = { ar, en };

export type Locale = keyof typeof dictionaries;

export const hasLocale = (locale: string): locale is Locale => locale in dictionaries;

export const getDictionary = (locale: Locale) => dictionaries[locale];

/** For page titles (generateMetadata runs before the page checks the language): unknown -> Arabic. */
export const dictionaryFor = (lang: string) => dictionaries[hasLocale(lang) ? lang : "ar"];
