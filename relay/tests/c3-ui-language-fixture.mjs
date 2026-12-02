import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../extension/inpage-controls.js',import.meta.url),'utf8');
export const c3CopySource=source.slice(source.indexOf(' function c3Copy('),source.indexOf(' function createInlineChoice('));
export const c3FormatSource=source.slice(source.indexOf(' const localizedText='),source.indexOf(' const errors='));
