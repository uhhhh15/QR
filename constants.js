// constants.js

export const EXTENSION_NAME = "qr-assistant";

// --- 开发者开关 ---
// 设为 true 时，前端设置面板显示"系统日志"卡片（日志级别选择、查看/下载日志）
// 默认 false，普通用户不需要看到调试信息
export const DEBUG_MODE = false;

// 公告 ID：空字符串 = 关闭公告（永不弹窗）。
// 需要发布新公告时：填入新的唯一 ID（如 '20270301'），并替换 dict.js 中的 announcementDocs 内容。
export const ANNOUNCEMENT_ID = '';

// 首次设置栏内容版本：每次改动 onboarding header 选项内容时 +1，老用户更新后会重新看到一次。
export const ONBOARDING_HEADER_VERSION = 1;

// LWB（小白X）预设任务统一视觉分组键（方案 D：仅视觉分组归并，白名单保持单任务 ID 不变）
export const LWB_PRESET_GROUP_KEY = 'LWB-preset-group';

// 自定义排序 groupOrder 历史分组键迁移版本：将旧 LWB-preset-* 折叠为 LWB-preset-group
export const GROUP_ORDER_MIGRATION_VERSION = 1;

// --- 开发者可配置的内置白名单 ---
export const BUILTIN_WHITELIST = [
    'input_helper_toolbar',
    'custom_buttons_container' 
];

// --- CSS Classes ---
export const CLASS_ENABLED = 'qr-menu-enabled';
export const CLASS_DISABLED = 'qr-menu-disabled';

// --- DOM Element IDs ---
export const ID_ROCKET_BUTTON = 'quick-reply-rocket-button';
export const ID_MENU = 'qr-assistant';
export const ID_BACKDROP = 'quick-reply-backdrop';

// 设置面板相关 ID
export const ID_SETTINGS_HOST = `${EXTENSION_NAME}-container`;
export const ID_SETTINGS_CONTAINER = `${EXTENSION_NAME}-settings`;
export const ID_SETTINGS_ENABLED_DROPDOWN = `${EXTENSION_NAME}-enabled`;
export const ID_ICON_TYPE_DROPDOWN = `${EXTENSION_NAME}-icon-type`;

// UI 主题下拉菜单 ID
export const ID_UI_THEME_DROPDOWN = `${EXTENSION_NAME}-ui-theme`;

// 菜单外观：毛玻璃、面板背景与内嵌预览相关 ID
export const ID_PANEL_GLASS_CHECKBOX = `${EXTENSION_NAME}-panel-glass-enabled`;
export const ID_QUICK_APPEARANCE_CHECKBOX = `${EXTENSION_NAME}-quick-appearance-enabled`;
export const ID_PANEL_BG_MODE_SELECT = `${EXTENSION_NAME}-panel-bg-mode`;
export const ID_PANEL_BG_MODE_TRIGGER = `${EXTENSION_NAME}-panel-bg-mode-trigger`;
export const ID_PANEL_BG_MODE_MENU = `${EXTENSION_NAME}-panel-bg-mode-menu`;
export const ID_PANEL_BG_MODAL = `${EXTENSION_NAME}-panel-bg-modal`;
export const ID_PANEL_BG_MODAL_INPUT = `${EXTENSION_NAME}-panel-bg-modal-input`;
export const ID_PANEL_BG_MODAL_PICKS = `${EXTENSION_NAME}-panel-bg-modal-picks`;
export const ID_PANEL_BG_CUSTOM_WRAPPER = `${EXTENSION_NAME}-panel-bg-custom-wrapper`;
export const ID_PANEL_BG_CUSTOM_THUMB = `${EXTENSION_NAME}-panel-bg-custom-thumb`;
export const ID_PANEL_BG_CUSTOM_LABEL = `${EXTENSION_NAME}-panel-bg-custom-label`;
export const ID_PANEL_BG_EDIT_BTN = `${EXTENSION_NAME}-panel-bg-edit-btn`;
export const ID_PANEL_BG_CUSTOM_URL = `${EXTENSION_NAME}-panel-bg-custom-url`;
export const ID_PANEL_BG_CUSTOM_CLEAR = `${EXTENSION_NAME}-panel-bg-custom-clear`;
export const ID_PANEL_BG_QUICK_PICKS = `${EXTENSION_NAME}-panel-bg-quick-picks`;
export const ID_THEME_PREVIEW_STAGE = `${EXTENSION_NAME}-theme-preview-stage`;
export const ID_THEME_PREVIEW_MENU = `${EXTENSION_NAME}-theme-preview-menu`;

// --- 图标设置新界面 ID ---
    // 布局容器
    export const ID_ICON_SETTINGS_LAYOUT = `${EXTENSION_NAME}-icon-layout`;

    // 图标来源切换下拉框 (替代原侧边栏)
    export const ID_ICON_SOURCE_SELECT = `${EXTENSION_NAME}-icon-source-select`;

    // 内容面板
    export const ID_PANEL_BUILTIN = `${EXTENSION_NAME}-panel-builtin`;
    export const ID_PANEL_CUSTOM = `${EXTENSION_NAME}-panel-custom`;
    export const ID_PANEL_CHARACTER = `${EXTENSION_NAME}-panel-character`;
    export const ID_PANEL_USER = `${EXTENSION_NAME}-panel-user`;

    // 内置图标控件
    export const ID_BUILTIN_DROPDOWN = `${EXTENSION_NAME}-builtin-select`;
    export const ID_BUILTIN_PREVIEW = `${EXTENSION_NAME}-builtin-preview`;

    // 内置图标大小控制
    export const ID_BUILTIN_SIZE_SELECT = `${EXTENSION_NAME}-builtin-size-select`;
    export const ID_BUILTIN_SIZE_INPUT = `${EXTENSION_NAME}-builtin-size-input`;

    // 自定义图标控件
    export const ID_CUSTOM_DROPDOWN = `${EXTENSION_NAME}-custom-select`;
    export const ID_CUSTOM_PREVIEW = `${EXTENSION_NAME}-custom-preview`;
    export const ID_BTN_MANAGE_CUSTOM = `${EXTENSION_NAME}-btn-manage`;
    export const ID_BTN_ADD_CUSTOM = `${EXTENSION_NAME}-btn-add`;

    // 弹窗相关
    export const ID_MODAL_OVERLAY = `${EXTENSION_NAME}-modal-overlay`;
    export const ID_MODAL_MANAGE = `${EXTENSION_NAME}-modal-manage`;
    export const ID_MODAL_ADD = `${EXTENSION_NAME}-modal-add`;

    // 弹窗控件
    export const ID_INPUT_ADD_NAME = `${EXTENSION_NAME}-add-name`;
    export const ID_INPUT_ADD_URL = `${EXTENSION_NAME}-add-url`;
    export const ID_INPUT_ADD_SIZE = `${EXTENSION_NAME}-add-size`; // 新增：图标大小输入框ID
    export const ID_PREVIEW_ADD = `${EXTENSION_NAME}-add-preview`;
    export const ID_BTN_SAVE_NEW = `${EXTENSION_NAME}-btn-save-new`;

    // 管理弹窗控件
    export const ID_LIST_MANAGE = `${EXTENSION_NAME}-list-manage`;
    export const ID_BTN_CLOSE_MANAGE = `${EXTENSION_NAME}-btn-close-manage`;

// 白名单管理相关 ID
// ID_WHITELIST_BUTTON 已移除
// ID_WHITELIST_PANEL 已移除 (现在内嵌在 Settings Page 中)

// 自动伸缩
export const ID_AUTO_SHRINK_CHECKBOX = `${EXTENSION_NAME}-auto-shrink-enabled`;
export const ID_AUTO_SHRINK_STYLE_TAG = 'qrq-auto-shrink-style-tag';
export const ID_BACKDROP_ENABLED_CHECKBOX = `${EXTENSION_NAME}-backdrop-enabled`;
export const ID_COMBINED_BUTTONS_CHECKBOX = `${EXTENSION_NAME}-combined-buttons`;

// --- UI 类名 ---
export const CLASS_ACTION_ITEM = 'action-item';
export const CLASS_ACTION_ITEM_ACTIVE = 'active';

// --- 默认图标选项 ---
export const ICON_TYPES = {
    ROCKET: 'rocket',
    COMMENT: 'comment',
    STAR: 'star',
    BOLT: 'bolt',
    FAN: 'fan',
    PENCIL: 'pencil',
    BOOK: 'book',
    MUG: 'mug',
    CROWN: 'crown',
    GEM: 'gem',
    HEADPHONES: 'headphones',
    FONTAWESOME: 'fontawesome',
    CUSTOM: 'custom',
    CHARACTER_CARD: 'character',
    USER_AVATAR: 'user'
};

export const ICON_CLASS_MAP = {
    [ICON_TYPES.ROCKET]: 'fa-rocket',
    [ICON_TYPES.COMMENT]: 'fa-palette',
    [ICON_TYPES.STAR]: 'fa-star-and-crescent',
    [ICON_TYPES.BOLT]: 'fa-star-of-david',
    [ICON_TYPES.FAN]: 'fa-fan',
    [ICON_TYPES.PENCIL]: 'fa-pencil',
    [ICON_TYPES.BOOK]: 'fa-book-open',
    [ICON_TYPES.MUG]: 'fa-mug-hot',
    [ICON_TYPES.CROWN]: 'fa-crown',
    [ICON_TYPES.GEM]: 'fa-gem',
    [ICON_TYPES.HEADPHONES]: 'fa-headphones',
    [ICON_TYPES.CUSTOM]: '',
    [ICON_TYPES.FONTAWESOME]: '',
    [ICON_TYPES.CHARACTER_CARD]: '',
    [ICON_TYPES.USER_AVATAR]: ''
};

// 内置图标列表（与设置页面「按钮图标」下拉框保持一致，供二级子菜单复用）
export const BUILTIN_ICON_OPTIONS = [
    { type: ICON_TYPES.ROCKET, i18n: 'qra_icon_rocket', label: '小火箭' },
    { type: ICON_TYPES.BOLT, i18n: 'qra_icon_bolt', label: '六芒星' },
    { type: ICON_TYPES.COMMENT, i18n: 'qra_icon_comment', label: '调色盘' },
    { type: ICON_TYPES.STAR, i18n: 'qra_icon_star', label: '星月' },
    { type: ICON_TYPES.FAN, i18n: 'qra_icon_fan', label: '风车' },
    { type: ICON_TYPES.PENCIL, i18n: 'qra_icon_pencil', label: '小铅笔' },
    { type: ICON_TYPES.BOOK, i18n: 'qra_icon_book', label: '书本' },
    { type: ICON_TYPES.MUG, i18n: 'qra_icon_mug', label: '热咖啡' },
    { type: ICON_TYPES.CROWN, i18n: 'qra_icon_crown', label: '皇冠' },
    { type: ICON_TYPES.GEM, i18n: 'qra_icon_gem', label: '钻石' },
    { type: ICON_TYPES.HEADPHONES, i18n: 'qra_icon_headphones', label: '耳机' }
];

// --- 设置页面 Tab 相关 ID ---
export const ID_SETTINGS_TAB_BAR = `${EXTENSION_NAME}-settings-tab-bar`;
export const ID_TAB_MAIN = `${EXTENSION_NAME}-tab-main`;
export const ID_TAB_WHITELIST = `${EXTENSION_NAME}-tab-whitelist`;
export const ID_TAB_THEME = `${EXTENSION_NAME}-tab-theme`;
export const ID_TAB_ICON = `${EXTENSION_NAME}-tab-icon`;

export const ID_PAGE_MAIN = `${EXTENSION_NAME}-page-main`;
export const ID_PAGE_WHITELIST = `${EXTENSION_NAME}-page-whitelist`;
export const ID_PAGE_THEME = `${EXTENSION_NAME}-page-theme`;
export const ID_PAGE_ICON = `${EXTENSION_NAME}-page-icon`;

// 新增：主页面的帮助按钮 ID
export const ID_BTN_OPEN_HELP = `${EXTENSION_NAME}-btn-open-help`;

// --- 更新相关 ID ---
export const ID_BTN_CHECK_UPDATE = `${EXTENSION_NAME}-btn-check-update`;
export const ID_NEW_VERSION_BADGE = `${EXTENSION_NAME}-new-version-badge`;
export const ID_VERSION_DISPLAY = `${EXTENSION_NAME}-version-display`;
export const ID_MODAL_UPDATE = `${EXTENSION_NAME}-modal-update`;
export const ID_BTN_CONFIRM_UPDATE = `${EXTENSION_NAME}-btn-confirm-update`;
export const ID_BTN_CANCEL_UPDATE = `${EXTENSION_NAME}-btn-cancel-update`;
export const ID_UPDATE_FEEDBACK = `${EXTENSION_NAME}-update-feedback`;
export const ID_UPDATE_RECOVERY = `${EXTENSION_NAME}-update-recovery`;
export const ID_BTN_COPY_REINSTALL_URL = `${EXTENSION_NAME}-btn-copy-reinstall-url`;
export const ID_BTN_DELETE_SELF = `${EXTENSION_NAME}-btn-delete-self`;

// 帮助弹窗 ID
export const ID_MODAL_HELP = `${EXTENSION_NAME}-modal-help`;
export const ID_BTN_TOGGLE_SIDEBAR = `${EXTENSION_NAME}-btn-toggle-sidebar`;

// 公告弹窗 ID
export const ID_MODAL_ANNOUNCEMENT = `${EXTENSION_NAME}-modal-announcement`;
export const ID_BTN_CLOSE_ANNOUNCEMENT = `${EXTENSION_NAME}-btn-close-announcement`;

// 日志弹窗 ID
export const ID_MODAL_LOG = `${EXTENSION_NAME}-modal-log`;
export const ID_LOG_VIEWER = `${EXTENSION_NAME}-log-viewer`;
export const ID_BTN_COPY_LOG = `${EXTENSION_NAME}-btn-copy-log`;
export const ID_BTN_DOWNLOAD_LOG = `${EXTENSION_NAME}-btn-download-log`;
export const ID_BTN_CLEAR_LOG = `${EXTENSION_NAME}-btn-clear-log`;

// --- 首次运行设置栏 ID ---
export const ID_ONBOARDING_HEADER = `${EXTENSION_NAME}-onboarding-header`;
export const ID_ONBOARDING_THEME_SELECT = `${EXTENSION_NAME}-onboarding-theme`;
export const ID_ONBOARDING_BLUR_CHECK = `${EXTENSION_NAME}-onboarding-blur`;
export const ID_ONBOARDING_GLASS_CHECK = `${EXTENSION_NAME}-onboarding-glass`;
export const ID_ONBOARDING_PANEL_BG_BTN = `${EXTENSION_NAME}-onboarding-panel-bg`;
export const ID_ONBOARDING_PANEL_BG_MENU = `${EXTENSION_NAME}-onboarding-panel-bg-menu`;
export const ID_ONBOARDING_PANEL_BG_CUSTOM_ROW = `${EXTENSION_NAME}-onboarding-panel-bg-custom-row`;
export const ID_ONBOARDING_PANEL_BG_URL = `${EXTENSION_NAME}-onboarding-panel-bg-url`;
export const ID_ONBOARDING_PANEL_BG_PICKS = `${EXTENSION_NAME}-onboarding-panel-bg-picks`;
export const ID_ONBOARDING_BTN_DONE = `${EXTENSION_NAME}-onboarding-done`;
export const ID_ONBOARDING_BTN_COLLAPSE = `${EXTENSION_NAME}-onboarding-collapse`;
export const ID_ONBOARDING_TOOLBAR = `${EXTENSION_NAME}-onboarding-toolbar`;
export const ID_ONBOARDING_DONE_MODAL = `${EXTENSION_NAME}-onboarding-done-modal`;
export const ONBOARDING_DONE_MODAL_IMAGE_URL = 'https://pub.mini-tools.uk/1-day/8b07263a-c7ef-4947-baa3-b2ee73e7f9e5.png';
export const ID_ONBOARDING_ICON_SOURCE = `${EXTENSION_NAME}-onboarding-icon-source`;
export const ID_ONBOARDING_ICON_MENU = `${EXTENSION_NAME}-onboarding-icon-menu`;
export const ID_ONBOARDING_ICON_BUILTIN_MENU = `${EXTENSION_NAME}-onboarding-icon-builtin-menu`;

// --- 白名单说明区域 ID ---
export const ID_WHITELIST_HELP_BOX = `${EXTENSION_NAME}-whitelist-help-box`;
export const ID_BTN_DISMISS_WHITELIST_HELP = `${EXTENSION_NAME}-btn-dismiss-whitelist-help`;

// --- 菜单面板背景模式常量 ---
export const PANEL_BG_MODES = {
    NONE: 'none',
    CHARACTER: 'character',
    USER: 'user',
    CUSTOM: 'custom'
};

// --- UI 主题常量 ---
export const UI_THEMES = {
    LIGHT: 'light',               // 默认 (对应 Ceramic 或 Paper 风格)
    SYSTEM: 'system',             // 跟随酒馆
    PAPER: 'theme-paper',
    AURORA: 'theme-aurora',
    SMOKED: 'theme-smoked',
    CERAMIC: 'theme-ceramic',
    LAVENDER: 'theme-lavender',
    FOREST: 'theme-forest',
    DARK: 'theme-dark',
    CUTE: 'theme-cute',           // 少女风
    CLASSICAL: 'theme-classical', // 古典风
    LETTER: 'theme-letter',       // 日系信笺（暖纸贴纸风）
    SUNSET: 'theme-sunset',       // 落日橘海
    MIDNIGHT: 'theme-midnight',   // 午夜星穹
    CELADON: 'theme-celadon',     // 清茶青瓷
    OBSIDIAN_GOLD: 'theme-obsidian-gold', // 黑金轻奢
    SEASALT: 'theme-seasalt',     // 薄荷海盐
    VELVET_ROSE: 'theme-velvet-rose'      // 玫瑰丝绒
};

// 统一主题目录（供设置面板与首次设置栏共享，确保选项顺序和名称一致）
// 顺序：默认 & 跟随酒馆置顶 -> 精选主题（含日系信笺） -> 经典主题
export const UI_THEME_GROUPS = [
    {
        groupKey: null,
        defaultLabel: '',
        themes: [
            { value: UI_THEMES.LIGHT, i18nKey: 'qra_theme_default', defaultLabel: '默认' },
            { value: UI_THEMES.SYSTEM, i18nKey: 'qra_theme_system', defaultLabel: '跟随酒馆' }
        ]
    },
    {
        groupKey: 'qra_theme_group_featured',
        defaultLabel: '精选主题',
        themes: [
            { value: UI_THEMES.LETTER, i18nKey: 'qra_theme_letter', defaultLabel: '日系信笺' },
            { value: UI_THEMES.SUNSET, i18nKey: 'qra_theme_sunset', defaultLabel: '落日橘海' },
            { value: UI_THEMES.MIDNIGHT, i18nKey: 'qra_theme_midnight', defaultLabel: '午夜星穹' },
            { value: UI_THEMES.CELADON, i18nKey: 'qra_theme_celadon', defaultLabel: '清茶青瓷' },
            { value: UI_THEMES.OBSIDIAN_GOLD, i18nKey: 'qra_theme_obsidian_gold', defaultLabel: '黑金轻奢' },
            { value: UI_THEMES.SEASALT, i18nKey: 'qra_theme_seasalt', defaultLabel: '薄荷海盐' },
            { value: UI_THEMES.VELVET_ROSE, i18nKey: 'qra_theme_velvet_rose', defaultLabel: '玫瑰丝绒' }
        ]
    },
    {
        groupKey: 'qra_theme_group_classic',
        defaultLabel: '经典主题',
        themes: [
            { value: UI_THEMES.CUTE, i18nKey: 'qra_theme_sakura', defaultLabel: '樱花' },
            { value: UI_THEMES.CLASSICAL, i18nKey: 'qra_theme_classical', defaultLabel: '古典' },
            { value: UI_THEMES.DARK, i18nKey: 'qra_theme_dark', defaultLabel: '暗黑' },
            { value: UI_THEMES.PAPER, i18nKey: 'qra_theme_paper', defaultLabel: '和纸' },
            { value: UI_THEMES.CERAMIC, i18nKey: 'qra_theme_ceramic', defaultLabel: '白瓷' },
            { value: UI_THEMES.LAVENDER, i18nKey: 'qra_theme_lavender', defaultLabel: '薰衣草' },
            { value: UI_THEMES.SMOKED, i18nKey: 'qra_theme_smoked', defaultLabel: '烟熏' },
            { value: UI_THEMES.AURORA, i18nKey: 'qra_theme_aurora', defaultLabel: '极光' },
            { value: UI_THEMES.FOREST, i18nKey: 'qra_theme_forest', defaultLabel: '迷雾森林' }
        ]
    }
];

// --- 排序管理弹窗 ID ---
export const ID_MODAL_SORT = `${EXTENSION_NAME}-modal-sort`;
export const ID_BTN_OPEN_SORT = `${EXTENSION_NAME}-btn-open-sort`;
export const ID_SORT_MODE_TOGGLE = `${EXTENSION_NAME}-sort-mode-toggle`;
export const ID_SORT_HELP_TOGGLE = `${EXTENSION_NAME}-sort-help-toggle`;
export const ID_SORT_DESC = `${EXTENSION_NAME}-sort-desc`;

// 设置项帮助说明弹窗 ID
export const ID_MODAL_SETTING_HELP = `${EXTENSION_NAME}-modal-setting-help`;
export const ID_BTN_CLOSE_SETTING_HELP = `${EXTENSION_NAME}-btn-close-setting-help`;
