// api.js
import * as Constants from './constants.js';
import { Logger, LogCategory } from './logger.js';
import { resolveTwinTailMenuLabel } from './compat-twintail.js';
import { collectJsrScriptMetadata } from './jsr-utils.js';

/**
 * 判断小白X（LWB）及其循环任务模块当前是否处于启用状态。
 * 兼容新旧版 LWB：仅当显式检测到关闭标记时返回 false，未知/极旧版默认放行。
 * @param {*} stContext
 * @returns {boolean}
 */
function isLwbTasksEnabled(stContext) {
    if (window.isXiaobaixEnabled === false) return false;
    const lwbSettings = stContext?.extensionSettings?.LittleWhiteBox;
    if (lwbSettings?.enabled === false) return false;
    if (lwbSettings?.tasks?.enabled === false) return false;
    return true;
}

/**
 * 获取所有快速回复 (分类为：脚本工具类 vs 标准快速回复)
 */
export function fetchQuickReplies() {
    // [DEBUG] 入口日志
    Logger.info(LogCategory.API, '>>> fetchQuickReplies 开始执行');
    
    const stContext = window.SillyTavern?.getContext();
    const finalScriptReplies = []; 
    const finalStandardReplies = []; 
    const processedButtons = new Set();

    // [DEBUG] 检查 QR API 对象状态
    if (!window.quickReplyApi) {
        Logger.warn(LogCategory.API, 'window.quickReplyApi 未定义或不存在');
    } else {
        Logger.debug(LogCategory.API, 'window.quickReplyApi 存在', {
            isEnabled: window.quickReplyApi.settings?.isEnabled,
            hasSettings: !!window.quickReplyApi.settings
        });
    }

    // 1. Quick Reply v2 (Standard) -> 归入 Standard
    if (window.quickReplyApi && window.quickReplyApi.settings?.isEnabled !== false) {
        const qrApi = window.quickReplyApi;
        
        const processQrLevel = (setList, scope) => {
            // [DEBUG] 检查 SetList
            if (!Array.isArray(setList)) {
                Logger.debug(LogCategory.API, `[QRV2] scope=${scope}: setList 不是数组或为空`, { setList });
                return;
            }
            
            Logger.info(LogCategory.API, `[QRV2] 开始处理 scope=${scope}, 集合数量: ${setList.length}`);

            setList.forEach((setLink, idx) => {
                // [DEBUG] 检查每个 SetLink
                const setName = setLink?.set?.name || "UnknownSet";
                const isVisible = setLink?.isVisible;
                const qrCount = setLink?.set?.qrList?.length || 0;

                if (Logger.isDebugEnabled()) {
                    Logger.debug(LogCategory.API, `[QRV2] 检查集合 #${idx} (${setName})`, {
                        isVisible,
                        qrCount,
                        domExists: !!setLink?.set?.dom, // 关键：检查 DOM 引用是否存在
                        domHTML: setLink?.set?.dom ? setLink.set.dom.outerHTML.substring(0, 50) + '...' : 'null'
                    });
                }

                if (setLink?.isVisible && setLink.set?.qrList) {
                    setLink.set.qrList.forEach(qr => {
                        if (qr && !qr.isHidden && qr.label) {
                            const label = qr.label.trim();
                            const dedupKey = `QRV2::${setLink.set.name}::${label}`;
                            if (label && !processedButtons.has(dedupKey)) {
                                finalStandardReplies.push({
                                    setName: setLink.set.name,
                                    label,
                                    // 兼容 TavernSprint 按需加载模式（quickReplyLazy）：未加载正文时同步读取 qr.message 会直接抛错；
                                    // 且 QR 助手菜单渲染与执行（executeQuickReply）均不依赖该字段，故暂注释保留。
                                    // message: qr.message,
                                    isStandard: true,
                                    source: 'QuickReplyV2',
                                    scope: scope 
                                });
                                processedButtons.add(dedupKey);
                                
                                // [DEBUG] 成功捕获按钮
                                // Logger.debug(LogCategory.API, `[QRV2] 捕获按钮: [${label}]`);
                            } else {
                                 // [DEBUG] 按钮被跳过
                                 // Logger.debug(LogCategory.API, `[QRV2] 跳过按钮: [${qr.label}] (重复或空)`);
                            }
                        }
                    });
                }
            });
        };
        processQrLevel(qrApi.settings?.chatConfig?.setList, 'character (chatConfig)');
        processQrLevel(qrApi.settings?.charConfig?.setList, 'character (charConfig)');
        processQrLevel(qrApi.settings?.config?.setList, 'global (config)');
    }

    // 2. Tavern Helper / JSR (Modern API Only) -> 归入 Scripts
    try {
        const newApi = window.TavernHelper?.getAllEnabledScriptButtons;
        if (typeof newApi === 'function') {
            Logger.debug(LogCategory.API, '开始获取 JSR 脚本按钮');
            const enabledButtonsMap = newApi();
            const hasEnabledButtons = enabledButtonsMap && typeof enabledButtonsMap === 'object'
                && Object.values(enabledButtonsMap).some(arr => Array.isArray(arr) && arr.length > 0);
            const { scriptNameMap, scriptScopeMap } = hasEnabledButtons
                ? collectJsrScriptMetadata()
                : { scriptNameMap: new Map(), scriptScopeMap: new Map() };

            // 处理按钮
            for (const script_id in enabledButtonsMap) {
                // 增加空值检查
                if (!Array.isArray(enabledButtonsMap[script_id])) continue;

                enabledButtonsMap[script_id].forEach(btn => {
                    const rawName = scriptNameMap.get(script_id);
                    const scriptName = rawName || `JS Script (${String(script_id).slice(0, 6)})`;
                    const scope = scriptScopeMap.get(script_id) || 'character';
                    const label = resolveTwinTailMenuLabel(scriptName, btn.button_name?.trim());
                    const dedupKey = `JSR::${scriptName}::${label}`;
                    if (label && !processedButtons.has(dedupKey)) {
                        finalScriptReplies.push({
                            setName: scriptName,
                            label: label,
                            isStandard: false,
                            source: 'JSSlashRunner',
                            isApiBased: true,
                            buttonId: btn.button_id,
                            scriptId: script_id,
                            scope: scope
                        });
                        processedButtons.add(dedupKey);
                    }
                });
            }
        }
    } catch (e) {
        Logger.warn(LogCategory.API, '获取 JSR 脚本按钮失败', e);
    }

    // 3. LittleWhiteBox (XBTasks Only) -> 归入 Scripts
    if (window.XBTasks && isLwbTasksEnabled(stContext)) {
        try {
            let lwbTasks = null;

            // 1. 优先尝试直接读取 Getter 属性 (新版 LWB)
            // 原因：window.XBTasks.list() 返回的数据不包含 buttonActivated 字段，会导致无法判断是否显示按钮。
            // 而 .global / .character 属性返回的是原始引用，包含完整字段。
            if ('global' in window.XBTasks || 'character' in window.XBTasks) {
                lwbTasks = {
                    global: window.XBTasks.global || [],
                    character: window.XBTasks.character || [],
                    preset: window.XBTasks.preset || []
                };
            }
            // 2. 回退尝试旧版同步接口 dump (仅当它存在且不是 Promise 时使用)
            else if (typeof window.XBTasks.dump === 'function') {
                const dumpResult = window.XBTasks.dump('all');
                // 确保不是 Promise (旧版是同步对象，新版是 Promise)
                if (dumpResult && typeof dumpResult.then !== 'function') {
                    lwbTasks = dumpResult;
                }
            }

            if (lwbTasks) {
                const processLwb = (tasks, scope) => {
                    if (!Array.isArray(tasks)) return;

                    // 获取当前角色名称（仅当 scope 为 character 时需要）
                    let charName = "Character";
                    const hasCharId = stContext?.characterId !== undefined && stContext?.characterId !== null;
                    if (scope === 'character' && hasCharId) {
                        charName = stContext.characters?.[stContext.characterId]?.name || "Character";
                    }

                    tasks.forEach(t => {
                        // 增加 t.buttonActivated 检查，确保只获取配置了"按钮激活"的任务
                        if (t && !t.disabled && t.name && t.buttonActivated) {
                            const label = t.name.trim();
                            const dedupKey = `LWB::${label}`;
                            if (label && !processedButtons.has(dedupKey)) {

                                // 方案 D（视觉分组与白名单粒度解耦）：
                                // - 角色任务：沿用当前角色名归组（isLwbCharSet = true），白名单保持 LWB::Character_Set。
                                // - 预设任务：统一使用固定内部键 LWB-preset-group 合并为同一视觉分组；
                                //   注意此处有意保持单任务白名单粒度（LWB::preset::<taskId>），暂不改动 whitelist.js
                                //   （虽与整组白名单规范不完全一致，但改白名单风险较高，且保持现状可 100% 兼容老用户配置）。
                                // - 全局任务：LWB 单任务仅对应单个按钮且全局任务常来源各异，保持 1 任务 1 分组不变。
                                const isCharSet = scope === 'character';
                                const isPresetSet = scope === 'preset';
                                const finalSetName = isCharSet
                                    ? charName
                                    : (isPresetSet ? Constants.LWB_PRESET_GROUP_KEY : `LWB-${scope}-${t.name}`);

                                finalScriptReplies.push({
                                    setName: finalSetName,
                                    label: label,
                                    message: t.commands || '',
                                    isStandard: false,
                                    source: 'LittleWhiteBox',
                                    taskId: t.name,
                                    taskScope: scope,
                                    scope: scope, // 保持统一命名
                                    isLwbCharSet: isCharSet // 新增标记
                                });
                                processedButtons.add(dedupKey);
                            }
                        }
                    });
                };
                processLwb(lwbTasks.character, 'character');
                processLwb(lwbTasks.global, 'global');
                processLwb(lwbTasks.preset, 'preset');
            }
        } catch (e) {
            Logger.error(LogCategory.API, '获取 LWB 任务失败', e);
        }
    }

    // 4. 第三方插件按钮 (内置预设 + 开放API)
    const thirdPartyRegistry = getThirdPartyRegistry();

    thirdPartyRegistry.forEach(config => {
        const btn = document.getElementById(config.dom_id);
        if (btn) {
            let label = config.button_name || btn.title || btn.textContent || "Ext Button";
            label = label.trim();
            if (!label) label = "Ext Button";

            // 智能识别纯 FontAwesome 图标类名，并自动转换为 HTML 标签
            if (/^(fa|fas|far|fab|fa-solid|fa-regular|fa-brands)\s+fa-[\w-]+$/.test(label)) {
                label = `<i class="${label}"></i>`;
            }

            finalScriptReplies.push({
                setName: config.group_name || '酒馆插件',
                label: label,
                isStandard: false,
                source: 'RawDomElement',
                domId: config.dom_id,
                scope: 'global'
            });
        }
    });

    const result = { scripts: finalScriptReplies, standard: finalStandardReplies };
    Logger.info(LogCategory.API, '<<< fetchQuickReplies 执行结束', {
        scriptsCount: result.scripts.length,
        standardCount: result.standard.length,
        total: result.scripts.length + result.standard.length
    });
    return result;
}

export function getThirdPartyRegistry() {
    const registry = [
        {
            dom_id: 'pt-wb-common-button',
            group_name: '预设转移工具',
            button_name: '世界书常用'
        },
        {
            dom_id: 'zero-preset-btn',
            group_name: '预设管理',
            button_name: 'fa-solid fa-camera'
        }
    ];

    if (Array.isArray(window.qrAssistantExtensionApi)) {
        registry.push(...window.qrAssistantExtensionApi);
    }

    return registry;
}

export async function triggerQuickReply(setName, label) {
    if (window.quickReplyApi && window.quickReplyApi.settings?.isEnabled !== false) {
        try {
            await window.quickReplyApi.executeQuickReply(setName, label);
        } catch (err) {
            Logger.error(LogCategory.API, `执行快速回复失败: [${setName}] ${label}`, err);
            if (window.toastr && err?.name !== 'AbortError') {
                window.toastr.error(err?.message || '执行快速回复失败', 'QR助手', { escapeHtml: true });
            }
        }
    }
}

export async function triggerJsRunnerScript(replyData) {
    const stContext = window.SillyTavern?.getContext();
    if (replyData.isApiBased && replyData.buttonId) {
        await stContext?.eventSource?.emit(replyData.buttonId);
    }
}

export async function triggerLwbTask(taskName) {
    const stContext = window.SillyTavern?.getContext?.();
    if (!isLwbTasksEnabled(stContext)) {
        Logger.info(LogCategory.API, '小白X或其循环任务已禁用，已拦截任务触发', { taskName });
        return;
    }
    if (typeof window.xbqte === 'function') await window.xbqte(taskName);
}

export function triggerRawDom(domId) {
    const el = document.getElementById(domId);
    if (el) {
        el.click();
        Logger.debug(LogCategory.API, `触发 DOM 元素点击`, { domId });
    } else {
        Logger.warn(LogCategory.API, `DOM 元素未找到`, { domId });
    }
}
