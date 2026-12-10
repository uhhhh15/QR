// index.js - Main Entry Point
import * as Constants from './constants.js';
import { sharedState } from './state.js';
import { createMenuElement } from './ui.js';
import { createSettingsHtml, createModalOverlayHtml, loadAndApplySettings, setupEventListeners, refreshUpdateUI, populateWhitelistManagementUI, updateTabGliderState, updateIconDisplay, updateBuiltinPreview, getSelectedBuiltinIconType, updateCharacterPreview, updateUserPreview, openSortModal, showAnnouncementModalIfNeeded, syncCombinedCheckbox, applyThemeStyles, refreshPanelBgQuickPicks } from './settings.js';
import { applyWhitelistDOMChanges, observeBarMutations } from './whitelist.js';
import { setupEventListeners as setupMenuEvents, handleQuickReplyClick } from './events.js';
import { Logger, LogCategory } from './logger.js';
import { getCurrentLocale, addLocaleData, translate, applyLocale } from '../../../i18n.js';
import { dictionaries } from './dict.js';
import { enhanceSettingsSelects, syncSettingsSelects } from './custom-select.js';

// 定义默认设置结构
const DEFAULT_SETTINGS = {
    enabled: true,
    firstTimeSetupPending: true, // 标记是否需要显示首次设置栏
    onboardingHeaderVersion: 0, // 已看过的首次设置栏版本；0 = 从未看过
    showQuickAppearanceHeader: false, // 是否在菜单面板顶部常驻显示「快速外观设置」栏
    onboardingHeaderCollapsed: false, // 「快速外观设置」栏是否处于折叠状态
    iconType: Constants.ICON_TYPES.STAR,
    customIconUrl: '',
    faIconCode: '',
    savedCustomIcons: [],
    whitelist: [],
    autoShrinkEnabled: false,
    uiTheme: Constants.UI_THEMES.LIGHT,
    panelGlassEnabled: false, // 菜单面板本体毛玻璃效果（可叠加到所有主题）
    panelBgMode: Constants.PANEL_BG_MODES.NONE, // 菜单面板背景图模式: none | character | user | custom
    panelBgCustomUrl: '', // 菜单面板自定义背景图 URL
    enableBackdrop: false,
    migrated_from_v1: false, // 迁移状态标记
    hideWhitelistHelp: false, // 是否隐藏白名单页面的帮助说明
    logLevel: 1, // 新增：默认日志级别 (1=INFO)
    builtinIconSize: 'match', // 内置图标大小：'match' = 与发送按钮保持一致, 或自定义数值 (em 单位)
    enableCustomSort: false, // 是否启用自定义排序模式
    groupOrder: { left: [], right: [] }, // 排序蓝图
    groupOrderMigrationVersion: 0, // groupOrder 历史分组键一次性迁移版本
    enableAvatarRotation: false, // 控制头像是否在打开弹窗时旋转
    defaultQrButtonsDisabledOnce: false, // 是否已执行过"取消 Default 快速回复套 Buttons 勾选"
    menuCleanerPlacementApplied: false, // 是否已完成菜单精简器的默认排序注入（只注入一次，之后尊重用户拖动）
    settingsPanelPlacementVersion: 0, // 菜单精简器扩展设置面板栏位/相邻排序迁移版本（一次性迁移，之后尊重用户拖动）
};

// --- 移除顶层的设置初始化逻辑 ---
// 原来的代码在这里执行了 extension_settings 的初始化，导致了竞态条件。
// 我们将它移到 initializePlugin 函数中。

function injectRocketButton() {
    const sendButton = document.getElementById('send_but');
    if (!sendButton) return null;

    let rocketButton = document.getElementById(Constants.ID_ROCKET_BUTTON);
    if (rocketButton) return rocketButton;

    rocketButton = document.createElement('div');
    rocketButton.id = Constants.ID_ROCKET_BUTTON;
    rocketButton.title = translate("QR助手", 'qra_rocket_btn_title');
    sendButton.parentNode.insertBefore(rocketButton, sendButton);
    return rocketButton;
}

// menu-cleaner（Fvck-the-useless-DOMs）会给输入栏按钮重写 order。
// 旧版本把小火箭加入“始终排除”来避免被重排，但这会让小火箭无法参与精简器的输入栏排序。
// 现在把小火箭纳入 sendForm 排序表：默认排在发送按钮左侧；用户自定义过位置则保持不变。
const MENU_CLEANER_SEND_FORM_GROUP = 'sendForm';
const MENU_CLEANER_SEND_BUTTON_KEY = '#send_but';
const MENU_CLEANER_STOP_BUTTON_KEY = '#mes_stop';
const MENU_CLEANER_ROCKET_LEGACY_LABEL = 'QR助手小火箭';

const MENU_CLEANER_EXT_SETTINGS_GROUP = 'extensionsSettings';
const MENU_CLEANER_QR_SETTINGS_KEY = '#qr--settings';
const MENU_CLEANER_QRA_SETTINGS_KEY = `#${Constants.ID_SETTINGS_CONTAINER}`;
const MENU_CLEANER_SETTINGS_PLACEMENT_VERSION = 1;

function sortMenuCleanerOrderKeys(map) {
    return Object.keys(map).sort((a, b) => map[a] - map[b]);
}

function getMenuCleanerKeyBeforeSendButton(map) {
    const keys = sortMenuCleanerOrderKeys(map);
    const index = keys.indexOf(MENU_CLEANER_SEND_BUTTON_KEY);
    return index > 0 ? keys[index - 1] : null;
}

function moveMenuCleanerKeyBeforeSendButton(map, key) {
    const keys = sortMenuCleanerOrderKeys(map).filter((k) => k !== key);
    const index = keys.indexOf(MENU_CLEANER_SEND_BUTTON_KEY);
    keys.splice(index === -1 ? keys.length : index, 0, key);
    keys.forEach((k, i) => { map[k] = i; });
}

function isMenuCleanerKeyRightAfter(map, anchorKey, key) {
    const keys = sortMenuCleanerOrderKeys(map);
    const anchorIndex = keys.indexOf(anchorKey);
    return anchorIndex !== -1 && keys[anchorIndex + 1] === key;
}

function moveMenuCleanerKeyAfter(map, anchorKey, key) {
    const keys = sortMenuCleanerOrderKeys(map).filter((k) => k !== key);
    const anchorIndex = keys.indexOf(anchorKey);
    keys.splice(anchorIndex === -1 ? keys.length : anchorIndex + 1, 0, key);
    keys.forEach((k, i) => { map[k] = i; });
}

// 一次性迁移：让 QR助手设置项与快速回复设置项同栏且紧跟其后，之后尊重用户手动拖动。
// 返回 null 表示精简器的扩展设置排序表尚未就绪；true/false 表示本次是否有改动。
function ensureSettingsPanelOrderInMenuCleaner(menuCleaner) {
    const context = window.SillyTavern.getContext();
    const qrSettings = context.extensionSettings[Constants.EXTENSION_NAME];
    if (Number(qrSettings?.settingsPanelPlacementVersion || 0) >= MENU_CLEANER_SETTINGS_PLACEMENT_VERSION) {
        return false;
    }

    const order = menuCleaner.settings?.order?.[MENU_CLEANER_EXT_SETTINGS_GROUP];
    if (!order || !(MENU_CLEANER_QR_SETTINGS_KEY in order)) return null;

    const qrKey = MENU_CLEANER_QR_SETTINGS_KEY;
    const qraKey = MENU_CLEANER_QRA_SETTINGS_KEY;
    let changed = false;

    // 1. 栏位对齐：跟随快速回复的当前栏位
    const columnMap = menuCleaner.settings.column;
    const qrColumn = columnMap?.[qrKey];
    if (qrColumn !== undefined && qrColumn !== null) {
        if (!menuCleaner.settings.column) {
            menuCleaner.settings.column = {};
        }
        if (menuCleaner.settings.column[qraKey] !== qrColumn) {
            menuCleaner.settings.column[qraKey] = qrColumn;
            changed = true;
        }
    } else if (columnMap && qraKey in columnMap) {
        delete columnMap[qraKey];
        changed = true;
    }

    const nativeColumnMap = menuCleaner.settings.nativeColumn;
    const qrNativeColumn = nativeColumnMap?.[qrKey];
    if (qrNativeColumn !== undefined && qrNativeColumn !== null && nativeColumnMap[qraKey] !== qrNativeColumn) {
        nativeColumnMap[qraKey] = qrNativeColumn;
        changed = true;
    }

    // 2. 顺序对齐：紧跟在快速回复之后
    if (!isMenuCleanerKeyRightAfter(order, qrKey, qraKey)) {
        moveMenuCleanerKeyAfter(order, qrKey, qraKey);
        changed = true;
    }

    const nativeOrder = menuCleaner.settings.nativeOrder?.[MENU_CLEANER_EXT_SETTINGS_GROUP];
    if (nativeOrder
        && qrKey in nativeOrder
        && !isMenuCleanerKeyRightAfter(nativeOrder, qrKey, qraKey)) {
        moveMenuCleanerKeyAfter(nativeOrder, qrKey, qraKey);
        changed = true;
    }

    if (qrSettings) {
        qrSettings.settingsPanelPlacementVersion = MENU_CLEANER_SETTINGS_PLACEMENT_VERSION;
        context.saveSettingsDebounced?.();
    }

    return changed;
}

let settingsPanelSyncTimer = null;

function scheduleSettingsPanelOrderSync(retries) {
    if (retries <= 0) return;
    clearTimeout(settingsPanelSyncTimer);
    settingsPanelSyncTimer = setTimeout(() => {
        settingsPanelSyncTimer = null;
        syncSettingsPanelOrderWithMenuCleaner(retries - 1);
    }, 1000);
}

function syncSettingsPanelOrderWithMenuCleaner(retries = 120) {
    const menuCleaner = window.__mc3;
    if (!menuCleaner?.settings || typeof menuCleaner.applyAll !== 'function') {
        scheduleSettingsPanelOrderSync(retries);
        return;
    }

    const changed = ensureSettingsPanelOrderInMenuCleaner(menuCleaner);
    if (changed === null) {
        scheduleSettingsPanelOrderSync(retries);
        return;
    }

    clearTimeout(settingsPanelSyncTimer);
    settingsPanelSyncTimer = null;

    if (changed) {
        menuCleaner.save?.();
        menuCleaner.applyAll?.();
        Logger.info(LogCategory.SYSTEM, '已同步菜单精简器中 QR助手设置面板栏位与相邻顺序');
    }
}

// 返回 null 表示精简器的排序表尚未就绪；true/false 表示本次是否有改动。
// 默认顺序：… → 小火箭 → 中止请求 → 发送消息。
// 只在第一次注入：完成后写入 menuCleanerPlacementApplied 标记，之后完全尊重用户在精简器里的拖动。
function ensureRocketOrderInMenuCleaner(menuCleaner) {
    const context = window.SillyTavern.getContext();
    const qrSettings = context.extensionSettings[Constants.EXTENSION_NAME];
    if (qrSettings?.menuCleanerPlacementApplied) return false;

    const rocketKey = `#${Constants.ID_ROCKET_BUTTON}`;
    const stopKey = MENU_CLEANER_STOP_BUTTON_KEY;
    const order = menuCleaner.settings?.order?.[MENU_CLEANER_SEND_FORM_GROUP];
    if (!order || !(MENU_CLEANER_SEND_BUTTON_KEY in order)) return null;

    const nativeOrder = menuCleaner.settings.nativeOrder?.[MENU_CLEANER_SEND_FORM_GROUP];
    const isPlaced = (map) => {
        const keys = sortMenuCleanerOrderKeys(map);
        const sendIndex = keys.indexOf(MENU_CLEANER_SEND_BUTTON_KEY);
        return sendIndex >= 2 && keys[sendIndex - 2] === rocketKey && keys[sendIndex - 1] === stopKey;
    };

    let changed = false;

    if (!isPlaced(order)) {
        if (getMenuCleanerKeyBeforeSendButton(order) !== rocketKey) {
            moveMenuCleanerKeyBeforeSendButton(order, rocketKey);
            changed = true;
        }
        if (stopKey in order && getMenuCleanerKeyBeforeSendButton(order) !== stopKey) {
            moveMenuCleanerKeyBeforeSendButton(order, stopKey);
            changed = true;
        }
    }
    if (nativeOrder
        && MENU_CLEANER_SEND_BUTTON_KEY in nativeOrder
        && !isPlaced(nativeOrder)) {
        if (getMenuCleanerKeyBeforeSendButton(nativeOrder) !== rocketKey) {
            moveMenuCleanerKeyBeforeSendButton(nativeOrder, rocketKey);
            changed = true;
        }
        if (stopKey in nativeOrder && getMenuCleanerKeyBeforeSendButton(nativeOrder) !== stopKey) {
            moveMenuCleanerKeyBeforeSendButton(nativeOrder, stopKey);
            changed = true;
        }
    }

    if (qrSettings) {
        qrSettings.menuCleanerPlacementApplied = true;
        context.saveSettingsDebounced?.();
    }

    return changed;
}

function disableMenuCleanerQrFold(menuCleaner) {
    try {
        const context = window.SillyTavern.getContext();
        const mcSettings = context.extensionSettings.menu_cleaner3;
        const alreadyDisabled = menuCleaner.settings?.enableQrFold === false
            && (!mcSettings || mcSettings.enableQrFold === false);
        if (alreadyDisabled) return;

        if (mcSettings) mcSettings.enableQrFold = false;
        if (menuCleaner.settings) menuCleaner.settings.enableQrFold = false;
        menuCleaner.save?.();
        menuCleaner.applyAll?.();
        context.saveSettingsDebounced?.();
        Logger.info(LogCategory.SYSTEM, '已关闭菜单精简器的 QR 面板折叠（输入栏由 QR助手管理）');
    } catch (err) {
        Logger.debug(LogCategory.SYSTEM, '关闭菜单精简器 QR 面板折叠失败', err);
    }
}

function syncRocketWithMenuCleaner(retries = 120) {
    const menuCleaner = window.__mc3;
    if (!menuCleaner?.settings || typeof menuCleaner.applyAll !== 'function') {
        if (retries > 0) {
            setTimeout(() => syncRocketWithMenuCleaner(retries - 1), 1000);
        }
        return;
    }

    const changed = ensureRocketOrderInMenuCleaner(menuCleaner);
    if (changed === null) {
        if (retries > 0) {
            setTimeout(() => syncRocketWithMenuCleaner(retries - 1), 1000);
        }
        return;
    }

    let settingsPanelChanged = ensureSettingsPanelOrderInMenuCleaner(menuCleaner);

    // 迁移：移除旧版本自动写入的“始终排除”规则，让小火箭重新参与排序
    let legacyExclusionRemoved = false;
    try {
        const legacyExclusion = (menuCleaner.settings.excludedSelectors || []).find(
            (item) => item?.selector === `#${Constants.ID_ROCKET_BUTTON}`
                && item.label === MENU_CLEANER_ROCKET_LEGACY_LABEL
        );
        if (legacyExclusion && typeof menuCleaner.deleteExcludedSelector === 'function') {
            menuCleaner.deleteExcludedSelector(legacyExclusion.id);
            legacyExclusionRemoved = true;
            Logger.info(LogCategory.SYSTEM, '已从菜单精简器的始终排除列表移除小火箭，允许其参与输入栏排序');
        }
    } catch (err) {
        Logger.debug(LogCategory.SYSTEM, '移除菜单精简器的始终排除规则失败', err);
    }

    if (changed || settingsPanelChanged === true) {
        menuCleaner.save?.();
        if (changed) {
            Logger.info(LogCategory.SYSTEM, '已将小火箭和停止按钮默认排在发送按钮左侧（可在菜单精简器中自定义排序）');
        }
        if (settingsPanelChanged === true) {
            Logger.info(LogCategory.SYSTEM, '已同步菜单精简器中 QR助手设置面板栏位与相邻顺序');
        }
    }

    // 小火箭是运行时新插入的元素，必须让精简器立即扫描一次，
    // 否则它会以未设置 order 的状态（默认 0）短暂停在输入栏最左侧，
    // 随后在下一次自动重扫时才跳回正确位置，形成“图标互换”的闪烁。
    menuCleaner.applyAll?.();

    disableMenuCleanerQrFold(menuCleaner);

    if (settingsPanelChanged === null) {
        settingsPanelChanged = ensureSettingsPanelOrderInMenuCleaner(menuCleaner);
        if (settingsPanelChanged === true) {
            menuCleaner.save?.();
            menuCleaner.applyAll?.();
            Logger.info(LogCategory.SYSTEM, '已同步菜单精简器中 QR助手设置面板栏位与相邻顺序');
        } else if (settingsPanelChanged === null && retries > 0) {
            scheduleSettingsPanelOrderSync(retries);
        }
    }
}

// 专门用于初始化/合并设置的函数
function ensureSettingsInitialized() {
    const context = window.SillyTavern.getContext();
    const OLD_DATA_KEY = "quick-reply-menu"; // 旧版本的数据键名

    // 1. 确保新版命名空间在内存中存在
    if (!context.extensionSettings[Constants.EXTENSION_NAME]) {
        context.extensionSettings[Constants.EXTENSION_NAME] = {};
    }

    const currentSettings = context.extensionSettings[Constants.EXTENSION_NAME];
    const oldSettings = context.extensionSettings[OLD_DATA_KEY];

    // 2. 核心迁移逻辑：仅在未迁移过且检测到旧数据时执行
    if (!currentSettings.migrated_from_v1) {
        Logger.info(LogCategory.SYSTEM, '正在初始化新环境并检测旧版本数据...');

        if (oldSettings) {
            Logger.info(LogCategory.SYSTEM, '检测到旧版数据，开始跨键名静默克隆...');

            // A. 状态迁移：enabled 与 autoShrinkEnabled
            currentSettings.enabled = oldSettings.enabled !== false;
            currentSettings.autoShrinkEnabled = oldSettings.autoShrinkEnabled === true;

            // B. 白名单迁移：直接克隆数组 (ID 格式已在 api.js 中对齐)
            if (Array.isArray(oldSettings.whitelist)) {
                currentSettings.whitelist = [...oldSettings.whitelist];
            }

            // 如果是从旧版 V1 迁移过来的用户，视为老用户，默认跳过首次设置向导
            // 如果您希望老用户更新后也看一次，请注释掉下面这行
            // currentSettings.firstTimeSetupPending = false;

            // C. 图标库清洗：去除废弃的 id 和 size 字段
            if (Array.isArray(oldSettings.savedCustomIcons)) {
                currentSettings.savedCustomIcons = oldSettings.savedCustomIcons
                    .map(icon => ({
                        name: icon.name || "未命名图标",
                        url: icon.url || ""
                    }))
                    .filter(icon => icon.url); // 过滤掉无效数据
            }

            // D. 激活图标迁移
            currentSettings.customIconUrl = oldSettings.customIconUrl || '';

            // 如果旧版是 fontawesome 类型，由于新版不支持，强制回退至默认星月
            if (oldSettings.iconType === 'fontawesome') {
                currentSettings.iconType = Constants.ICON_TYPES.STAR;
            } else {
                currentSettings.iconType = oldSettings.iconType || Constants.ICON_TYPES.STAR;
            }
        }

        // 无论是否检测到旧数据，都标记为已迁移，防止后续重复逻辑
        currentSettings.migrated_from_v1 = true;

        // 3. 强制持久化：将内存中克隆的数据立即写入硬盘 settings.json
        if (typeof context.saveSettingsDebounced === 'function') {
            context.saveSettingsDebounced();
            Logger.info(LogCategory.SYSTEM, '迁移数据已成功锁定并写入磁盘');
        }
    }

    // 4. 补全默认设置键值
    Object.keys(DEFAULT_SETTINGS).forEach(key => {
        if (currentSettings[key] === undefined) {
            currentSettings[key] = DEFAULT_SETTINGS[key];
        }
    });

    // 旧版本的一次性标记，现已改为每次强制关闭 QR 面板折叠
    if ('menuCleanerQrFoldDisabledOnce' in currentSettings) {
        delete currentSettings.menuCleanerQrFoldDisabledOnce;
        if (typeof context.saveSettingsDebounced === 'function') {
            context.saveSettingsDebounced();
        }
    }

    migrateGroupOrderIfNeeded(currentSettings, context);
}

// 一次性幂等迁移：将历史 groupOrder 中的 LWB-preset-* 在首次出现位置折叠为 LWB-preset-group，
// 不改动 LWB-global-* 与 whitelist 配置。
function migrateGroupOrderIfNeeded(settings, context) {
    const currentVer = Number(settings?.groupOrderMigrationVersion) || 0;
    if (currentVer >= Constants.GROUP_ORDER_MIGRATION_VERSION) return;

    const order = settings.groupOrder;
    const isLegacyPresetKey = (name) => typeof name === 'string'
        && name.startsWith('LWB-preset-')
        && name !== Constants.LWB_PRESET_GROUP_KEY;

    if (order && (Array.isArray(order.left) || Array.isArray(order.right))) {
        const leftArr = Array.isArray(order.left) ? order.left : [];
        const rightArr = Array.isArray(order.right) ? order.right : [];
        let hasUnifiedKey = leftArr.includes(Constants.LWB_PRESET_GROUP_KEY)
            || rightArr.includes(Constants.LWB_PRESET_GROUP_KEY);

        const foldColumn = (list) => {
            const next = [];
            const seenUnified = new Set();
            for (const name of list) {
                if (isLegacyPresetKey(name)) {
                    if (!hasUnifiedKey) {
                        hasUnifiedKey = true;
                        next.push(Constants.LWB_PRESET_GROUP_KEY);
                        seenUnified.add(Constants.LWB_PRESET_GROUP_KEY);
                    }
                    continue;
                }
                if (name === Constants.LWB_PRESET_GROUP_KEY) {
                    if (seenUnified.has(name)) continue;
                    seenUnified.add(name);
                }
                next.push(name);
            }
            return next;
        };

        if (Array.isArray(order.left)) order.left = foldColumn(leftArr);
        if (Array.isArray(order.right)) order.right = foldColumn(rightArr);
    }

    settings.groupOrderMigrationVersion = Constants.GROUP_ORDER_MIGRATION_VERSION;
    if (typeof context?.saveSettingsDebounced === 'function') {
        context.saveSettingsDebounced();
    }
    Logger.info(LogCategory.SYSTEM, '已完成 groupOrder 历史预设分组迁移');
}

// 首次安装或升级后执行一次：取消 Default 快速回复套的 "Buttons" 勾选
function disableDefaultQuickReplyButtonsOnce() {
    try {
        const context = window.SillyTavern.getContext();
        const settings = context.extensionSettings[Constants.EXTENSION_NAME];
        if (!settings || settings.defaultQrButtonsDisabledOnce) return;

        const qrApi = window.quickReplyApi;
        if (!qrApi?.settings?.config) {
            Logger.debug(LogCategory.SYSTEM, '快速回复 API 尚未就绪，跳过 Default 按钮禁用，下次启动重试');
            return;
        }

        const defaultLink = qrApi.settings.config.setList?.find(link => link.set?.name === 'Default');
        if (defaultLink?.isVisible) {
            defaultLink.isVisible = false;
            qrApi.settings.save();
            if (typeof qrApi.settingsUi?.rerender === 'function') {
                qrApi.settingsUi.rerender();
            }
            Logger.info(LogCategory.SYSTEM, '已取消 Default 快速回复套的 Buttons 勾选');
        }

        settings.defaultQrButtonsDisabledOnce = true;
        context.saveSettingsDebounced();
    } catch (err) {
        Logger.error(LogCategory.SYSTEM, '禁用 Default 快速回复按钮失败', err);
    }
}

function initializePlugin() {
    try {
        Logger.info(LogCategory.SYSTEM, '插件正在初始化...');

        // --- 注入 i18n 字典 ---
        const currentLang = getCurrentLocale();
        const dictToLoad = dictionaries[currentLang];
        if (dictToLoad) {
            addLocaleData(currentLang, dictToLoad);
            applyLocale(); // addLocaleData 在 applyLocale 之后调用，需要手动重新扫描 DOM
        }
        // ----------------------

        // --- 在这里调用设置初始化 ---
        // 此时 APP_READY 已触发，window.extension_settings 肯定已经包含了从硬盘读取的数据
        ensureSettingsInitialized();

        // 首次安装/升级后执行一次：取消 Default 快速回复套的 "Buttons" 勾选
        disableDefaultQuickReplyButtonsOnce();

        const rocketButton = injectRocketButton();
        if (!rocketButton) return;

        const menu = createMenuElement();

        sharedState.domElements.rocketButton = rocketButton;
        sharedState.domElements.menu = menu;

        // 创建并注入遮罩层
        let backdrop = document.getElementById(Constants.ID_BACKDROP);
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.id = Constants.ID_BACKDROP;
            document.body.appendChild(backdrop);
        }
        sharedState.domElements.backdrop = backdrop;

        // 点击遮罩关闭菜单
        backdrop.addEventListener('click', () => {
            sharedState.menuVisible = false;
            import('./ui.js').then(({ updateMenuVisibilityUI }) => updateMenuVisibilityUI());
        });

        window.quickReplyMenu = {
            handleQuickReplyClick,
            applyWhitelistDOMChanges,
            observeBarMutations,
            populateWhitelistManagementUI, // 暴露给 whitelist.js 调用
            openSortModal, // 暴露给 ui.js 调用
            syncCombinedCheckbox, // 暴露给全局调用
            syncRocketWithMenuCleaner: () => syncRocketWithMenuCleaner(0)
        };

        // 注入菜单到 body
        document.body.appendChild(menu);

        // (原白名单弹窗注入逻辑已移除，改为内嵌在设置面板中)

        // 注入图标管理弹窗遮罩 (确保层级在所有元素之上)
        document.body.insertAdjacentHTML('beforeend', createModalOverlayHtml());

        // 加载设置并应用 (现在读取到的一定是正确的数据)
        loadAndApplySettings();
        syncSettingsSelects();
        setupEventListeners();
        setupMenuEvents();

        applyWhitelistDOMChanges();
        observeBarMutations();

        // 监听小白X（LWB）总开关与循环任务模块开关变更，实时刷新白名单列表与菜单状态
        document.addEventListener('xiaobaixEnabledChanged', handlePresetOrApiChanged);
        document.addEventListener('change', (e) => {
            const id = e.target?.id;
            if (id === 'xiaobaix_enabled' || id === 'scheduled_tasks_enabled') {
                handlePresetOrApiChanged();
            }
        });

        // 兼容 menu-cleaner：把小火箭纳入输入栏排序，默认排在发送按钮左侧
        syncRocketWithMenuCleaner();

        // 启动时后台检测更新与公告检查 (不阻塞 UI)
        setTimeout(() => {
            if (typeof refreshUpdateUI === 'function') {
                refreshUpdateUI(false).catch(e => Logger.warn(LogCategory.UPDATE, '自动更新检测失败', e));
            }
            if (typeof showAnnouncementModalIfNeeded === 'function') {
                showAnnouncementModalIfNeeded();
            }
        }, 500); 

        Logger.info(LogCategory.SYSTEM, '插件初始化完成');
    } catch (err) {
        Logger.error(LogCategory.SYSTEM, '插件初始化失败', err);
    }
}

let pluginInitialized = false;

function performInitialization() {
    if (pluginInitialized) return;
    initializePlugin();
    pluginInitialized = true;

    // 初始 DOM 快照（仅开发者调试模式开启）
    if (Logger.isDebugEnabled()) {
        setTimeout(() => {
            Logger.debug(LogCategory.CORE, '插件初始化完成 - 初始 DOM 快照:', {
                domStructure: Logger.getDomStructure('send_form')
            });
        }, 1000);
    }

    // 添加设置抽屉的点击监听器，打开面板时自动刷新白名单列表
    const settingsDrawer = document.querySelector(`#${Constants.ID_SETTINGS_CONTAINER} .inline-drawer-toggle`);
    if (settingsDrawer) {
        settingsDrawer.addEventListener('click', () => {
            syncSettingsSelects();
            // 延迟执行以确保动画开始或状态更新 (面板展开需要时间)
            setTimeout(() => {
                if (typeof populateWhitelistManagementUI === 'function') {
                    populateWhitelistManagementUI();
                }
                // 动态同步"合并按钮"的最新状态
                if (typeof window.quickReplyMenu?.syncCombinedCheckbox === 'function') {
                    window.quickReplyMenu.syncCombinedCheckbox();
                }
                // 面板可见后重新计算滑块位置
                if (typeof updateTabGliderState === 'function') {
                    updateTabGliderState();
                }
                // 刷新内置图标预览，修复页面刷新后预览显示为默认星月的问题
                const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
                if (settings && typeof updateBuiltinPreview === 'function') {
                    updateBuiltinPreview(getSelectedBuiltinIconType(settings));
                }
                if (typeof updateCharacterPreview === 'function') {
                    updateCharacterPreview();
                }
                if (typeof updateUserPreview === 'function') {
                    updateUserPreview();
                }
                // 刷新面板外观与角色卡背景预览状态
                if (typeof applyThemeStyles === 'function') {
                    applyThemeStyles();
                }
                if (typeof refreshPanelBgQuickPicks === 'function') {
                    refreshPanelBgQuickPicks();
                }
            }, 50);
        });
    }
}

function handleChatLoaded() {
    setTimeout(() => {
        if (window.quickReplyMenu?.applyWhitelistDOMChanges) {
            window.quickReplyMenu.applyWhitelistDOMChanges();
        }
        // 切换聊天时刷新角色卡图标
        updateIconDisplay();
        // 切换聊天时刷新角色卡预览与User头像预览
        updateCharacterPreview();
        updateUserPreview();
        // 切换聊天时刷新菜单面板背景（当前角色卡模式）与迷你预览
        applyThemeStyles();
    }, 500);
}

function handlePersonaChanged() {
    updateIconDisplay();
    updateUserPreview();
    applyThemeStyles();
}

let presetApiRefreshTimer = null;
function handlePresetOrApiChanged() {
    clearTimeout(presetApiRefreshTimer);
    presetApiRefreshTimer = setTimeout(() => {
        presetApiRefreshTimer = null;
        if (window.quickReplyMenu?.applyWhitelistDOMChanges) {
            window.quickReplyMenu.applyWhitelistDOMChanges();
        }
        if (document.getElementById('qrq-non-whitelisted-list')
            && typeof window.quickReplyMenu?.populateWhitelistManagementUI === 'function') {
            window.quickReplyMenu.populateWhitelistManagementUI();
        }
    }, 250);
}

function getOrCreateSettingsHost() {
    let settingsHost = document.getElementById(Constants.ID_SETTINGS_HOST);
    const qrContainer = document.getElementById('qr_container');

    if (!settingsHost) {
        settingsHost = document.createElement('div');
        settingsHost.id = Constants.ID_SETTINGS_HOST;
        settingsHost.className = 'extension_container';
    }

    if (!settingsHost.isConnected || (qrContainer && settingsHost.parentElement === qrContainer)) {
        if (qrContainer?.parentElement) {
            // 紧跟快速回复容器之后插入独立宿主，避免与 #qr--settings 共用 #qr_container
            qrContainer.insertAdjacentElement('afterend', settingsHost);
        } else {
            Logger.warn(LogCategory.SYSTEM, '目标容器 #qr_container 未找到，使用扩展设置区回退宿主');
            let fallbackContainer = document.getElementById('extensions_settings2')
                || document.getElementById('extensions_settings');
            if (!fallbackContainer) {
                fallbackContainer = document.createElement('div');
                fallbackContainer.id = 'extensions_settings';
                fallbackContainer.style.display = 'none';
                document.body.appendChild(fallbackContainer);
            }
            fallbackContainer.appendChild(settingsHost);
        }
    }

    return settingsHost;
}

(function () {
    // 注入设置面板 (Settings Drawer) - 使用独立宿主 #qr-assistant-container
    const injectSettings = () => {
        const settingsHost = getOrCreateSettingsHost();
        const existingPanel = document.getElementById(Constants.ID_SETTINGS_CONTAINER);
        if (!existingPanel) {
            settingsHost.insertAdjacentHTML('beforeend', createSettingsHtml());
        } else if (existingPanel.parentElement !== settingsHost) {
            settingsHost.appendChild(existingPanel);
        }

        enhanceSettingsSelects(settingsHost);
    };
    injectSettings();

    // 等待 SillyTavern 就绪
    const waitForSillyTavernContext = () => {
        if (window.SillyTavern && typeof window.SillyTavern.getContext === 'function') {
            const context = window.SillyTavern.getContext();
            if (context && context.eventSource && context.eventTypes?.APP_READY) {
                // APP_READY 意味着 ST 的所有设置（包括 settings.json）都已加载完毕
                context.eventSource.once(context.eventTypes.APP_READY, performInitialization);
                if (context.eventTypes.CHAT_CHANGED) {
                    context.eventSource.on(context.eventTypes.CHAT_CHANGED, handleChatLoaded);
                }
                if (context.eventTypes.PERSONA_CHANGED) {
                    context.eventSource.on(context.eventTypes.PERSONA_CHANGED, handlePersonaChanged);
                }
                if (context.eventTypes.OAI_PRESET_CHANGED_AFTER) {
                    context.eventSource.on(context.eventTypes.OAI_PRESET_CHANGED_AFTER, handlePresetOrApiChanged);
                }
                if (context.eventTypes.PRESET_CHANGED) {
                    context.eventSource.on(context.eventTypes.PRESET_CHANGED, handlePresetOrApiChanged);
                }
                if (context.eventTypes.MAIN_API_CHANGED) {
                    context.eventSource.on(context.eventTypes.MAIN_API_CHANGED, handlePresetOrApiChanged);
                }
            } else {
                setTimeout(waitForSillyTavernContext, 150);
            }
        } else {
            setTimeout(waitForSillyTavernContext, 150);
        }
    };
    waitForSillyTavernContext();
})();
