import { createCatalog } from './catalog.ts';
import { messages as english } from './en.ts';
import type { MessageId } from './en.ts';
import type { MessageTemplate } from './catalog.ts';
import { localeRegistry, type Language } from './registry.ts';
import { messages as german } from './de.ts';
import { messages as spanish } from './es.ts';
import { messages as french } from './fr.ts';
import { messages as japanese } from './ja.ts';
import { messages as russian } from './ru.ts';
import { messages as chinese } from './zh.ts';

const translations = {
    de: german, es: spanish, fr: french, ja: japanese, ru: russian, zh: chinese,
} satisfies Record<Exclude<Language, 'en'>, Readonly<Record<MessageId, MessageTemplate>>>;
export const uiCatalog = createCatalog(localeRegistry, english, translations);
