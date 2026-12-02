import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const runtime = vm.createContext({});
vm.runInContext(readFileSync(new URL('../extension/ui-language.js', import.meta.url), 'utf8'), runtime);
const languages = new Map(['en', 'zh'].map(locale => [locale, runtime.Cor3UiLanguageFactory.create(locale)]));

export function popupLanguageFixture(language = () => 'en') {
    const popupMessage = (id, values, english) => {
        const service = languages.get(language()) ?? languages.get('en');
        const result = service.message?.(id, values);
        return result != null && result !== id ? result : english;
    };
    return {
        popupMessage,
        setPopupMessage(node, id, values, english) {
            const value = popupMessage(id, values, english);
            if (node.textContent === value) return;
            if (!Reflect.set(node, 'textContent', value)) node.value = value;
        },
        setPopupAttribute(node, attribute, id, values, english) {
            const value = popupMessage(id, values, english);
            if (attribute === 'title' || attribute === 'placeholder') node[attribute] = value;
            else node.setAttribute?.(attribute, value);
        },
        popupLocaleTag: () => language() === 'zh' ? 'zh-CN' : 'en-US',
    };
}
