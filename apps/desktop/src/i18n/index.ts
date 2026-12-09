import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import plCommon from './locales/pl/common.json';
import enCommon from './locales/en/common.json';

export const SUPPORTED_LANGUAGES = ['pl', 'en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

void i18n.use(initReactI18next).init({
  resources: {
    pl: { common: plCommon },
    en: { common: enCommon },
  },
  lng: 'pl',
  fallbackLng: 'en',
  defaultNS: 'common',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
