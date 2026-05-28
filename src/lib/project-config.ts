export const projectConfig = {
  name: "NOME_PROGETTO",
  slug: "PROJECT_SLUG",
  domain: "DOMAIN",
  siteUrl: "https://DOMAIN",
  activeLangs: ["it", "en"] as const,
  legal: { companyName: "", vat: "", rea: "", address: "", email: "info@DOMAIN", hasTerms: false, isEcommerce: false },
  geo: { lat: 0, lng: 0, city: "", province: "", region: "", country: "IT" },
  sameAs: [] as string[],
  faqs: [] as Array<{q:string;a:string}>,
};
export type ProjectConfig = typeof projectConfig;
