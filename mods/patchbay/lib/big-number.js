import { t } from "./i18n.js";

export const bigNumber = (lang, n) => String(n).replace(/\B(?=(\d{3})+$)/g, t(lang, "number.thousands"));
