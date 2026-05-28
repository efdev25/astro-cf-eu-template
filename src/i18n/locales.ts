export const EU_LOCALES = [
  { code: "it", name: "Italiano" }, { code: "en", name: "English" },
] as const;
export type LangCode = typeof EU_LOCALES[number]["code"];
