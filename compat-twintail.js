// compat-twintail.js - 双马尾插件（JSR）零侵入旁路兼容模块
// 未安装或未启用双马尾插件时，所有函数均在首个 DOM 检查即刻返回，不影响原有按钮生命周期。

const TWINTAIL_DOM_BTN_ID = 'tt-qr-bar-btn';
const TWINTAIL_SCRIPT_NAME_PREFIX = '双马尾插件';
const TWINTAIL_LAUNCHER_BTN_NAME = '⚙ 双马尾插件';
const TWINTAIL_LAUNCHER_BTN_KEYWORD = '双马尾';
const JSR_DATA_KEY = 'tavern_helper';

const savedDisplayMap = new WeakMap();

function getTwinTailDomButton() {
    return document.getElementById(TWINTAIL_DOM_BTN_ID);
}

function isTwinTailScriptName(scriptName) {
    return typeof scriptName === 'string' && scriptName.trim().startsWith(TWINTAIL_SCRIPT_NAME_PREFIX);
}

function flattenJsrScripts(items) {
    if (!Array.isArray(items)) return [];
    const res = [];
    items.forEach((item) => {
        if (!item) return;
        if (item.type === 'folder' && Array.isArray(item.scripts)) res.push(...flattenJsrScripts(item.scripts));
        else if (item.type === 'folder' && Array.isArray(item.value)) res.push(...flattenJsrScripts(item.value));
        else if (item.type === 'script' && item.value) res.push(item.value);
        else if (item.id) res.push(item);
    });
    return res;
}

function parseJsrData(data) {
    if (!data) return null;
    if (Array.isArray(data)) {
        try {
            return Object.fromEntries(data);
        } catch {
            return null;
        }
    }
    return data;
}

function collectJsrScriptNames() {
    const map = new Map();
    const stContext = window.SillyTavern?.getContext?.();

    const addList = (list) => {
        flattenJsrScripts(list).forEach((script) => {
            if (script?.id && script?.name) map.set(script.id, script.name);
        });
    };

    const jsrSettings = stContext?.extensionSettings?.[JSR_DATA_KEY];
    addList(jsrSettings?.script?.scripts || jsrSettings?.scripts);

    try {
        if (window.TavernHelper?.getLoadedPresetName && window.TavernHelper?.getPreset) {
            const loadedName = window.TavernHelper.getLoadedPresetName();
            const presetObj = window.TavernHelper.getPreset(loadedName);
            addList(parseJsrData(presetObj?.extensions?.[JSR_DATA_KEY])?.scripts);
        }
    } catch {}

    addList(parseJsrData(window.oai_settings?.extensions?.[JSR_DATA_KEY])?.scripts);

    const charDataRaw = stContext?.characters?.[stContext.characterId]?.data?.extensions?.[JSR_DATA_KEY];
    addList(parseJsrData(charDataRaw)?.scripts);

    return map;
}

function findEnabledTwinTailScriptId() {
    const getButtons = window.TavernHelper?.getAllEnabledScriptButtons;
    if (typeof getButtons !== 'function') return null;

    let enabledButtonsMap;
    try {
        enabledButtonsMap = getButtons();
    } catch {
        return null;
    }
    if (!enabledButtonsMap || typeof enabledButtonsMap !== 'object') return null;

    const scriptNameMap = collectJsrScriptNames();

    for (const scriptId of Object.keys(enabledButtonsMap)) {
        const buttons = enabledButtonsMap[scriptId];
        if (!Array.isArray(buttons) || buttons.length === 0) continue;

        const scriptName = scriptNameMap.get(scriptId);
        const matchesByName = isTwinTailScriptName(scriptName)
            && buttons.some((btn) => btn?.button_name?.includes(TWINTAIL_LAUNCHER_BTN_KEYWORD));
        const matchesByLauncher = buttons.some((btn) => btn?.button_name?.trim() === TWINTAIL_LAUNCHER_BTN_NAME);

        if (matchesByName || matchesByLauncher) {
            return scriptId;
        }
    }

    return null;
}

function hideTwinTailDomButton(domBtn) {
    if (!savedDisplayMap.has(domBtn)) {
        const currentValue = domBtn.style.getPropertyValue('display');
        if (currentValue !== 'none') {
            savedDisplayMap.set(domBtn, {
                value: currentValue,
                priority: domBtn.style.getPropertyPriority('display'),
            });
        }
    }
    domBtn.style.setProperty('display', 'none', 'important');
    domBtn.classList.add('qrq-hidden-by-plugin');
    domBtn.classList.remove('qrq-whitelisted-original');
}

export function restoreTwinTailDomButton(domBtn = getTwinTailDomButton()) {
    if (!domBtn) return;

    if (savedDisplayMap.has(domBtn)) {
        const original = savedDisplayMap.get(domBtn);
        savedDisplayMap.delete(domBtn);
        if (original.value) {
            domBtn.style.setProperty('display', original.value, original.priority || '');
        } else {
            domBtn.style.removeProperty('display');
        }
    }

    domBtn.classList.remove('qrq-hidden-by-plugin', 'qrq-whitelisted-original');
}

/**
 * 旁路显示标签映射：仅当存在双马尾直挂 DOM 按钮且匹配其主入口按钮时，
 * 优先使用实际输入栏按钮文本，不改动 buttonId 或触发链路。
 */
export function resolveTwinTailMenuLabel(scriptName, originalLabel) {
    if (!originalLabel) return originalLabel;
    const isTwinTailEntry = (isTwinTailScriptName(scriptName) && originalLabel.includes(TWINTAIL_LAUNCHER_BTN_KEYWORD))
        || originalLabel === TWINTAIL_LAUNCHER_BTN_NAME;
    if (!isTwinTailEntry) return originalLabel;

    const domBtn = getTwinTailDomButton();
    if (!domBtn) return originalLabel;

    const domLabel = domBtn.textContent?.trim();
    return domLabel || originalLabel;
}

function isTwinTailLauncherText(text) {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    return Boolean(trimmed) && (trimmed === TWINTAIL_LAUNCHER_BTN_NAME || trimmed.includes(TWINTAIL_LAUNCHER_BTN_KEYWORD));
}

function hideDuplicateTwinTailJsrButton(scriptId, domBtn) {
    const scriptContainer = document.getElementById(`script_container_${scriptId}`);
    if (!scriptContainer) return;

    const children = Array.from(scriptContainer.children);
    // 排除 #tt-qr-bar-btn 本身：当无普通 QR 集合时双马尾可能直接挂进带 .qr--buttons 的 script_container 内
    const matchingChildren = children.filter((child) =>
        child !== domBtn
        && (!domBtn || !child.contains(domBtn))
        && isTwinTailLauncherText(child.textContent));
    if (matchingChildren.length === 0) return;

    const containsDomBtn = Boolean(domBtn && scriptContainer.contains(domBtn));
    if (!containsDomBtn && matchingChildren.length === children.length) {
        scriptContainer.classList.remove('qrq-whitelisted-original');
        scriptContainer.classList.add('qrq-hidden-by-plugin');
    } else {
        matchingChildren.forEach((child) => {
            child.classList.remove('qrq-whitelisted-original');
            child.classList.add('qrq-hidden-by-plugin');
        });
    }
}

/**
 * 旁路白名单显隐同步：根据双马尾 JSR 脚本的 `JSR::<scriptId>` 白名单状态
 * 同步控制直挂按钮 `#tt-qr-bar-btn` 的显隐；未找到对应启用 JSR 入口时恢复原样。
 * 白名单显示时优先保留 `#tt-qr-bar-btn`，自动去重隐藏同功能的 JSR 入口按钮。
 */
export function syncTwinTailDomButton(userWhitelist) {
    const domBtn = getTwinTailDomButton();
    if (!domBtn) return;

    const scriptId = findEnabledTwinTailScriptId();
    if (!scriptId) {
        restoreTwinTailDomButton(domBtn);
        return;
    }

    const whitelistId = `JSR::${scriptId}`;
    const isWhitelisted = Array.isArray(userWhitelist) && userWhitelist.includes(whitelistId);

    if (isWhitelisted) {
        restoreTwinTailDomButton(domBtn);
        domBtn.classList.add('qrq-whitelisted-original');
        hideDuplicateTwinTailJsrButton(scriptId, domBtn);
    } else {
        hideTwinTailDomButton(domBtn);
    }
}
