/**
 * Configuração central da landing.
 */
export const DOWNLOAD_URL =
  "https://github.com/daviixs/recall/releases/download/v0.1.3/ReCall-0.1.3.dmg";
export const GITHUB_URL = "https://github.com/daviixs/recall";
export const GITHUB_REPO = "daviixs/recall";
export const ISSUES_URL = `${GITHUB_URL}/issues`;
export const DOCS_URL = `${GITHUB_URL}/tree/main/docs`;

export const NAV = [
  { id: "inicio", label: "Início", href: "#inicio" },
  { id: "como-funciona", label: "Como funciona", href: "#como-funciona" },
  { id: "telas", label: "Telas", href: "#telas" },
  { id: "comecar", label: "Começar", href: "#comecar" },
  { id: "faq", label: "FAQ", href: "#faq" },
] as const;
