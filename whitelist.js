// whitelist.js (Refactored)
import * as Constants from './constants.js';
import { fetchQuickReplies, getThirdPartyRegistry } from './api.js';
import { Logger, LogCategory } from './logger.js';
import { syncTwinTailDomButton, restoreTwinTailDomButton } from './compat-twintail.js';

// 检查某个 ID 是否在白名单中 (合并用户定义 + 内置)
function checkIsWhitelisted(id, userWhitelist) {
    if (!id) return false;
    // 1. 检查内置白名单
    if (Constants.BUILTIN_WHITELIST.includes(id)) return true;
    // 2. 检查用户白名单
    return userWhitelist.includes(id);
}

// 核心处理函数
function processElement(element, userWhitelist, qrApi) {
    if (!element || !element.classList) return;

    let idToCheck = null;
    let detectionType = 'Unknown';
    
    // [DEBUG] 打印正在处理的每一个相关 DOM 元素的基础信息（仅调试模式执行，避免高频序列化 innerHTML）
    if (Logger.isDebugEnabled() && (element.classList.contains('qr--buttons') || element.id.startsWith('script_container_'))) {
        Logger.debug(LogCategory.WHITELIST, `[ProcessElement] 正在检查 DOM 元素`, {
            tagName: element.tagName,
            id: element.id,
            className: element.className,
            innerHTMLPrefix: element.innerHTML.substring(0, 30)
        });
    }

    // 1. 识别 Input Helper / Custom Buttons
    if (element.id && Constants.BUILTIN_WHITELIST.includes(element.id)) {
        idToCheck = element.id;
        detectionType = 'Builtin_ID';
    }
    // 2. 识别 JSR 容器
    else if (element.id && element.id.startsWith('script_container_')) {
        const scriptId = element.id.substring('script_container_'.length);
        idToCheck = `JSR::${scriptId}`;
        detectionType = 'JSR_Container';
    }
    // 3. 识别 QR v2 Set 容器
    else if (element.classList.contains('qr--buttons')) {
        const sets = getAllQrSets(qrApi);
        const setData = sets.get(element);
        
        if (setData?.name) {
            idToCheck = `QRV2::${setData.name}`;
            detectionType = 'QRV2_Set';
        } else if (Logger.isDebugEnabled()) {
            // [CRITICAL DEBUG] 如果是 qr--buttons 但无法从 sets 中获取，说明引用不匹配！
            // 仅调试模式执行 outerHTML / isEqualNode 深度比对，避免常规路径阻塞主线程
            Logger.warn(LogCategory.WHITELIST, `[ProcessElement] 发现孤立的 qr--buttons，无法匹配到 API 数据!`, {
                elementOuterHTML: element.outerHTML.substring(0, 100)
            });

            // 深度比对：遍历 Map 中的所有 Key，检查是否"长得一样"但"引用不同"
            let matchFoundByStructure = false;
            sets.forEach((val, keyDom) => {
                const isRefEqual = (keyDom === element);
                const isEqualNode = keyDom.isEqualNode(element);
                const isOuterHtmlEqual = keyDom.outerHTML === element.outerHTML;

                if (isEqualNode || isOuterHtmlEqual) {
                    Logger.error(LogCategory.WHITELIST, `[引用失效确认] 找到结构相同的 DOM，但引用不相等!`, {
                        setName: val.name,
                        refEqual: isRefEqual,     // 预期为 false
                        nodeEqual: isEqualNode,   // 预期为 true
                        htmlEqual: isOuterHtmlEqual // 预期为 true
                    });
                    matchFoundByStructure = true;
                }
            });

            if (!matchFoundByStructure) {
                Logger.warn(LogCategory.WHITELIST, `[ProcessElement] 该 qr--buttons 在 API 缓存中完全不存在对应的结构`);
            }
        }
    }

    // 核心日志与处理
    if (idToCheck) {
        const isWhitelisted = checkIsWhitelisted(idToCheck, userWhitelist);
        const action = isWhitelisted ? 'SHOW (Whitelist)' : 'HIDE';

        Logger.info(LogCategory.CORE, `匹配成功: ${detectionType} -> ${idToCheck}`, {
            whitelisted: isWhitelisted,
            action: action
        });

        if (isWhitelisted) {
            element.classList.add('qrq-whitelisted-original');
            element.classList.remove('qrq-hidden-by-plugin');
        } else {
            element.classList.add('qrq-hidden-by-plugin');
            element.classList.remove('qrq-whitelisted-original');
        }
    }
}

// 缓存 QR Sets 映射 (复用原逻辑但简化)
let allQrSetsCache = new Map();
function getAllQrSets(qrApi) {
    allQrSetsCache.clear();
    let totalFound = 0;

    const collect = (list, source) => {
        if (!Array.isArray(list)) return;
        list.forEach(link => {
            if (link?.set?.dom && link.set.name) {
                allQrSetsCache.set(link.set.dom, { name: link.set.name, source });
                totalFound++;
                if (Logger.isDebugEnabled()) {
                    // [DEBUG] 记录缓存的 DOM 特征
                    Logger.debug(LogCategory.WHITELIST, `[MapCache] 存入集合: ${link.set.name}`, {
                        source,
                        domId: link.set.dom.id,
                        domClass: link.set.dom.className,
                        childCount: link.set.dom.children.length
                    });
                }
            }
        });
    };
    
    collect(qrApi?.settings?.config?.setList, 'global');
    collect(qrApi?.settings?.chatConfig?.setList, 'chatConfig');
    collect(qrApi?.settings?.charConfig?.setList, 'charConfig');
    
    Logger.info(LogCategory.WHITELIST, `[getAllQrSets] 缓存构建完成，共 ${totalFound} 个集合`);
    return allQrSetsCache;
}

export function applyWhitelistDOMChanges() {
    const qrBar = document.getElementById('qr--bar');
    if (!qrBar) {
        restoreTwinTailDomButton();
        Logger.warn(LogCategory.WHITELIST, '未找到 #qr--bar 元素，停止 DOM 更新');
        return;
    }
    
    const settings = window.SillyTavern?.getContext()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!settings) return;
    
    Logger.info(LogCategory.CORE, '=== 开始执行白名单 DOM 更新 ===');
    
    if (Logger.isDebugEnabled()) {
        // [DEBUG] 打印当前 qr--bar 的子元素概览，确认容器是否存在
        Logger.debug(LogCategory.WHITELIST, `[QR-BAR Snapshot] 子元素数量: ${qrBar.children.length}`, {
            children: Array.from(qrBar.children).map(c => `${c.tagName}#${c.id}.${c.className}`)
        });
    }

    const userWhitelist = Array.isArray(settings.whitelist) ? settings.whitelist : [];
    const pluginEnabled = settings?.enabled !== false;
    const qrApi = window.quickReplyApi;

    // 清理旧状态
    const elementsToReset = qrBar.querySelectorAll('.qrq-whitelisted-original, .qrq-hidden-by-plugin, .qrq-wrapper-visible, .qrq-mixed-content');
    elementsToReset.forEach(el => el.classList.remove('qrq-whitelisted-original', 'qrq-hidden-by-plugin', 'qrq-wrapper-visible', 'qrq-mixed-content'));

    if (!pluginEnabled) {
        restoreTwinTailDomButton();
        document.body.classList.remove('qra-enabled');
        document.body.classList.add('qra-disabled');
        return;
    }
    document.body.classList.add('qra-enabled');

    // --- 第三方特殊按钮预处理 (动态注册表机制) ---
    const thirdPartyRegistry = getThirdPartyRegistry();

    thirdPartyRegistry.forEach(ext => {
        const domId = ext.dom_id;
        const isWhitelisted = userWhitelist.includes(domId);

        const btns = document.querySelectorAll(`[id="${domId}"]`);

        if (domId === 'pt-wb-common-button') {
            const fallbackBar = document.getElementById('pt-wb-common-fallback-bar');
            if (fallbackBar) {
                if (isWhitelisted) fallbackBar.classList.remove('qrq-hidden-by-plugin');
                else fallbackBar.classList.add('qrq-hidden-by-plugin');
            }
        }

        btns.forEach(btn => {
            if (isWhitelisted) {
                btn.classList.add('qrq-whitelisted-original');
                btn.classList.remove('qrq-hidden-by-plugin');
            } else {
                btn.classList.add('qrq-hidden-by-plugin');
                btn.classList.remove('qrq-whitelisted-original');
            }
        });
    });

    // --- LWB 按钮特殊处理 (因为它们没有容器，是单个按钮) ---
    if (window.XBTasks) {
        // 获取当前角色的所有任务名，用于比对
        let charTasksNames = new Set();
        if (window.XBTasks.character && Array.isArray(window.XBTasks.character)) {
            window.XBTasks.character.forEach(t => charTasksNames.add(t.name));
        }

        const lwbButtons = qrBar.querySelectorAll('.xiaobaix-task-button');
        lwbButtons.forEach(btn => {
            const taskName = btn.dataset.taskName;
            let isWhite = false;

            if (charTasksNames.has(taskName)) {
                isWhite = userWhitelist.includes('LWB::Character_Set');
            } else {
                isWhite = userWhitelist.some(wid => wid.endsWith(`::${taskName}`) && wid.startsWith('LWB::'));
            }

            Logger.info(LogCategory.CORE, `检测 LWB 按钮: ${taskName}`, {
                scope: charTasksNames.has(taskName) ? 'Character' : 'Global/Preset',
                isWhitelisted: isWhite
            });

            if (isWhite) {
                btn.classList.add('qrq-whitelisted-original');
            } else {
                btn.classList.add('qrq-hidden-by-plugin');
            }
        });
    }

    // --- LWB 按钮去重处理 (修复非合并模式下的双重显示) ---
    // 原因：LWB 可能会在多个容器(如 QR Bar 和 JSR Script Container)中同时注入相同的按钮。
    // 如果这些容器都被判定为 "Mixed Content"，会导致按钮重复出现。
    if (window.XBTasks) {
        const seenTasks = new Set();
        // 再次查询所有刚才被标记为白名单的 LWB 按钮
        const whiteLwbButtons = qrBar.querySelectorAll('.xiaobaix-task-button.qrq-whitelisted-original');

        whiteLwbButtons.forEach(btn => {
            const name = btn.dataset.taskName;
            if (name) {
                if (seenTasks.has(name)) {
                    // 如果这个任务名已经出现过（即重复项），强制移除白名单标记并隐藏
                    // 这样它所在的容器就不会因为这个按钮而被误判为 Mixed Content
                    btn.classList.remove('qrq-whitelisted-original');
                    btn.classList.add('qrq-hidden-by-plugin');
                } else {
                    seenTasks.add(name);
                }
            }
        });
    }

    // --- 容器处理 (支持 ST 合并模式 Wrapper) ---
    // 查找是否包裹在 wrapper 中
    let wrapper = null;
    for (const child of qrBar.children) {
        // Wrapper 特征：没有ID，包含 qr--buttons 子元素
        if (!child.id && child.querySelector('.qr--buttons')) {
            wrapper = child;
            break;
        }
    }

    const processList = (elements) => {
        elements.forEach(el => processElement(el, userWhitelist, qrApi));
    };

    // --- 核心逻辑优化：处理所有容器 (包括 Wrapper 内部和外部) ---
    // 1. 首先运行基础显隐逻辑 (这会标记 qrq-hidden-by-plugin 或 qrq-whitelisted-original)
    const allContainers = qrBar.querySelectorAll('.qr--buttons, [id^="script_container_"]');
    processList(allContainers);

    // 双马尾插件（JSR）直挂按钮旁路显隐与白名单去重（需在容器基础标记后、混合容器判定前执行）
    syncTwinTailDomButton(userWhitelist);

    // 2. 二次检查：处理"混合状态"
    // 在非合并模式下，LWB 按钮会被注入到 .qr--buttons 内部。
    // 如果 .qr--buttons 被上面的 processList 标记为隐藏，但内部有 LWB 白名单按钮，
    // 我们必须强制显示该容器，并标记为 mixed (CSS 会处理内部非白名单子元素的隐藏)。
    allContainers.forEach(container => {
        // 优化：如果容器是 JSR 脚本容器 (id^="script_container_") 且自身未被白名单，
        // 即使它里面混入了 LWB 按钮，我们通常也不应该将其作为混合容器显示。
        // 因为 LWB 按钮通常也会存在于主 QR 容器中（已被上面的去重逻辑保留）。
        // 强行显示 JSR 容器可能会导致布局混乱或重复。
        const isJsrContainer = container.id && container.id.startsWith('script_container_');
        const isSelfWhitelisted = container.classList.contains('qrq-whitelisted-original');

        if (isJsrContainer && !isSelfWhitelisted) {
            return; // 跳过 JSR 容器的混合检测
        }

        // 检查是否有子元素被标记为白名单显示
        const hasVisibleChild = container.querySelector('.qrq-whitelisted-original');

        if (hasVisibleChild) {
            // 如果容器本身被隐藏了，或者它需要作为混合容器显示
            if (container.classList.contains('qrq-hidden-by-plugin')) {
                container.classList.remove('qrq-hidden-by-plugin');
                container.classList.add('qrq-mixed-content');
            } else if (!isSelfWhitelisted) {
                // 容器本身没被白名单选中（正常显示），但也可能处于混合状态
                // 这种情况下添加 mixed 类可以确保 CSS 隐藏掉不需要的普通子元素
                container.classList.add('qrq-mixed-content');
            }
        }
    });

    // --- Wrapper 特殊处理 (保持原有的 ST 合并模式逻辑) ---
    if (wrapper) {
        // 检查 Wrapper 内部是否有可见内容 (白名单原子元素、内置元素、或混合容器)
        const hasWhitelistedInner = wrapper.querySelector('.qrq-whitelisted-original');
        const hasBuiltIn = Constants.BUILTIN_WHITELIST.some(id => wrapper.querySelector(`#${id}`));
        const hasMixed = wrapper.querySelector('.qrq-mixed-content');

        if (hasWhitelistedInner || hasBuiltIn || hasMixed) {
            wrapper.classList.add('qrq-wrapper-visible');
        } else {
            wrapper.classList.add('qrq-hidden-by-plugin');
        }
    }

    // 过滤菜单项显示 (如果已在白名单显示，则从菜单中移除)
    filterMenuItems(userWhitelist);

    Logger.debug(LogCategory.WHITELIST, '白名单 DOM 变更应用完成');
}

function filterMenuItems(whitelist) {
    // 隐藏菜单中那些已经在白名单里的项目
    const items = document.querySelectorAll(`.${Constants.CLASS_ACTION_ITEM}`);
    items.forEach(btn => {
        let id = '';
        const source = btn.dataset.source;
        if (source === 'JSSlashRunner') id = `JSR::${btn.dataset.scriptId}`;
        else if (source === 'QuickReplyV2') id = `QRV2::${btn.dataset.setName}`;
        else if (source === 'LittleWhiteBox') {
            // 特殊处理 LWB 角色任务
            if (btn.dataset.taskScope === 'character') {
                id = 'LWB::Character_Set';
            } else {
                id = `LWB::${btn.dataset.taskScope}::${btn.dataset.taskId}`;
            }
        }
        else if (source === 'RawDomElement') id = btn.dataset.domId;

        // 同时检查用户白名单和内置白名单
        // CSS 中 .action-item 设置了 display: flex !important
        // 因此普通的 btn.style.display = 'none' 无法生效
        // 必须使用 setProperty 加上 'important' 优先级
        if (id && checkIsWhitelisted(id, whitelist)) {
            btn.style.setProperty('display', 'none', 'important');
        } else {
            btn.style.setProperty('display', 'flex', 'important');
        }
    });

    // 若某分组容器内全部按钮被白名单隐藏，则同步隐藏外层 .qr-action-group 容器
    document.querySelectorAll('#qr-assistant .qr-action-group').forEach(group => {
        const hasVisibleBtn = Array.from(group.querySelectorAll(`.${Constants.CLASS_ACTION_ITEM}`))
            .some(b => b.style.display !== 'none');
        group.style.setProperty('display', hasVisibleBtn ? 'flex' : 'none', 'important');
    });
}

// 简单的防抖观察者
let debounceTimer = null;
export function observeBarMutations() {
    const target = document.getElementById('send_form') || document.body;
    const obs = new MutationObserver(() => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            applyWhitelistDOMChanges();

            // 修复：当按钮栏发生变动（如JSR脚本启用/禁用）时，实时刷新设置面板中的白名单列表
            if (window.quickReplyMenu && typeof window.quickReplyMenu.populateWhitelistManagementUI === 'function') {
                // 仅在列表容器存在于DOM中时执行（即设置面板已加载）
                if (document.getElementById('qrq-non-whitelisted-list')) {
                    window.quickReplyMenu.populateWhitelistManagementUI();
                }
            }
        }, 200);
    });
    obs.observe(target, { childList: true, subtree: true });
}
