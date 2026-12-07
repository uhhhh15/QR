// jsr-utils.js - 共享 JSR (TavernHelper) 脚本元数据采集与展平工具

const JSR_DATA_KEY = 'tavern_helper';

/**
 * 递归展平 JSR 脚本树（兼容 folder/script 及旧版结构）
 * @param {Array} items
 * @returns {Array}
 */
export function flattenJsrScripts(items) {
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

/**
 * 兼容解析对象与 [key, value][] 二维数组格式的 JSR 扩展数据
 * @param {*} data
 * @returns {Object|null}
 */
export function parseJsrData(data) {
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

/**
 * 采集当前活跃的 JSR 脚本名称与作用域映射。
 * 优先使用 JSR 4.8.0+ 的 TavernHelper.getScriptTrees({ type })；
 * 对低版本 JSR 回退至 extensionSettings / getPreset / chatCompletionSettings / characters 读取。
 * @returns {{ scriptNameMap: Map<string, string>, scriptScopeMap: Map<string, 'global' | 'preset' | 'character'> }}
 */
export function collectJsrScriptMetadata() {
    const scriptNameMap = new Map();
    const scriptScopeMap = new Map();
    const stContext = window.SillyTavern?.getContext?.();

    const registerList = (list, scope) => {
        flattenJsrScripts(list).forEach((script) => {
            if (!script?.id) return;
            const trimmedName = typeof script.name === 'string' ? script.name.trim() : '';
            if (trimmedName) {
                scriptNameMap.set(script.id, trimmedName);
            }
            scriptScopeMap.set(script.id, scope);
        });
    };

    const resolvedScopes = new Set();
    const getTrees = window.TavernHelper?.getScriptTrees;
    if (typeof getTrees === 'function') {
        ['global', 'preset', 'character'].forEach((scope) => {
            try {
                const trees = getTrees({ type: scope });
                if (Array.isArray(trees)) {
                    registerList(trees, scope);
                    resolvedScopes.add(scope);
                }
            } catch {
                // 个别作用域失败时保留回退链路
            }
        });
    }

    // 回退路径（低版本 JSR < 4.8.0 或单个作用域 getScriptTrees 失败时触发）
    if (!resolvedScopes.has('global')) {
        const jsrSettings = stContext?.extensionSettings?.[JSR_DATA_KEY];
        const globalScripts = jsrSettings?.script?.scripts || jsrSettings?.scripts;
        registerList(globalScripts, 'global');
    }

    if (!resolvedScopes.has('preset')) {
        if (window.TavernHelper?.getLoadedPresetName && window.TavernHelper?.getPreset) {
            try {
                const loadedName = window.TavernHelper.getLoadedPresetName();
                if (loadedName) {
                    const presetObj = window.TavernHelper.getPreset(loadedName);
                    const jsrData = presetObj?.extensions?.[JSR_DATA_KEY];
                    registerList(parseJsrData(jsrData)?.scripts, 'preset');
                }
            } catch {
                // getPreset 抛错时交由下方实时内存兜底
            }
        }
        // 后读取实时内存（确保覆盖有 1000ms 写盘防抖延迟的 getPreset 快照）
        const livePresetData = stContext?.chatCompletionSettings?.extensions?.[JSR_DATA_KEY]
            ?? window.oai_settings?.extensions?.[JSR_DATA_KEY];
        registerList(parseJsrData(livePresetData)?.scripts, 'preset');
    }

    if (!resolvedScopes.has('character')) {
        const hasCharId = stContext?.characterId !== undefined && stContext?.characterId !== null;
        if (hasCharId) {
            const charDataRaw = stContext?.characters?.[stContext.characterId]?.data?.extensions?.[JSR_DATA_KEY];
            registerList(parseJsrData(charDataRaw)?.scripts, 'character');
        }
    }

    return { scriptNameMap, scriptScopeMap };
}
