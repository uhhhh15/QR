// settings.js
import * as Constants from './constants.js';
import { sharedState } from './state.js';
import { fetchQuickReplies } from './api.js';
import { applyWhitelistDOMChanges } from './whitelist.js';
import { attachScrollListener, showTooltip, hideTooltip, shouldShowOnboardingHeader, syncOnboardingHeaderUI } from './ui.js';
import {
    checkForUpdates,
    performUpdate,
    performDelete,
    resolveSelfExtensionInfo,
    REINSTALL_GIT_URL
} from './update.js';
import { Logger, LogLevel, LogCategory } from './logger.js';
import { translate, getCurrentLocale } from '../../../i18n.js';
import { user_avatar } from '../../../personas.js';
import { helpDocs, announcementDocs } from './dict.js';
import { setSelectVisualRenderer } from './custom-select.js';

// 同步原版 Quick Reply v2 "合并按钮" 开关状态到我们的面板
export function syncCombinedCheckbox() {
    const combinedCheck = document.getElementById(Constants.ID_COMBINED_BUTTONS_CHECKBOX);
    if (combinedCheck && window.quickReplyApi && window.quickReplyApi.settings) {
        combinedCheck.checked = window.quickReplyApi.settings.isCombined;
    }
}

// --- 自动伸缩 CSS 注入逻辑 ---
function injectAutoShrinkStyle() {
    if (document.getElementById(Constants.ID_AUTO_SHRINK_STYLE_TAG)) return;
    const style = document.createElement('style');
    style.id = Constants.ID_AUTO_SHRINK_STYLE_TAG;
    style.innerHTML = `
        #qr--bar {
            height: 0px;
            overflow: hidden;
            transition: height 0.3s ease-in-out;
        }
        #send_form:hover #qr--bar {
            height: var(--buttons-bar-height); 
        }
    `;
    document.head.appendChild(style);
}

function removeAutoShrinkStyle() {
    const style = document.getElementById(Constants.ID_AUTO_SHRINK_STYLE_TAG);
    if (style) style.remove();
}

// 导出滑块定位函数，供 index.js 在面板打开时调用
export function updateTabGliderState() {
    const tabBar = document.getElementById(Constants.ID_SETTINGS_TAB_BAR);
    const activeTab = tabBar?.querySelector('.qr-settings-tab-item.active');
    const glider = tabBar?.querySelector('.qr-tab-glider');

    // 仅当 Tab 存在且可见（宽度大于0）时计算，防止初始化隐藏时计算为 0
    if (activeTab && glider && activeTab.offsetWidth > 0) {
        glider.style.width = `${activeTab.offsetWidth}px`;
        glider.style.transform = `translateX(${activeTab.offsetLeft}px)`;
        glider.style.opacity = '1';
    }
}

let characterAvatarResizeObserver = null;

function disconnectCharacterAvatarObserver() {
    if (characterAvatarResizeObserver) {
        characterAvatarResizeObserver.disconnect();
        characterAvatarResizeObserver = null;
    }
}

// 方案 A：保持外层按钮尺寸由主题控制，当容器非正方形（如 36×44px）时，
// 按内容区短边动态设置 --qr-avatar-size，确保角色卡头像始终居中呈正圆。
function applyCharacterAvatarSize(button, avatarImg, contentWidth, contentHeight) {
    if (!button || !avatarImg || !avatarImg.isConnected) return;

    let width = contentWidth;
    let height = contentHeight;
    if (!(width > 0 && height > 0)) {
        const computed = window.getComputedStyle(button);
        const padX = (parseFloat(computed.paddingLeft) || 0) + (parseFloat(computed.paddingRight) || 0);
        const padY = (parseFloat(computed.paddingTop) || 0) + (parseFloat(computed.paddingBottom) || 0);
        width = button.clientWidth - padX;
        height = button.clientHeight - padY;
    }

    if (!(width > 0 && height > 0)) return;

    if (Math.abs(width - height) <= 1) {
        avatarImg.style.removeProperty('--qr-avatar-size');
    } else {
        const squareSize = Math.floor(Math.min(width, height));
        if (squareSize > 0) {
            avatarImg.style.setProperty('--qr-avatar-size', `${squareSize}px`);
        }
    }
}

function observeCharacterAvatarContainer(button, avatarImg) {
    disconnectCharacterAvatarObserver();
    applyCharacterAvatarSize(button, avatarImg);

    if (typeof ResizeObserver !== 'function') return;

    characterAvatarResizeObserver = new ResizeObserver((entries) => {
        if (!avatarImg.isConnected || avatarImg.parentElement !== button) {
            disconnectCharacterAvatarObserver();
            return;
        }
        const entry = entries[0];
        const boxSize = Array.isArray(entry?.contentBoxSize)
            ? entry.contentBoxSize[0]
            : entry?.contentBoxSize;
        const width = boxSize?.inlineSize ?? entry?.contentRect?.width;
        const height = boxSize?.blockSize ?? entry?.contentRect?.height;
        applyCharacterAvatarSize(button, avatarImg, width, height);
    });
    characterAvatarResizeObserver.observe(button);
}

// settings.js -> updateIconDisplay
export function updateIconDisplay() {
    const button = sharedState.domElements.rocketButton;
    if (!button) return;

    disconnectCharacterAvatarObserver();

    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const iconType = settings.iconType || Constants.ICON_TYPES.STAR;
    const customIconUrl = settings.customIconUrl || '';
    const faIconCode = settings.faIconCode || '';
    const sizeMode = settings.builtinIconSize || 'match'; // 内置图标大小模式

    // 菜单精简器等外部脚本通过内联 order 管理输入栏排序，
    // 重建图标时必须保留，否则小火箭会先跳回输入栏最左侧再被重排，表现为“图标互换”。
    const preservedOrder = button.style.getPropertyValue('order');
    const preservedOrderPriority = button.style.getPropertyPriority('order');
    const preservedManagedClasses = Array.from(button.classList).filter((cls) => cls.startsWith('mc3-'));

    // 1. 清理旧样式
    button.innerHTML = '';
    button.removeAttribute('style');
    button.className = '';

    // 2. 基础类名适配
    const sendBtn = document.getElementById('send_but');
    if (sendBtn && sendBtn.classList.contains('primary-button')) button.classList.add('primary-button');
    else button.classList.add('secondary-button');

    if (preservedOrder) button.style.setProperty('order', preservedOrder, preservedOrderPriority);
    preservedManagedClasses.forEach((cls) => button.classList.add(cls));

    // 3. 渲染图标内容
    let myIconElement = null;

    if (iconType === Constants.ICON_TYPES.CUSTOM && customIconUrl) {
        const img = document.createElement('img');
        img.src = customIconUrl;
        img.alt = "icon";

        // 查找当前图标对应的配置以获取：
        const savedCustomIcons = settings.savedCustomIcons || [];
        const currentIconConfig = savedCustomIcons.find(icon => icon.url === customIconUrl);
        // 如果找到了配置且有size字段则使用，否则默认1.2
        const iconSize = (currentIconConfig && currentIconConfig.size) ? currentIconConfig.size : '1.2';

        // 始终使用相对单位 em，使其随按钮字体大小自适应
        img.style.height = iconSize + 'em';
        img.style.width = 'auto';
        img.style.verticalAlign = 'middle';
        img.style.display = 'inline-block';
        img.style.objectFit = 'contain';

        button.appendChild(img);
        myIconElement = img;

    } else if (iconType === Constants.ICON_TYPES.CHARACTER_CARD) {
        const avatarImg = document.querySelector("#avatar_load_preview");
        if (avatarImg && avatarImg.src) {
            const img = document.createElement('img');
            img.src = avatarImg.src;
            img.alt = "character";
            img.className = 'qr-character-avatar';
            img.onerror = () => {
                disconnectCharacterAvatarObserver();
                button.innerHTML = '<i class="fa-solid fa-user"></i>';
            };
            button.appendChild(img);
            myIconElement = img;
        } else {
            button.innerHTML = '<i class="fa-solid fa-user"></i>';
            myIconElement = button.querySelector('i');
        }

    } else if (iconType === Constants.ICON_TYPES.USER_AVATAR) {
        const { thumbUrl } = getCurrentUserAvatarInfo();
        if (thumbUrl) {
            const img = document.createElement('img');
            img.src = thumbUrl;
            img.alt = "user";
            img.className = 'qr-character-avatar qr-user-avatar';
            img.onerror = () => {
                disconnectCharacterAvatarObserver();
                button.innerHTML = '<i class="fa-solid fa-user"></i>';
            };
            button.appendChild(img);
            myIconElement = img;
        } else {
            button.innerHTML = '<i class="fa-solid fa-user"></i>';
            myIconElement = button.querySelector('i');
        }

    } else if (iconType === Constants.ICON_TYPES.FONTAWESOME && faIconCode) {
        button.innerHTML = faIconCode;
        myIconElement = button.querySelector('i, svg');
    } else {
        const iconClass = Constants.ICON_CLASS_MAP[iconType] || Constants.ICON_CLASS_MAP[Constants.ICON_TYPES.STAR];

        // 计算最终字号
        let finalFontSize;
        if (sizeMode === 'match') {
            finalFontSize = 'inherit'; // 与发送按钮保持一致
        } else {
            const numVal = parseFloat(sizeMode);
            if (!isNaN(numVal) && numVal > 0) {
                finalFontSize = `${sizeMode}em`;
            } else {
                finalFontSize = 'inherit'; // 无效值回退
            }
        }

        button.innerHTML = `<i class="fa-solid ${iconClass}" style="font-size: ${finalFontSize};"></i>`;
        myIconElement = button.querySelector('i');
    }

    // 4. 深度样式同步 (完全自适应)
    if (sendBtn) {
        const sendBtnComputed = window.getComputedStyle(sendBtn);

        button.style.display = 'flex';
        button.style.alignItems = 'center';
        button.style.justifyContent = 'center';
        button.style.color = sendBtnComputed.color;
        button.style.cursor = sendBtnComputed.cursor;
        button.style.fontSize = sendBtnComputed.fontSize; // 同步原生字号

        const innerIcon = sendBtn.querySelector('i');
        const sourceElement = innerIcon || sendBtn;
        const sourceComputed = window.getComputedStyle(sourceElement);

        if (myIconElement) {
            const isCharacterAvatar = myIconElement.classList.contains('qr-character-avatar');
            if (!isCharacterAvatar) {
                myIconElement.style.paddingTop = sourceComputed.paddingTop;
                myIconElement.style.paddingBottom = sourceComputed.paddingBottom;
                myIconElement.style.marginTop = sourceComputed.marginTop;
            }

            // 仅在"与发送按钮保持一致"模式下才同步图标字号；自定义大小模式下不覆盖
            if (sizeMode === 'match' && sourceComputed.fontSize !== sendBtnComputed.fontSize) {
                 myIconElement.style.fontSize = sourceComputed.fontSize;
                 button.style.fontSize = 'inherit';
            }
        }
    }

    if (myIconElement?.classList?.contains('qr-character-avatar')) {
        observeCharacterAvatarContainer(button, myIconElement);
    }
}

// 构造统一 UI 主题 <option>/<optgroup> HTML（供设置面板与首次设置栏共享）
export function buildThemeOptionsHtml(selectedTheme = Constants.UI_THEMES.LIGHT, { useDataI18n = false } = {}) {
    return Constants.UI_THEME_GROUPS.map((group) => {
        const options = group.themes.map((t) => {
            const selectedAttr = !useDataI18n && selectedTheme === t.value ? ' selected' : '';
            const label = useDataI18n ? t.defaultLabel : translate(t.defaultLabel, t.i18nKey);
            const i18nAttr = useDataI18n ? ` data-i18n="${t.i18nKey}"` : '';
            return `<option value="${t.value}"${i18nAttr}${selectedAttr}>${label}</option>`;
        }).join('');

        // 顶置项（默认、跟随酒馆）直接输出为顶层 <option>
        if (!group.groupKey) {
            return options;
        }

        const groupLabel = useDataI18n
            ? group.defaultLabel
            : translate(group.defaultLabel, group.groupKey);
        const groupI18nAttr = useDataI18n ? ` data-i18n="[label]${group.groupKey}"` : '';
        return `<optgroup label="${groupLabel}"${groupI18nAttr}>${options}</optgroup>`;
    }).join('');
}

// 获取当前聊天角色卡的高清图片路径与名称（用于菜单面板背景与实时预览）
export function getCurrentCharacterBackgroundInfo() {
    const context = window.SillyTavern?.getContext?.();
    if (context && context.characterId !== undefined && context.characterId !== null && Array.isArray(context.characters)) {
        const char = context.characters[context.characterId];
        if (char?.avatar && char.avatar !== 'none') {
            const url = `/characters/${encodeURIComponent(char.avatar)}`;
            return {
                url,
                thumbUrl: context.getThumbnailUrl?.('avatar', char.avatar) || url,
                name: char.name || ''
            };
        }
    }

    if (context?.groupId && Array.isArray(context.groups)) {
        const group = context.groups.find((g) => String(g.id) === String(context.groupId));
        if (group?.avatar_url && group.avatar_url !== 'none') {
            return { url: group.avatar_url, thumbUrl: group.avatar_url, name: group.name || '' };
        }
        const firstMemberAvatar = Array.isArray(group?.members) ? group.members[0] : null;
        if (firstMemberAvatar) {
            const url = `/characters/${encodeURIComponent(firstMemberAvatar)}`;
            return {
                url,
                thumbUrl: context.getThumbnailUrl?.('avatar', firstMemberAvatar) || url,
                name: group.name || ''
            };
        }
    }

    const avatarPreview = document.querySelector('#avatar_load_preview');
    if (avatarPreview?.src && !avatarPreview.src.endsWith('/img/ai4.png')) {
        return { url: avatarPreview.src, thumbUrl: avatarPreview.src, name: '' };
    }

    return { url: '', thumbUrl: '', name: '' };
}

// 获取当前 User (Persona) 头像原图路径、缩略图路径与用户名
export function getCurrentUserAvatarInfo() {
    const file = typeof user_avatar === 'string' ? user_avatar.trim() : '';
    if (!file || file === 'none') return { url: '', thumbUrl: '', name: '' };
    const context = window.SillyTavern?.getContext?.();
    const thumbUrl = context?.getThumbnailUrl?.('persona', file)
        || `/thumbnail?type=persona&file=${encodeURIComponent(file)}`;
    return {
        url: `/User%20Avatars/${encodeURIComponent(file)}`,
        thumbUrl,
        name: context?.name1 || '',
    };
}

// === 图标来源 / 面板背景选项的实时视觉 ===
// 说明：设置页与首次设置栏中的「当前角色卡 / 当前User头像 / 内置图标」选项不再使用固定 FontAwesome 图标，
// 而是按当前状态实时渲染真实头像或当前内置图标。

function getQRSettings() {
    return window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME] || {};
}

function isBuiltinIconType(type) {
    return Boolean(type)
        && type !== Constants.ICON_TYPES.CUSTOM
        && type !== Constants.ICON_TYPES.CHARACTER_CARD
        && type !== Constants.ICON_TYPES.USER_AVATAR;
}

// 当前选中的内置图标（优先取实时 iconType，其次取内置图标快照）
export function getSelectedBuiltinIconType(settings = null) {
    const s = settings || getQRSettings();
    if (isBuiltinIconType(s.iconType) && s.iconType !== Constants.ICON_TYPES.FONTAWESOME) return s.iconType;
    if (isBuiltinIconType(s._builtinIconType) && s._builtinIconType !== Constants.ICON_TYPES.FONTAWESOME) return s._builtinIconType;
    return Constants.ICON_TYPES.STAR;
}

// 按钮图标当前来源：builtin / character / user / custom
export function getIconSourceKey(settings = null) {
    const s = settings || getQRSettings();
    if (s.iconType === Constants.ICON_TYPES.CHARACTER_CARD) return 'character';
    if (s.iconType === Constants.ICON_TYPES.USER_AVATAR) return 'user';
    if (s.iconType === Constants.ICON_TYPES.CUSTOM) return 'custom';
    return 'builtin';
}

const VISUAL_THUMB_CLASS = {
    option: 'qr-ob-icon-thumb',
    chip: 'qr-ob-bg-avatar',
    settings: 'qr-panel-bg-menu-thumb',
    trigger: 'qr-panel-bg-trigger-avatar',
    select: 'qr-custom-select-thumb',
};

function sanitizeVisualImageUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\r\n<>]/.test(trimmed)) return '';
    if (!/^(https?:\/\/|\/|\.\/|characters\/|data:image\/|blob:)/i.test(trimmed)) return '';
    return trimmed;
}

function createFallbackIconEl(iconClass) {
    const icon = document.createElement('i');
    icon.className = `fa-solid ${iconClass}`;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

function renderVisualElement(container, { imageUrl = '', isAvatar = true, fallbackIcon = 'fa-image', variant = 'option', html = '' } = {}) {
    if (!container) return;

    const safeUrl = sanitizeVisualImageUrl(imageUrl);
    if (safeUrl) {
        const cls = VISUAL_THUMB_CLASS[variant] || VISUAL_THUMB_CLASS.option;
        const fullCls = `${cls}${isAvatar ? '' : ' is-contain'}`;
        const existing = container.firstElementChild;
        if (existing?.tagName === 'IMG'
            && existing.dataset.qrSrc === safeUrl
            && existing.className === fullCls
            && container.childElementCount === 1) {
            return;
        }

        container.textContent = '';
        const img = document.createElement('img');
        img.className = fullCls;
        img.src = safeUrl;
        img.dataset.qrSrc = safeUrl;
        img.alt = '';
        img.loading = 'lazy';
        img.addEventListener('error', () => {
            if (!container.isConnected || container.firstElementChild !== img) return;
            container.textContent = '';
            container.appendChild(createFallbackIconEl(fallbackIcon));
        }, { once: true });
        container.appendChild(img);
        return;
    }

    if (html) {
        if (container.innerHTML !== html) container.innerHTML = html;
        return;
    }

    const expectedClass = `fa-solid ${fallbackIcon}`;
    const existing = container.firstElementChild;
    if (existing?.tagName === 'I' && existing.className === expectedClass && container.childElementCount === 1) {
        return;
    }
    container.textContent = '';
    container.appendChild(createFallbackIconEl(fallbackIcon));
}

function buildVisualThumbHtml(url, variant = 'option', isAvatar = true) {
    const src = sanitizeVisualImageUrl(url);
    if (!src) return '';
    const cls = VISUAL_THUMB_CLASS[variant] || VISUAL_THUMB_CLASS.option;
    return `<img class="${cls}${isAvatar ? '' : ' is-contain'}" src="${escapeUpdateHtml(src)}" alt="" loading="lazy">`;
}

function resolveIconSourceVisualSpec(settings = null, source = 'builtin', charInfo = null, userInfo = null) {
    const s = settings || getQRSettings();
    if (source === 'character') {
        const info = charInfo || getCurrentCharacterBackgroundInfo();
        return { imageUrl: info?.thumbUrl || info?.url || '', isAvatar: true, fallbackIcon: 'fa-user' };
    }
    if (source === 'user') {
        const info = userInfo || getCurrentUserAvatarInfo();
        return { imageUrl: info?.thumbUrl || info?.url || '', isAvatar: true, fallbackIcon: 'fa-circle-user' };
    }
    if (source === 'custom') {
        return { imageUrl: s.customIconUrl || '', isAvatar: false, fallbackIcon: 'fa-image' };
    }
    if (s.iconType === Constants.ICON_TYPES.FONTAWESOME && s.faIconCode) {
        return { html: s.faIconCode, fallbackIcon: 'fa-star-and-crescent' };
    }
    const type = getSelectedBuiltinIconType(s);
    return { fallbackIcon: Constants.ICON_CLASS_MAP[type] || 'fa-star-and-crescent' };
}

function resolvePanelBgVisualSpec(mode, settings = null, charInfo = null, userInfo = null) {
    const s = settings || getQRSettings();
    if (mode === Constants.PANEL_BG_MODES.CHARACTER) {
        const info = charInfo || getCurrentCharacterBackgroundInfo();
        return { imageUrl: info?.thumbUrl || info?.url || '', isAvatar: true, fallbackIcon: 'fa-user' };
    }
    if (mode === Constants.PANEL_BG_MODES.USER) {
        const info = userInfo || getCurrentUserAvatarInfo();
        return { imageUrl: info?.thumbUrl || info?.url || '', isAvatar: true, fallbackIcon: 'fa-circle-user' };
    }
    if (mode === Constants.PANEL_BG_MODES.CUSTOM) {
        return { imageUrl: s.panelBgCustomUrl || '', isAvatar: false, fallbackIcon: 'fa-link' };
    }
    return { fallbackIcon: 'fa-image' };
}

// 生成「按钮图标」某一来源的图标标记
export function buildIconSourceVisualHtml(settings = null, source = 'builtin', variant = 'option') {
    const spec = resolveIconSourceVisualSpec(settings, source);
    if (spec.imageUrl) {
        return buildVisualThumbHtml(spec.imageUrl, variant, spec.isAvatar) || `<i class="fa-solid ${spec.fallbackIcon}"></i>`;
    }
    if (spec.html) return spec.html;
    return `<i class="fa-solid ${spec.fallbackIcon}"></i>`;
}

// 生成「面板背景」某一模式的视觉标记
export function buildPanelBgVisualHtml(mode, settings = null, variant = 'option', charInfo = null, userInfo = null) {
    const spec = resolvePanelBgVisualSpec(mode, settings, charInfo, userInfo);
    if (spec.imageUrl) {
        return buildVisualThumbHtml(spec.imageUrl, variant, spec.isAvatar) || `<i class="fa-solid ${spec.fallbackIcon}"></i>`;
    }
    return `<i class="fa-solid ${spec.fallbackIcon}"></i>`;
}

// 为设置页「按钮图标」页签的自定义下拉框注入实时头像 / 内置图标 / 自定义图标缩略图
function setupIconSelectVisuals() {
    const sourceSelect = document.getElementById(Constants.ID_ICON_SOURCE_SELECT);
    if (sourceSelect) {
        setSelectVisualRenderer(sourceSelect, (visualEl, option) => {
            const spec = resolveIconSourceVisualSpec(getQRSettings(), option.value);
            renderVisualElement(visualEl, { ...spec, variant: 'select' });
            return true;
        });
    }

    const builtinSelect = document.getElementById(Constants.ID_BUILTIN_DROPDOWN);
    if (builtinSelect) {
        setSelectVisualRenderer(builtinSelect, (visualEl, option) => {
            const iconClass = Constants.ICON_CLASS_MAP[option.value];
            if (!iconClass) return false;
            renderVisualElement(visualEl, { fallbackIcon: iconClass, variant: 'select' });
            return true;
        });
    }

    const customSelect = document.getElementById(Constants.ID_CUSTOM_DROPDOWN);
    if (customSelect) {
        setSelectVisualRenderer(customSelect, (visualEl, option) => {
            if (!option.value) return false;
            renderVisualElement(visualEl, {
                imageUrl: option.value,
                isAvatar: false,
                fallbackIcon: 'fa-image',
                variant: 'select',
            });
            return true;
        });
    }
}

// 同步首次设置栏「按钮图标」下拉菜单：选中态 + 每个选项的真实图标
export function syncOnboardingIconMenu(settings = null) {
    const s = settings || getQRSettings();
    const source = getIconSourceKey(s);
    const charInfo = getCurrentCharacterBackgroundInfo();
    const userInfo = getCurrentUserAvatarInfo();

    const chipBtn = document.getElementById(Constants.ID_ONBOARDING_ICON_SOURCE);
    if (chipBtn) {
        chipBtn.dataset.iconSource = source;
        const chipVisual = chipBtn.querySelector('.qr-ob-chip-visual');
        if (chipVisual) {
            renderVisualElement(chipVisual, {
                ...resolveIconSourceVisualSpec(s, source, charInfo, userInfo),
                variant: 'chip',
            });
        }
    }

    const menu = document.getElementById(Constants.ID_ONBOARDING_ICON_MENU);
    if (menu) {
        menu.querySelectorAll('.qr-ob-icon-option[data-source]').forEach((opt) => {
            const optSource = opt.dataset.source;
            const isActive = optSource === source;
            opt.classList.toggle('active', isActive);
            opt.setAttribute('aria-checked', String(isActive));
            const visual = opt.querySelector('.qr-ob-icon-visual');
            if (visual) {
                renderVisualElement(visual, {
                    ...resolveIconSourceVisualSpec(s, optSource, charInfo, userInfo),
                    variant: 'option',
                });
            }
        });
    }

    const builtinMenu = document.getElementById(Constants.ID_ONBOARDING_ICON_BUILTIN_MENU);
    if (builtinMenu) {
        // 仅当当前生效来源就是内置图标时才勾选对应项，避免与一级菜单同时出现两个勾选态
        const activeType = source === 'builtin' ? getSelectedBuiltinIconType(s) : '';
        builtinMenu.querySelectorAll('[data-builtin-icon]').forEach((item) => {
            const isActive = Boolean(activeType) && item.dataset.builtinIcon === activeType;
            item.classList.toggle('active', isActive);
            item.setAttribute('aria-checked', String(isActive));
        });
    }
}

// 同步首次设置栏「面板背景」下拉菜单：选中态 + 真实头像
export function syncOnboardingAppearanceMenus(settings = null) {
    const s = settings || getQRSettings();
    const bgMode = s.panelBgMode || Constants.PANEL_BG_MODES.NONE;

    const bgMenu = document.getElementById(Constants.ID_ONBOARDING_PANEL_BG_MENU);
    if (bgMenu) {
        const charInfo = getCurrentCharacterBackgroundInfo();
        const userInfo = getCurrentUserAvatarInfo();
        bgMenu.querySelectorAll('[data-bg-mode]').forEach((opt) => {
            opt.classList.toggle('active', opt.dataset.bgMode === bgMode);
            const visual = opt.querySelector('.qr-ob-icon-visual');
            if (visual) {
                renderVisualElement(visual, {
                    ...resolvePanelBgVisualSpec(opt.dataset.bgMode, s, charInfo, userInfo),
                    variant: 'option',
                });
            }
        });
    }

    syncOnboardingIconMenu(s);
}

// 同步设置页「按钮图标」页签的来源下拉、内置/自定义下拉与对应面板（双向保持一致）
function syncIconSourcePanel(settings) {
    const sourceSelect = document.getElementById(Constants.ID_ICON_SOURCE_SELECT);
    if (!sourceSelect) return;

    const key = getIconSourceKey(settings);
    if (sourceSelect.value !== key) sourceSelect.value = key;
    // 始终通知自定义下拉框刷新文案与左侧真实头像/内置图标
    sourceSelect.dispatchEvent(new Event('qr:sync'));

    [
        ['builtin', Constants.ID_PANEL_BUILTIN],
        ['character', Constants.ID_PANEL_CHARACTER],
        ['user', Constants.ID_PANEL_USER],
        ['custom', Constants.ID_PANEL_CUSTOM],
    ].forEach(([panelKey, panelId]) => {
        document.getElementById(panelId)?.classList.toggle('active', panelKey === key);
    });

    const builtinType = getSelectedBuiltinIconType(settings);
    const ddBuiltin = document.getElementById(Constants.ID_BUILTIN_DROPDOWN);
    if (ddBuiltin) {
        if (ddBuiltin.value !== builtinType) ddBuiltin.value = builtinType;
        ddBuiltin.dispatchEvent(new Event('qr:sync'));
    }
    updateBuiltinPreview(builtinType);

    const ddCustom = document.getElementById(Constants.ID_CUSTOM_DROPDOWN);
    if (ddCustom) {
        const targetCustomUrl = settings.customIconUrl || '';
        if (ddCustom.value !== targetCustomUrl) ddCustom.value = targetCustomUrl;
        ddCustom.dispatchEvent(new Event('qr:sync'));
    }

    if (key === 'character') {
        updateCharacterPreview();
    } else if (key === 'user') {
        updateUserPreview();
    } else if (key === 'custom') {
        updateCustomPreview(settings.customIconUrl || '');
    }
}

// 校验并安全转义背景图 URL，防止注入破坏 CSS 变量
export function formatSafeCssImageUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\r\n<>]/.test(trimmed)) return '';

    const allowedProtocol = /^(https?:\/\/|\/|\.\/|characters\/|data:image\/|blob:)/i.test(trimmed);
    if (!allowedProtocol) return '';

    const escaped = trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `url("${escaped}")`;
}

function getThemeDisplayLabel(themeValue) {
    for (const group of Constants.UI_THEME_GROUPS) {
        const match = group.themes.find((t) => t.value === themeValue);
        if (match) return translate(match.defaultLabel, match.i18nKey);
    }
    return translate('默认', 'qra_theme_default');
}

// 设置面板 HTML
export function createSettingsHtml() {
    return `
    <div id="${Constants.ID_SETTINGS_CONTAINER}" class="extension-settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <div style="display:flex; align-items:center;">
                    <b data-i18n="qra_plugin_name">QR助手</b>
                    <span id="${Constants.ID_NEW_VERSION_BADGE}" class="qr-new-badge">NEW</span>
                </div>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down"></div>
            </div>
            <div class="inline-drawer-content">

                <!-- 菜单栏 -->
                <div id="${Constants.ID_SETTINGS_TAB_BAR}" class="qr-settings-tab-bar">
                    <!-- 滑块元素 -->
                    <div class="qr-tab-glider"></div>

                    <div class="qr-settings-tab-item active" data-tab="${Constants.ID_PAGE_MAIN}" id="${Constants.ID_TAB_MAIN}">
                        <i class="fa-solid fa-cog"></i> <span data-i18n="qra_tab_main">主设置</span>
                    </div>
                    <div class="qr-settings-tab-item" data-tab="${Constants.ID_PAGE_WHITELIST}" id="${Constants.ID_TAB_WHITELIST}">
                        <i class="fa-solid fa-list-check"></i> <span data-i18n="qra_tab_whitelist">白名单</span>
                    </div>
                    <div class="qr-settings-tab-item" data-tab="${Constants.ID_PAGE_THEME}" id="${Constants.ID_TAB_THEME}">
                        <i class="fa-solid fa-palette"></i> <span data-i18n="qra_tab_theme">UI主题</span>
                    </div>
                    <div class="qr-settings-tab-item" data-tab="${Constants.ID_PAGE_ICON}" id="${Constants.ID_TAB_ICON}">
                        <i class="fa-solid fa-icons"></i> <span data-i18n="qra_tab_icon">按钮图标</span>
                    </div>
                </div>

                <!-- 1. 主设置页面 -->
                <div id="${Constants.ID_PAGE_MAIN}" class="qr-settings-page active">
                    <!-- 版本检测行 -->
                    <div class="qr-version-row">
                        <span><span data-i18n="qra_label_current_version">当前版本:</span> <span id="${Constants.ID_VERSION_DISPLAY}">...</span></span>
                        <button id="${Constants.ID_BTN_CHECK_UPDATE}" class="menu_button qr-update-btn"><span data-i18n="qra_btn_check_update">检查更新</span></button>
                    </div>

                    <div class="flex-container flexGap5">
                        <select id="${Constants.ID_SETTINGS_ENABLED_DROPDOWN}" class="text_pole" style="width: 100%;">
                            <option value="true" data-i18n="qra_opt_enable">启用插件</option>
                            <option value="false" data-i18n="qra_opt_disable">禁用插件</option>
                        </select>
                    </div>

                    <div style="margin-top: 12px; display: flex; flex-direction: column; gap: 2px;">

                        <!-- 自动伸缩卡片 -->
                        <div class="qr-setting-card">
                            <div class="qr-setting-text">
                                <h3 style="display: flex; align-items: center; gap: 5px;">
                                    <span data-i18n="qra_card_autoshrink_title">按钮自动折叠</span>
                                    <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="autoshrink" style="cursor: pointer; color: #999; font-size: 14px;" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                </h3>
                                <p data-i18n="qra_card_autoshrink_desc">自动折叠聊天输入框上方的按钮区域</p>
                            </div>
                            <label class="qr-toggle">
                                <input type="checkbox" id="${Constants.ID_AUTO_SHRINK_CHECKBOX}">
                                <span class="qr-slider"></span>
                            </label>
                        </div>

                        <!-- 合并按钮卡片 -->
                        <div class="qr-setting-card">
                            <div class="qr-setting-text">
                                <h3 style="display: flex; align-items: center; gap: 5px;">
                                    <span data-i18n="qra_card_combined_title">合并快速回复</span>
                                    <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="combined" style="cursor: pointer; color: #999; font-size: 14px;" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                </h3>
                                <p data-i18n="qra_card_combined_desc">让输入框上方的所有的按钮都紧贴再一块</p>
                            </div>
                            <label class="qr-toggle">
                                <input type="checkbox" id="${Constants.ID_COMBINED_BUTTONS_CHECKBOX}">
                                <span class="qr-slider"></span>
                            </label>
                        </div>

                        <!-- 菜单分组排序卡片 -->
                        <div class="qr-setting-card">
                            <div class="qr-setting-text">
                                <h3 style="display: flex; align-items: center; gap: 5px;">
                                    <span data-i18n="qra_card_sort_title">菜单按钮排序</span>
                                    <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="sort" style="cursor: pointer; color: #999; font-size: 14px;" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                </h3>
                                <p data-i18n="qra_card_sort_desc">允许对菜单按钮进行自定义排序</p>
                            </div>
                            <button id="${Constants.ID_BTN_OPEN_SORT}" class="qr-card-btn" data-i18n="qra_btn_settings">
                                设置
                            </button>
                        </div>

                        <!-- 使用说明卡片 -->
                        <div class="qr-setting-card">
                            <div class="qr-setting-text">
                                <h3 data-i18n="qra_card_help_title">插件使用说明</h3>
                                <p data-i18n="qra_card_help_desc">查看关于本插件的详细功能介绍与帮助</p>
                            </div>
                            <button id="${Constants.ID_BTN_OPEN_HELP}" class="qr-card-btn" data-i18n="qra_btn_open">
                                打开
                            </button>
                        </div>

                        ${Constants.DEBUG_MODE ? `
                        <!-- 系统日志卡片（仅 DEBUG_MODE 开启时显示） -->
                        <div class="qr-setting-card" style="align-items: flex-start;">
                            <div class="qr-setting-text" style="padding-top: 5px;">
                                <h3 data-i18n="qra_card_log_title">系统日志</h3>
                                <p data-i18n="qra_card_log_desc">查看插件运行状态、排查问题或导出日志报告</p>
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 5px; min-width: 140px;">
                                <select id="qr-log-level-select" class="text_pole" style="width: 100%;">
                                    <option value="0" data-i18n="qra_log_level_debug">DEBUG (全部)</option>
                                    <option value="1" data-i18n="qra_log_level_info">INFO (常规)</option>
                                    <option value="2" data-i18n="qra_log_level_warn">WARN (仅警告)</option>
                                    <option value="3" data-i18n="qra_log_level_error">ERROR (仅错误)</option>
                                </select>
                                <button id="qr-view-logs-btn" class="menu_button" style="width: auto; align-self: stretch;" data-i18n="qra_btn_view_logs">查看日志</button>
                                <button id="qr-download-logs-panel-btn" class="menu_button" style="width: auto; align-self: stretch;" data-i18n="qra_btn_download_logs">下载日志</button>
                            </div>
                        </div>
                        ` : ''}

                    </div>
                </div>

                <!-- 2. 白名单管理页面 (内嵌) -->
                <div id="${Constants.ID_PAGE_WHITELIST}" class="qr-settings-page">
                    <div class="qr-whitelist-inline-container">
                        <div class="qr-whitelist-col">
                            <label data-i18n="qra_whitelist_hidden">收纳列表 (隐藏)</label>
                            <div id="qrq-non-whitelisted-list" class="qrq-whitelist-list"></div>
                        </div>
                        <div class="qr-whitelist-col">
                            <label data-i18n="qra_whitelist_visible">白名单列表 (显示)</label>
                            <div id="qrq-whitelisted-list" class="qrq-whitelist-list"></div>
                        </div>
                    </div>

                    <!-- 底部说明区域 -->
                    <div id="${Constants.ID_WHITELIST_HELP_BOX}" class="qr-whitelist-help-box">
                        <p data-i18n="qra_whitelist_help_p1"><strong>直接点击上方列表中的选项即可将对应选项按钮移动到另一侧列表中。</strong></p>
                        <p data-i18n="qra_whitelist_help_p2"><strong>在白名单列表中的选项的按钮将保留在聊天输入框上方，不会显示在QR助手的菜单面板中，而在收纳列表中的选项按钮则会出现菜单面板中，不出现在聊天输入框上方。</strong></p>
                        <p data-i18n="qra_whitelist_help_p3">手机用户长摁列表中对应的QR或脚本选项，可以查看该选项具体的来源和作用域。</p>
                        <p data-i18n="qra_whitelist_help_p4">此外，<i class="fa-solid fa-sun"></i> 表示为小白X脚本，<i class="fa-solid fa-star"></i> 表示为QR，<i class="fa-solid fa-moon"></i> 表示为酒馆助手脚本，而 <i class="fa-solid fa-puzzle-piece"></i> 表示为酒馆插件。</p>
                    </div>
                </div>

                <!-- 3. UI 主题页面 -->
                <div id="${Constants.ID_PAGE_THEME}" class="qr-settings-page">
                    <!-- 主题选择 + 内嵌实时预览统一舞台卡 -->
                    <div class="qr-theme-hero-card">
                        <div class="qr-theme-row">
                            <label for="${Constants.ID_UI_THEME_DROPDOWN}">
                                <i class="fa-solid fa-palette qr-theme-row-icon" aria-hidden="true"></i>
                                <span data-i18n="qra_label_ui_theme">UI 主题</span>
                            </label>
                            <select id="${Constants.ID_UI_THEME_DROPDOWN}" class="text_pole" style="flex:1;">
                                ${buildThemeOptionsHtml(Constants.UI_THEMES.LIGHT, { useDataI18n: true })}
                            </select>
                        </div>

                        <!-- 内嵌实时预览框 -->
                        <div id="${Constants.ID_THEME_PREVIEW_STAGE}" class="qr-theme-preview-stage">
                            <div class="qr-theme-preview-caption">
                                <span><i class="fa-solid fa-wand-magic-sparkles"></i> <span data-i18n="qra_preview_live_label">实时预览</span></span>
                                <div class="qr-theme-preview-tags" id="qr-assistant-preview-tags"></div>
                            </div>
                            <div id="${Constants.ID_THEME_PREVIEW_MENU}" class="qr-preview-menu">
                                <div class="qr-body-container">
                                    <div class="column column-left">
                                        <div class="action-list">
                                            <div class="qr-action-group">
                                                <button type="button" class="action-item group-start" tabindex="-1"><span data-i18n="qra_preview_sample_script_1">状态栏脚本</span></button>
                                                <button type="button" class="action-item group-middle" tabindex="-1"><span data-i18n="qra_preview_sample_script_2">记忆总结</span></button>
                                                <button type="button" class="action-item group-end" tabindex="-1"><span data-i18n="qra_preview_sample_script_3">世界书常用</span></button>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="column column-right">
                                        <div class="action-list">
                                            <div class="qr-action-group">
                                                <button type="button" class="action-item group-start" tabindex="-1"><span data-i18n="qra_preview_sample_qr_1">继续剧情</span></button>
                                                <button type="button" class="action-item group-end" tabindex="-1"><span data-i18n="qra_preview_sample_qr_2">内心独白</span></button>
                                            </div>
                                            <button type="button" class="action-item" tabindex="-1"><span data-i18n="qra_preview_sample_qr_3">场景描写</span></button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 外观设置区：第一行为菜单面板背景，下方为毛玻璃与聊天背景模糊 -->
                    <div class="qr-theme-appearance-section">
                        <!-- 第一行：菜单面板背景（样式与弹窗对齐 Context-Using） -->
                        <div class="qr-theme-opt-card qr-panel-bg-card">
                            <div class="qr-panel-bg-card-top">
                                <div class="qr-theme-opt-main">
                                    <div class="qr-setting-text">
                                        <h3 class="qr-theme-opt-heading">
                                            <span data-i18n="qra_card_panel_bg_heading">设置菜单面板背景</span>
                                            <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="panelBg" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                        </h3>
                                    </div>
                                </div>
                                <div class="qr-panel-bg-mode-wrap">
                                    <button type="button" id="${Constants.ID_PANEL_BG_MODE_TRIGGER}" class="qr-panel-bg-trigger" aria-haspopup="menu" aria-expanded="false" data-i18n="[title]qra_card_panel_bg_title" title="菜单面板背景">
                                        <span class="qr-panel-bg-trigger-content"></span>
                                        <i class="fa-solid fa-chevron-down qr-panel-bg-trigger-arrow" aria-hidden="true"></i>
                                    </button>
                                    <div id="${Constants.ID_PANEL_BG_MODE_MENU}" class="qr-panel-bg-menu" role="menu" hidden>
                                        <button type="button" class="qr-panel-bg-menu-item" role="menuitemradio" aria-checked="false" data-bg-mode="${Constants.PANEL_BG_MODES.NONE}">
                                            <span class="qr-panel-bg-menu-item-visual"></span><span data-i18n="qra_panel_bg_none_option">不设置背景图（纯色背景）</span>
                                        </button>
                                        <button type="button" class="qr-panel-bg-menu-item" role="menuitemradio" aria-checked="false" data-bg-mode="${Constants.PANEL_BG_MODES.CHARACTER}">
                                            <span class="qr-panel-bg-menu-item-visual"></span><span data-i18n="qra_panel_bg_character_option">当前角色卡作为背景图</span>
                                        </button>
                                        <button type="button" class="qr-panel-bg-menu-item" role="menuitemradio" aria-checked="false" data-bg-mode="${Constants.PANEL_BG_MODES.USER}">
                                            <span class="qr-panel-bg-menu-item-visual"></span><span data-i18n="qra_panel_bg_user_option">当前User头像作为背景图</span>
                                        </button>
                                        <button type="button" class="qr-panel-bg-menu-item" role="menuitemradio" aria-checked="false" data-bg-mode="${Constants.PANEL_BG_MODES.CUSTOM}">
                                            <span class="qr-panel-bg-menu-item-visual"></span><span data-i18n="qra_panel_bg_custom_option">上传自定义图片（图床链接）</span>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <!-- 自定义模式下显示：当前链接摘要 + 修改按钮 + 已保存图标快捷复用 -->
                            <div id="${Constants.ID_PANEL_BG_CUSTOM_WRAPPER}" class="qr-panel-bg-custom-panel">
                                <div class="qr-panel-bg-custom-bar">
                                    <div class="qr-panel-bg-custom-summary">
                                        <img id="${Constants.ID_PANEL_BG_CUSTOM_THUMB}" class="qr-panel-bg-custom-thumb" alt="" hidden>
                                        <span id="${Constants.ID_PANEL_BG_CUSTOM_LABEL}" class="qr-panel-bg-custom-label"></span>
                                    </div>
                                    <button type="button" id="${Constants.ID_PANEL_BG_EDIT_BTN}" class="qr-panel-bg-edit-btn">
                                        <i class="fa-solid fa-pen"></i>
                                        <span data-i18n="qra_panel_bg_edit_url">修改链接</span>
                                    </button>
                                </div>
                                <div id="${Constants.ID_PANEL_BG_QUICK_PICKS}" class="qr-bg-quick-picks"></div>
                            </div>
                        </div>

                        <!-- 第二行：毛玻璃与聊天背景模糊（宽屏双列并排，窄屏自动单列） -->
                        <div class="qr-theme-toggle-grid">
                            <!-- 菜单毛玻璃效果 -->
                            <div class="qr-theme-opt-card qr-theme-toggle-card">
                                <div class="qr-theme-opt-main">
                                    <div class="qr-setting-text">
                                        <h3 class="qr-theme-opt-heading">
                                            <span data-i18n="qra_card_panel_glass_title">菜单毛玻璃效果</span>
                                            <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="panelGlass" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                        </h3>
                                        <p data-i18n="qra_card_panel_glass_desc">为菜单面板增加毛玻璃样式</p>
                                    </div>
                                </div>
                                <label class="qr-toggle">
                                    <input type="checkbox" id="${Constants.ID_PANEL_GLASS_CHECKBOX}">
                                    <span class="qr-slider"></span>
                                </label>
                            </div>

                            <!-- 聊天背景模糊效果 -->
                            <div class="qr-theme-opt-card qr-theme-toggle-card">
                                <div class="qr-theme-opt-main">
                                    <div class="qr-setting-text">
                                        <h3 class="qr-theme-opt-heading">
                                            <span data-i18n="qra_card_backdrop_title">聊天背景模糊效果</span>
                                            <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="backdrop" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                        </h3>
                                        <p data-i18n="qra_card_backdrop_desc">菜单打开时，聊天背景模糊化</p>
                                    </div>
                                </div>
                                <label class="qr-toggle">
                                    <input type="checkbox" id="${Constants.ID_BACKDROP_ENABLED_CHECKBOX}">
                                    <span class="qr-slider"></span>
                                </label>
                            </div>
                        </div>

                        <!-- 第三行：快速外观设置栏开关 -->
                        <div class="qr-theme-opt-card qr-theme-toggle-card qr-theme-quick-appearance-card">
                            <div class="qr-theme-opt-main">
                                <div class="qr-setting-text">
                                    <h3 class="qr-theme-opt-heading">
                                        <span data-i18n="qra_card_quick_appearance_title">快速外观设置</span>
                                        <i class="fa-solid fa-circle-question qr-setting-help-icon" data-help="quickAppearance" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                                    </h3>
                                    <p data-i18n="qra_card_quick_appearance_desc">开启后在菜单面板顶部显示快速外观设置栏</p>
                                </div>
                            </div>
                            <label class="qr-toggle">
                                <input type="checkbox" id="${Constants.ID_QUICK_APPEARANCE_CHECKBOX}">
                                <span class="qr-slider"></span>
                            </label>
                        </div>
                    </div>
                </div>

                <!-- 4. 图标设置页面 -->
                <div id="${Constants.ID_PAGE_ICON}" class="qr-settings-page">
                    <!-- 注意：弹窗遮罩已移至 body 根节点，不再此处 -->

                    <div class="qr-icon-settings-layout">
                        <!-- 顶部切换栏 -->
                        <div class="qr-icon-top-bar">
                            <select id="${Constants.ID_ICON_SOURCE_SELECT}" class="text_pole" style="flex:1;">
                                <option value="builtin" data-i18n="qra_icon_source_builtin">内置图标</option>
                                <option value="character" data-i18n="qra_icon_source_character">当前角色卡</option>
                                <option value="user" data-i18n="qra_icon_source_user">当前User头像</option>
                                <option value="custom" data-i18n="qra_icon_source_custom">自定义图标</option>
                            </select>
                        </div>

                        <!-- 内容显示区 -->
                        <div class="qr-icon-content">

                            <!-- A. 内置图标面板 -->
                            <div id="${Constants.ID_PANEL_BUILTIN}" class="qr-icon-panel active">
                                <!-- 修改方向为 row，添加垂直居中 -->
                                <div style="display:flex; flex-direction:row; gap:5px; align-items:center;">
									<label style="font-weight:bold; min-width: 70px;" data-i18n="qra_label_btn_icon">按钮图标:</label>
                                    <select id="${Constants.ID_BUILTIN_DROPDOWN}" class="text_pole" style="flex:1;">
                                        <option value="${Constants.ICON_TYPES.ROCKET}" data-i18n="qra_icon_rocket">小火箭</option>
                                        <option value="${Constants.ICON_TYPES.BOLT}" data-i18n="qra_icon_bolt">六芒星</option>
                                        <option value="${Constants.ICON_TYPES.COMMENT}" data-i18n="qra_icon_comment">调色盘</option>
                                        <option value="${Constants.ICON_TYPES.STAR}" data-i18n="qra_icon_star">星月</option>
                                        <option value="${Constants.ICON_TYPES.FAN}" data-i18n="qra_icon_fan">风车</option>
                                        <option value="${Constants.ICON_TYPES.PENCIL}" data-i18n="qra_icon_pencil">小铅笔</option>
                                        <option value="${Constants.ICON_TYPES.BOOK}" data-i18n="qra_icon_book">书本</option>
                                        <option value="${Constants.ICON_TYPES.MUG}" data-i18n="qra_icon_mug">热咖啡</option>
                                        <option value="${Constants.ICON_TYPES.CROWN}" data-i18n="qra_icon_crown">皇冠</option>
                                        <option value="${Constants.ICON_TYPES.GEM}" data-i18n="qra_icon_gem">钻石</option>
                                        <option value="${Constants.ICON_TYPES.HEADPHONES}" data-i18n="qra_icon_headphones">耳机</option>
                                    </select>
                                </div>
                                <div class="qr-icon-preview-box" id="${Constants.ID_BUILTIN_PREVIEW}">
                                    <!-- JS 填充 -->
                                    <i class="fa-solid fa-star-and-crescent"></i>
                                    <span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>
                                </div>
                                <!-- 图标大小控制 -->
                                <div style="display:flex; flex-direction:column; gap:5px;">
                                    <div style="display:flex; flex-direction:row; gap:5px; align-items:center;">
                                        <label style="font-weight:bold; min-width: 70px;" data-i18n="qra_label_icon_size">图标大小:</label>
                                        <select id="${Constants.ID_BUILTIN_SIZE_SELECT}" class="text_pole" style="flex:1;">
                                            <option value="match" data-i18n="qra_opt_size_match">与发送按钮保持一致大小</option>
                                            <option value="custom" data-i18n="qra_opt_size_custom">自定义内置图标大小</option>
                                        </select>
                                    </div>
                                    <div id="${Constants.ID_BUILTIN_SIZE_INPUT}-wrapper" style="display:none; flex-direction:row; gap:5px; align-items:center;">
                                        <label style="font-weight:bold; min-width: 70px;" data-i18n="qra_label_size_em">大小 (em):</label>
                                        <input type="number" id="${Constants.ID_BUILTIN_SIZE_INPUT}" class="text_pole" style="flex:1;" step="0.1" min="0.1" placeholder="例如: 1.5">
                                    </div>
                                </div>
                            </div>

                            <!-- A2. 当前角色卡面板 -->
                            <div id="${Constants.ID_PANEL_CHARACTER}" class="qr-icon-panel">
                                <p style="text-align:center; opacity:0.6; font-size:13px; margin:0;" data-i18n="qra_char_desc">显示当前聊天角色的头像作为按钮图标，切换聊天时自动更新</p>
                                <div class="qr-icon-preview-box" id="${Constants.ID_PANEL_CHARACTER}-preview">
                                    <span data-i18n="qra_char_no_avatar">无角色头像</span>
                                    <span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>
                                </div>
                                <!-- 头像旋转控制开关 -->
                                <div style="margin-top: 15px; border-top: 1px solid var(--SmartThemeBorderColor, rgba(255,255,255,0.1)); padding-top: 10px; display: flex; justify-content: space-between; align-items: center;">
                                    <span style="font-size: 13px;" data-i18n="qra_char_avatar_rotation">开启头像旋转动画</span>
                                    <label class="qr-toggle">
                                        <input type="checkbox" id="qr-toggle-avatar-rotation">
                                        <span class="qr-slider"></span>
                                    </label>
                                </div>
                            </div>

                            <!-- A3. 当前User头像面板 -->
                            <div id="${Constants.ID_PANEL_USER}" class="qr-icon-panel">
                                <p style="text-align:center; opacity:0.6; font-size:13px; margin:0;" data-i18n="qra_user_desc">显示当前用户（Persona）的头像作为按钮图标，切换 Persona 时自动更新</p>
                                <div class="qr-icon-preview-box" id="${Constants.ID_PANEL_USER}-preview">
                                    <span data-i18n="qra_user_no_avatar">无User头像</span>
                                    <span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>
                                </div>
                                <!-- 头像旋转控制开关 -->
                                <div style="margin-top: 15px; border-top: 1px solid var(--SmartThemeBorderColor, rgba(255,255,255,0.1)); padding-top: 10px; display: flex; justify-content: space-between; align-items: center;">
                                    <span style="font-size: 13px;" data-i18n="qra_char_avatar_rotation">开启头像旋转动画</span>
                                    <label class="qr-toggle">
                                        <input type="checkbox" id="qr-toggle-user-avatar-rotation">
                                        <span class="qr-slider"></span>
                                    </label>
                                </div>
                            </div>

                            <!-- B. 自定义图标面板 -->
                            <div id="${Constants.ID_PANEL_CUSTOM}" class="qr-icon-panel">
                                <!-- 修改方向为 row，添加垂直居中 -->
                                <div style="display:flex; flex-direction:row; gap:5px; align-items:center;">
                                <label style="font-weight:bold; min-width: 70px;" data-i18n="qra_label_btn_icon">按钮图标:</label>
                                    <select id="${Constants.ID_CUSTOM_DROPDOWN}" class="text_pole" style="flex:1;">
                                        <option value="" data-i18n="qra_custom_placeholder">-- 请选择或新增 --</option>
                                    </select>
                                </div>

                                <div class="qr-icon-preview-box" id="${Constants.ID_CUSTOM_PREVIEW}">
                                    <span data-i18n="qra_custom_no_icon">无图标</span>
                                    <span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>
                                </div>

                                <div class="qr-icon-actions">
                                    <button id="${Constants.ID_BTN_MANAGE_CUSTOM}" class="menu_button">
                                        <i class="fa-solid fa-list"></i> <span data-i18n="qra_btn_manage_icons">管理图标</span>
                                    </button>
                                    <button id="${Constants.ID_BTN_ADD_CUSTOM}" class="menu_button">
                                        <i class="fa-solid fa-plus"></i> <span data-i18n="qra_btn_add_icon">新增图标</span>
                                    </button>
                                </div>
                            </div>

                        </div>
                    </div>
                </div>

            </div>
        </div>
    </div>`;
}

// --- 弹窗 HTML 生成器 ---
function createManageModalHtml(savedIcons) {
    let listHtml = '';
    if (savedIcons && savedIcons.length > 0) {
        savedIcons.forEach((icon, index) => {
            // 获取大小，如果没有则显示默认 1.2
            const sizeDisplay = icon.size || '1.2';

            listHtml += `
            <div class="qr-manage-item" data-index="${index}">
                <!-- 图标预览 -->
                <img src="${icon.url}" onerror="this.src=''">

                <!-- 名称与详情区域 -->
                <div style="flex:1; overflow:hidden; display:flex; flex-direction:column; justify-content:center;">
                    <span class="qr-manage-name" title="${icon.name}" style="font-weight:bold; font-size:14px;">${icon.name}</span>
                </div>

                <!-- 操作按钮 -->
                <div class="qr-manage-actions">
                    <!-- 改为调用 editIcon -->
                    <button class="qr-icon-btn edit" title="${translate('编辑', 'qra_title_edit')}" onclick="window.quickReplyMenu.editIcon(${index})">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="qr-icon-btn delete" title="${translate('删除', 'qra_title_delete')}" onclick="window.quickReplyMenu.deleteIcon(${index})">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>`;
        });
    } else {
        listHtml = `<div style="text-align:center; padding:20px; color:#888;" data-i18n="qra_no_saved_icons">暂无保存的图标</div>`;
    }

    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_MANAGE}">
        <div class="qr-modal-header" data-i18n="qra_modal_manage_title">管理自定义图标</div>
        <div class="qr-manage-list" id="${Constants.ID_LIST_MANAGE}">
            ${listHtml}
        </div>
        <div class="qr-modal-footer">
            <button id="${Constants.ID_BTN_CLOSE_MANAGE}" class="menu_button" data-i18n="qra_btn_close">关闭</button>
        </div>
    </div>`;
}

function createAddModalHtml() {
    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_ADD}">
        <div class="qr-modal-header" data-i18n="qra_modal_add_title">新增自定义图标</div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_name">名称:</label>
            <input type="text" id="${Constants.ID_INPUT_ADD_NAME}" class="text_pole" placeholder="例如: 派蒙" data-i18n="[placeholder]qra_placeholder_name">
        </div>

        <div class="qr-input-group">
            <div style="display:flex; justify-content:space-between;">
                <label data-i18n="qra_label_icon_url">图标 URL:</label>
                <a href="https://catbox.moe/" target="_blank" class="qr-upload-link" title="前往 Catbox 上传图片">
                    <i class="fa-solid fa-cloud-arrow-up"></i> <span data-i18n="qra_link_image_host">免费图床</span>
                </a>
            </div>
            <input type="text" id="${Constants.ID_INPUT_ADD_URL}" class="text_pole" placeholder="输入图片的图床链接" data-i18n="[placeholder]qra_placeholder_url">
        </div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_icon_size_hint">图标大小 (默认值1.2表示与发送按钮保持一致大小。因此非必要请不要修改该值，除非您确实想要强制调大或调小该图标):</label>
            <input type="number" id="${Constants.ID_INPUT_ADD_SIZE}" class="text_pole" value="1.2" step="0.1" min="0.1" placeholder="例如: 1.2">
        </div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_preview">预览:</label>
            <div class="qr-icon-preview-box" id="${Constants.ID_PREVIEW_ADD}" style="min-height:80px; font-size:1.5em;">
                <span>Wait...</span>
            </div>
        </div>

        <div class="qr-modal-footer">
            <button id="${Constants.ID_BTN_SAVE_NEW}" class="menu_button primary" data-i18n="qra_btn_save">保存</button>
            <button class="menu_button" onclick="document.getElementById('${Constants.ID_MODAL_OVERLAY}').classList.remove('visible')" data-i18n="qra_btn_cancel">取消</button>
        </div>
    </div>`;
}

function createEditModalHtml(icon) {
    // 复用 Constants 中的 ID，因为弹窗是互斥的，不会冲突
    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_ADD}">
        <div class="qr-modal-header" data-i18n="qra_modal_edit_title">编辑图标</div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_name">名称:</label>
            <input type="text" id="${Constants.ID_INPUT_ADD_NAME}" class="text_pole" value="${icon.name}">
        </div>

        <div class="qr-input-group">
            <div style="display:flex; justify-content:space-between;">
                <label data-i18n="qra_label_icon_url">图标 URL:</label>
            </div>
            <input type="text" id="${Constants.ID_INPUT_ADD_URL}" class="text_pole" value="${icon.url}">
        </div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_icon_size_hint">图标大小 (默认值1.2表示与发送按钮保持一致大小。因此非必要请不要修改该值，除非您确实想要强制调大或调小该图标):</label>
            <input type="number" id="${Constants.ID_INPUT_ADD_SIZE}" class="text_pole" value="${icon.size || '1.2'}" step="0.1" min="0.1">
        </div>

        <div class="qr-input-group">
            <label data-i18n="qra_label_preview">预览:</label>
            <div class="qr-icon-preview-box" id="${Constants.ID_PREVIEW_ADD}" style="min-height:80px; font-size:1.5em;">
                <img src="${icon.url}" style="height: ${icon.size || '1.2'}em;">
            </div>
        </div>

        <div class="qr-modal-footer">
            <button id="qr-btn-save-edit" class="menu_button primary" data-i18n="qra_btn_save_changes">保存修改</button>
            <button id="qr-btn-cancel-edit" class="menu_button" data-i18n="qra_btn_back">返回</button>
        </div>
    </div>`;
}

export function handleSettingsChange(event) {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const id = event.target.id;
    const val = event.target.value;

    if (id === Constants.ID_SETTINGS_ENABLED_DROPDOWN) {
        settings.enabled = val === 'true';
        if (settings.enabled) {
            document.body.classList.add('qra-enabled');
            document.body.classList.remove('qra-disabled');
            const btn = document.getElementById(Constants.ID_ROCKET_BUTTON);
            if (btn) btn.style.display = 'flex';
        } else {
            document.body.classList.remove('qra-enabled');
            document.body.classList.add('qra-disabled');
            const btn = document.getElementById(Constants.ID_ROCKET_BUTTON);
            if (btn) btn.style.display = 'none';
        }
        applyWhitelistDOMChanges();
    }
    // --- 新版图标逻辑 ---
    else if (id === Constants.ID_BUILTIN_DROPDOWN) {
        settings.iconType = val;
        settings._builtinIconType = val;
        updateBuiltinPreview(val);
        syncAppearanceControls('settings');
    }
    else if (id === Constants.ID_BUILTIN_SIZE_SELECT) {
        const isCustom = val === 'custom';
        const inputWrapper = document.getElementById(`${Constants.ID_BUILTIN_SIZE_INPUT}-wrapper`);
        const sizeInput = document.getElementById(Constants.ID_BUILTIN_SIZE_INPUT);

        if (inputWrapper) {
            inputWrapper.style.display = isCustom ? 'flex' : 'none';
        }

        if (!isCustom) {
            // 切回"与发送按钮保持一致"，备份自定义值到 _customSize
            const existingSize = parseFloat(settings.builtinIconSize);
            if (!isNaN(existingSize) && existingSize > 0) {
                settings._customIconSize = settings.builtinIconSize;
            }
            settings.builtinIconSize = 'match';
            if (sizeInput) sizeInput.value = '';
        } else {
            // 切换到自定义：优先恢复之前备份的自定义值
            const savedCustom = parseFloat(settings._customIconSize);
            if (!isNaN(savedCustom) && savedCustom > 0) {
                settings.builtinIconSize = settings._customIconSize;
                if (sizeInput) sizeInput.value = settings._customIconSize;
            } else {
                const existingSize = parseFloat(settings.builtinIconSize);
                if (!isNaN(existingSize) && existingSize > 0) {
                    if (sizeInput) sizeInput.value = settings.builtinIconSize;
                } else {
                    if (sizeInput) sizeInput.value = '1.2';
                    settings.builtinIconSize = '1.2';
                }
            }
        }
        updateBuiltinPreview(settings.iconType);
    }
    else if (id === Constants.ID_BUILTIN_SIZE_INPUT) {
        const sizeSelect = document.getElementById(Constants.ID_BUILTIN_SIZE_SELECT);
        if (sizeSelect && sizeSelect.value !== 'custom') return; // 仅在自定义模式下响应

        const numVal = parseFloat(val);
        if (!isNaN(numVal) && numVal > 0) {
            settings.builtinIconSize = val;
        } else {
            // 无效输入（负数、0、字母、空），回退到 match
            settings.builtinIconSize = 'match';
            if (sizeSelect) sizeSelect.value = 'match';
            const inputWrapper = document.getElementById(`${Constants.ID_BUILTIN_SIZE_INPUT}-wrapper`);
            if (inputWrapper) inputWrapper.style.display = 'none';
        }
        updateBuiltinPreview(settings.iconType);
    }
    else if (id === Constants.ID_CUSTOM_DROPDOWN) {
        const selectedUrl = val;
        settings.customIconUrl = selectedUrl;
        settings.iconType = Constants.ICON_TYPES.CUSTOM;
        updateCustomPreview(selectedUrl);
        syncAppearanceControls('settings');
    }
    else if (id === Constants.ID_AUTO_SHRINK_CHECKBOX) {
        settings.autoShrinkEnabled = event.target.checked;
        if (settings.autoShrinkEnabled) injectAutoShrinkStyle();
        else removeAutoShrinkStyle();
    }
    else if (id === Constants.ID_BACKDROP_ENABLED_CHECKBOX) {
        settings.enableBackdrop = event.target.checked;
        syncAppearanceControls('settings');
    }
    else if (id === Constants.ID_COMBINED_BUTTONS_CHECKBOX) {
        if (window.quickReplyApi && window.quickReplyApi.settings) {
            window.quickReplyApi.settings.isCombined = event.target.checked;
            window.quickReplyApi.settings.save();
            const origCheckbox = document.getElementById('qr--isCombined');
            if (origCheckbox) {
                origCheckbox.checked = event.target.checked;
            }
        }
    }
    else if (id === Constants.ID_UI_THEME_DROPDOWN) {
        applyThemeWithRipple(val, {
            afterFinish: () => syncAppearanceControls('settings'),
        });
        return;
    }
    else if (id === Constants.ID_PANEL_GLASS_CHECKBOX) {
        settings.panelGlassEnabled = event.target.checked;
        applyThemeStyles();
        syncAppearanceControls('settings');
        saveSettings();
        return;
    }
    else if (id === Constants.ID_QUICK_APPEARANCE_CHECKBOX) {
        const enabled = Boolean(event.target.checked);
        settings.showQuickAppearanceHeader = enabled;
        if (enabled) {
            settings.onboardingHeaderCollapsed = false;
        } else {
            settings.onboardingHeaderVersion = Constants.ONBOARDING_HEADER_VERSION;
            settings.firstTimeSetupPending = false;
        }
        syncOnboardingHeaderUI();
        saveSettings();
        return;
    }

    updateIconDisplay();
    saveSettings();
}

export function saveSettings() {
    const context = window.SillyTavern?.getContext();
    if (context && typeof context.saveSettingsDebounced === 'function') {
        context.saveSettingsDebounced();
    } else {
        Logger.warn(LogCategory.SYSTEM, '保存设置函数未找到');
    }
}

export function loadAndApplySettings() {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];

    const setVal = (id, v) => { const el = document.getElementById(id); if(el) el.value = v; };
    setVal(Constants.ID_SETTINGS_ENABLED_DROPDOWN, settings.enabled);
    setVal(Constants.ID_UI_THEME_DROPDOWN, settings.uiTheme || Constants.UI_THEMES.LIGHT);

    const panelGlassCheck = document.getElementById(Constants.ID_PANEL_GLASS_CHECKBOX);
    if (panelGlassCheck) panelGlassCheck.checked = Boolean(settings.panelGlassEnabled);

    const shrink = document.getElementById(Constants.ID_AUTO_SHRINK_CHECKBOX);
    if(shrink) shrink.checked = settings.autoShrinkEnabled;

    const backdropCheck = document.getElementById(Constants.ID_BACKDROP_ENABLED_CHECKBOX);
    if(backdropCheck) backdropCheck.checked = settings.enableBackdrop;

    const quickAppearanceCheck = document.getElementById(Constants.ID_QUICK_APPEARANCE_CHECKBOX);
    if (quickAppearanceCheck) quickAppearanceCheck.checked = shouldShowOnboardingHeader(settings);

    const combinedCheck = document.getElementById(Constants.ID_COMBINED_BUTTONS_CHECKBOX);
    if (combinedCheck) {
        combinedCheck.checked = window.quickReplyApi?.settings?.isCombined || false;
    }

    // --- 新 UI 初始化 ---
    refreshCustomDropdown();
    refreshPanelBgQuickPicks();

    const isCustom = settings.iconType === Constants.ICON_TYPES.CUSTOM;
    const isCharacter = settings.iconType === Constants.ICON_TYPES.CHARACTER_CARD;
    const isUser = settings.iconType === Constants.ICON_TYPES.USER_AVATAR;
    const isBuiltin = !isCustom && !isCharacter && !isUser;
    const sourceSelect = document.getElementById(Constants.ID_ICON_SOURCE_SELECT);
    const panelBuiltin = document.getElementById(Constants.ID_PANEL_BUILTIN);
    const panelCustom = document.getElementById(Constants.ID_PANEL_CUSTOM);
    const panelCharacter = document.getElementById(Constants.ID_PANEL_CHARACTER);
    const panelUser = document.getElementById(Constants.ID_PANEL_USER);

    // 设置下拉框值并切换面板
    if (sourceSelect) sourceSelect.value = isCustom ? 'custom' : isCharacter ? 'character' : isUser ? 'user' : 'builtin';

    // 始终恢复所有面板的 DOM 状态，确保切换回来时不会丢失配置
    // 恢复内置图标面板状态
    const builtinIconType = settings._builtinIconType || (isBuiltin ? settings.iconType : Constants.ICON_TYPES.STAR);
    const ddBuiltin = document.getElementById(Constants.ID_BUILTIN_DROPDOWN);
    if(ddBuiltin) ddBuiltin.value = builtinIconType;

    // 恢复内置图标大小设置
    const sizeSelect = document.getElementById(Constants.ID_BUILTIN_SIZE_SELECT);
    const sizeInput = document.getElementById(Constants.ID_BUILTIN_SIZE_INPUT);
    const sizeInputWrapper = document.getElementById(`${Constants.ID_BUILTIN_SIZE_INPUT}-wrapper`);
    const sizeMode = settings.builtinIconSize || 'match';

    if (sizeMode === 'match') {
        if (sizeSelect) sizeSelect.value = 'match';
        if (sizeInput) sizeInput.value = '';
        if (sizeInputWrapper) sizeInputWrapper.style.display = 'none';
    } else {
        if (sizeSelect) sizeSelect.value = 'custom';
        if (sizeInput) sizeInput.value = sizeMode;
        if (sizeInputWrapper) sizeInputWrapper.style.display = 'flex';
    }

    updateBuiltinPreview(builtinIconType);

    // 显示当前激活的面板
    if (isCustom) {
        if(panelCustom) panelCustom.classList.add('active');
        if(panelBuiltin) panelBuiltin.classList.remove('active');
        if(panelCharacter) panelCharacter.classList.remove('active');
        if(panelUser) panelUser.classList.remove('active');
        updateCustomPreview(settings.customIconUrl);
    } else if (isCharacter) {
        if(panelCharacter) panelCharacter.classList.add('active');
        if(panelBuiltin) panelBuiltin.classList.remove('active');
        if(panelCustom) panelCustom.classList.remove('active');
        if(panelUser) panelUser.classList.remove('active');
        updateCharacterPreview();
    } else if (isUser) {
        if(panelUser) panelUser.classList.add('active');
        if(panelBuiltin) panelBuiltin.classList.remove('active');
        if(panelCustom) panelCustom.classList.remove('active');
        if(panelCharacter) panelCharacter.classList.remove('active');
        updateUserPreview();
    } else {
        if(panelBuiltin) panelBuiltin.classList.add('active');
        if(panelCustom) panelCustom.classList.remove('active');
        if(panelCharacter) panelCharacter.classList.remove('active');
        if(panelUser) panelUser.classList.remove('active');
    }

    updateIconDisplay();

    if (settings.autoShrinkEnabled) injectAutoShrinkStyle();
    else removeAutoShrinkStyle();

    if (settings.enabled) {
        document.body.classList.add('qra-enabled');
        document.body.classList.remove('qra-disabled');
    } else {
        document.body.classList.remove('qra-enabled');
        document.body.classList.add('qra-disabled');
    }

    applyThemeStyles();
    setupIconSelectVisuals();
    syncAppearanceControls('init');

    // 初始化滑块位置
    setTimeout(() => {
        updateTabGliderState();
    }, 100); // 略微延迟等待 DOM 渲染布局

    // 刷新更新 UI 状态 (使用缓存或静默检测)
    refreshUpdateUI(false);

    // 初始化白名单说明区域的显隐
    const helpBox = document.getElementById(Constants.ID_WHITELIST_HELP_BOX);
    if (helpBox) {
        helpBox.style.display = settings.hideWhitelistHelp ? 'none' : 'block';
    }

    // --- 应用日志级别设置 ---
    // 默认为 1 (INFO)，兼容旧配置文件
    const savedLevel = settings.logLevel !== undefined ? settings.logLevel : 1;

    // 1. 应用到 Logger 系统
    Logger.setLevel(savedLevel);

    // 2. 回显到 UI 下拉框
    const logSelect = document.getElementById('qr-log-level-select');
    if (logSelect) {
        logSelect.value = savedLevel;
    }

    // 恢复头像旋转开关状态
    const toggleAvatarRotation = document.getElementById('qr-toggle-avatar-rotation');
    if (toggleAvatarRotation) {
        toggleAvatarRotation.checked = settings.enableAvatarRotation || false;
    }
    const toggleUserAvatarRotation = document.getElementById('qr-toggle-user-avatar-rotation');
    if (toggleUserAvatarRotation) {
        toggleUserAvatarRotation.checked = settings.enableAvatarRotation || false;
    }

    // 初始化菜单按钮排序的按钮文本
    const sortBtn = document.getElementById(Constants.ID_BTN_OPEN_SORT);
    if (sortBtn) {
        if (settings.enableCustomSort) {
            sortBtn.textContent = translate('已开启自定义排序模式', 'qra_sort_btn_enabled');
            // 改写为对应翻译 key，避免 removeAttribute('data-i18n') 触发酒馆 i18n.js MutationObserver 空值报错
            sortBtn.setAttribute('data-i18n', 'qra_sort_btn_enabled');
        } else {
            sortBtn.textContent = translate('设置', 'qra_btn_settings');
            sortBtn.setAttribute('data-i18n', 'qra_btn_settings');
        }
    }
}

export function populateWhitelistManagementUI() {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const { scripts, standard } = fetchQuickReplies();
    const all = [...scripts, ...standard];
    
    const map = new Map();
    all.forEach(r => {
        let id;
        let displayName = r.setName || r.label;

        if(r.source === 'JSSlashRunner') {
            id = `JSR::${r.scriptId}`;
        }
        else if(r.source === 'QuickReplyV2') {
            id = `QRV2::${r.setName}`;
        }
        else if(r.source === 'LittleWhiteBox') {
            // 如果是角色任务集，使用统一 ID，并显示特定名称
            if (r.isLwbCharSet) {
                id = 'LWB::Character_Set';
                // 需求：显示为 "小白X-${当前角色名称}"
                // r.setName 在 api.js 中已被设为角色名
                displayName = `小白X-${r.setName}`;
            } else {
                id = `LWB::${r.taskScope}::${r.taskId}`;
                // 需求：显示为 "小白X-${脚本名称}"
                // r.taskId 即为脚本名称
                displayName = `小白X-${r.taskId}`;
            }
        }
        else if(r.source === 'RawDomElement') {
            // 原生第三方按钮的白名单 ID 直接使用它们的 domId
            id = r.domId; // 即 pt-wb-common-button 或 zero-preset-btn
        }

        if(id && !map.has(id)) map.set(id, { name: displayName, scope: r.scope });
    });

    const nonList = document.getElementById('qrq-non-whitelisted-list');
    const wlList = document.getElementById('qrq-whitelisted-list');
    if(!nonList || !wlList) return;
    
    nonList.innerHTML = ''; wlList.innerHTML = '';
    
    map.forEach((data, id) => {
        // 从对象中解构出 name 和保存的 scope
        const { name, scope: savedScope } = data;

        const div = document.createElement('div');
        div.className = 'qrq-whitelist-item';

        // --- 图标映射逻辑 ---
        let iconHtml = '';
        if (id.startsWith('JSR::')) {
            iconHtml = '<i class="fa-solid fa-moon" title="JSR Script"></i>';
        } else if (id.startsWith('LWB::')) {
            iconHtml = '<i class="fa-solid fa-sun" title="XB Task"></i>';
        } else if (id.startsWith('QRV2::')) {
            iconHtml = '<i class="fa-solid fa-star" title="Quick Reply"></i>';
        } else {
            // 给第三方原生插件按钮一个统一的"拼图"图标
            iconHtml = '<i class="fa-solid fa-puzzle-piece" title="Third Party"></i>';
        }

        // 使用 flex 布局对齐图标和文本
        div.innerHTML = `${iconHtml}<span style="flex:1; overflow:hidden; text-overflow:ellipsis;">${name}</span>`;

        div.onclick = () => {
            if (!Array.isArray(settings.whitelist)) settings.whitelist = [];

            const idx = settings.whitelist.indexOf(id);
            if(idx > -1) settings.whitelist.splice(idx, 1);
            else settings.whitelist.push(id);

            populateWhitelistManagementUI();
            saveSettings();
            if(window.quickReplyMenu?.applyWhitelistDOMChanges) window.quickReplyMenu.applyWhitelistDOMChanges();
        };

        // --- 悬停与触摸交互逻辑 ---

        // 1. 预先构建数据对象
        let source = 'Unknown';
        // 优先使用 api.js 传来的 scope，如果没有则默认为 global
        let scope = savedScope || 'global';

        if (id.startsWith('JSR::')) source = 'JSSlashRunner';
        else if (id.startsWith('QRV2::')) source = 'QuickReplyV2';
        else if (id.startsWith('LWB::')) {
            source = 'LittleWhiteBox';
            // 优先使用 api.js 传来的 savedScope；仅当缺省时才回退解析 ID
            if (!savedScope) {
                const parsedScope = id.split('::')[1]; // LWB::{scope}::{taskId} 或 LWB::Character_Set
                scope = parsedScope === 'Character_Set' ? 'character' : (parsedScope || 'global');
            }
        }
        else if (id === 'pt-wb-common-button' || id === 'zero-preset-btn') {
            source = 'RawDomElement';
        }

        const mockReply = {
            source: source,
            scope: scope,
            label: name,
            setName: name
        };

        // 2. 状态控制变量
        let pressTimer = null;
        let isTouchAction = false;

        // 3. 鼠标悬停 (Desktop)
        div.addEventListener('mouseenter', (e) => {
            // 如果是由触摸操作引发的模拟鼠标事件，则忽略，防止点击时弹出
            if (isTouchAction) return;
            showTooltip(e, mockReply, true);
        });

        div.addEventListener('mouseleave', () => {
            hideTooltip();
        });

        // 4. 触摸长按 (Mobile)
        div.addEventListener('touchstart', (e) => {
            isTouchAction = true;
            pressTimer = setTimeout(() => {
                // 长按 600ms 后显示信息
                // 修复：异步回调中原事件对象的 currentTarget 会丢失，
                // 必须显式捕获当前的 DOM 元素 (div) 并伪造一个事件对象传给 showTooltip
                const mockEvent = { currentTarget: div };
                showTooltip(mockEvent, mockReply, true);
            }, 600);
        }, { passive: true });

        const clearTouchState = () => {
            if (pressTimer) clearTimeout(pressTimer);
            hideTooltip(); // 松手隐藏
            // 延迟重置标记，确保覆盖随后的 mouseenter/click 事件周期
            setTimeout(() => { isTouchAction = false; }, 500);
        };

        div.addEventListener('touchend', clearTouchState, { passive: true });

        div.addEventListener('touchmove', () => {
            // 如果手指移动了，视为滑动操作，取消长按判定
            if (pressTimer) clearTimeout(pressTimer);
            hideTooltip();
            // 重置标记，防止 isTouchAction 永久为 true 导致后续 mouseenter 被屏蔽
            setTimeout(() => { isTouchAction = false; }, 500);
        }, { passive: true });

        if(settings.whitelist.includes(id)) wlList.appendChild(div);
        else nonList.appendChild(div);
    });

    attachScrollListener(nonList);
    attachScrollListener(wlList);

    // 容器级别兜底：鼠标离开列表区域时强制隐藏 tooltip
    nonList.addEventListener('mouseleave', hideTooltip);
    wlList.addEventListener('mouseleave', hideTooltip);
}

export function setupEventListeners() {
    const bind = (id, handler) => document.getElementById(id)?.addEventListener('change', handler);

    bind(Constants.ID_SETTINGS_ENABLED_DROPDOWN, handleSettingsChange);
    bind(Constants.ID_AUTO_SHRINK_CHECKBOX, handleSettingsChange);
    bind(Constants.ID_BACKDROP_ENABLED_CHECKBOX, handleSettingsChange);
    bind(Constants.ID_COMBINED_BUTTONS_CHECKBOX, handleSettingsChange);
    bind(Constants.ID_UI_THEME_DROPDOWN, handleSettingsChange);
    bind(Constants.ID_PANEL_GLASS_CHECKBOX, handleSettingsChange);
    bind(Constants.ID_QUICK_APPEARANCE_CHECKBOX, handleSettingsChange);

    // 菜单面板背景：Context-Using 风格触发器 + 浮层菜单 + 自定义图片弹窗
    const panelBgTrigger = document.getElementById(Constants.ID_PANEL_BG_MODE_TRIGGER);
    const panelBgMenu = document.getElementById(Constants.ID_PANEL_BG_MODE_MENU);
    if (panelBgTrigger && panelBgMenu) {
        // 阻止浮层菜单的 mousedown/touchstart/pointerdown 冒泡到 document，防止 SillyTavern 自动收起扩展抽屉
        ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach((evtName) => {
            panelBgMenu.addEventListener(evtName, (event) => event.stopPropagation(), evtName === 'touchstart' ? { passive: true } : false);
        });

        panelBgTrigger.addEventListener('click', (event) => {
            event.stopPropagation();
            togglePanelBgMenu(panelBgTrigger, panelBgMenu);
        });
        panelBgMenu.querySelectorAll('[data-bg-mode]').forEach((item) => {
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('aria-checked', 'false');
            item.addEventListener('click', (event) => {
                event.stopPropagation();
                const mode = item.dataset.bgMode;
                closePanelBgMenu();
                if (mode === Constants.PANEL_BG_MODES.CUSTOM) {
                    openPanelBgCustomModal();
                    return;
                }
                const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
                settings.panelBgMode = mode;
                applyThemeStyles();
                syncAppearanceControls('settings');
                saveSettings();
            });
        });
    }

    const panelBgEditBtn = document.getElementById(Constants.ID_PANEL_BG_EDIT_BTN);
    if (panelBgEditBtn) {
        panelBgEditBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            openPanelBgCustomModal();
        });
    }

    // --- 图标设置新界面监听 ---
    const sourceSelect = document.getElementById(Constants.ID_ICON_SOURCE_SELECT);
    const panelBuiltin = document.getElementById(Constants.ID_PANEL_BUILTIN);
    const panelCustom = document.getElementById(Constants.ID_PANEL_CUSTOM);

    if (sourceSelect) {
        sourceSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            const isCustom = val === 'custom';
            const isCharacter = val === 'character';
            const isUser = val === 'user';
            const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];

            const panelCharacter = document.getElementById(Constants.ID_PANEL_CHARACTER);
            const panelUser = document.getElementById(Constants.ID_PANEL_USER);
            const isBuiltinIcon = (type) => type !== Constants.ICON_TYPES.CUSTOM
                && type !== Constants.ICON_TYPES.CHARACTER_CARD
                && type !== Constants.ICON_TYPES.USER_AVATAR;

            if (isCustom) {
                // 切换前保存当前内置图标快照（如果当前是内置图标模式）
                if (isBuiltinIcon(settings.iconType)) {
                    settings._builtinIconType = settings.iconType;
                }
                panelCustom.classList.add('active');
                panelBuiltin.classList.remove('active');
                if (panelCharacter) panelCharacter.classList.remove('active');
                if (panelUser) panelUser.classList.remove('active');
                settings.iconType = Constants.ICON_TYPES.CUSTOM;

                // 自动选中第一个自定义图标（如果有且未选）
                if (!settings.customIconUrl && settings.savedCustomIcons?.length > 0) {
                    settings.customIconUrl = settings.savedCustomIcons[0].url;
                    const dd = document.getElementById(Constants.ID_CUSTOM_DROPDOWN);
                    if (dd) dd.value = settings.customIconUrl;
                }
                updateCustomPreview(settings.customIconUrl || '');
            } else if (isCharacter) {
                // 切换前保存当前内置图标快照（如果当前是内置图标模式）
                if (isBuiltinIcon(settings.iconType)) {
                    settings._builtinIconType = settings.iconType;
                }
                if (panelCharacter) panelCharacter.classList.add('active');
                panelBuiltin.classList.remove('active');
                panelCustom.classList.remove('active');
                if (panelUser) panelUser.classList.remove('active');
                settings.iconType = Constants.ICON_TYPES.CHARACTER_CARD;
                updateCharacterPreview();
            } else if (isUser) {
                // 切换前保存当前内置图标快照（如果当前是内置图标模式）
                if (isBuiltinIcon(settings.iconType)) {
                    settings._builtinIconType = settings.iconType;
                }
                if (panelUser) panelUser.classList.add('active');
                panelBuiltin.classList.remove('active');
                panelCustom.classList.remove('active');
                if (panelCharacter) panelCharacter.classList.remove('active');
                settings.iconType = Constants.ICON_TYPES.USER_AVATAR;
                updateUserPreview();
            } else {
                panelBuiltin.classList.add('active');
                panelCustom.classList.remove('active');
                if (panelCharacter) panelCharacter.classList.remove('active');
                if (panelUser) panelUser.classList.remove('active');

                // 从保存的快照恢复内置图标类型
                settings.iconType = settings._builtinIconType || Constants.ICON_TYPES.STAR;
            }
            saveSettings();
            updateIconDisplay();
            // 同步首次设置栏的图标来源下拉（修复：在设置页切换来源后首次设置栏仍显示旧选项）
            syncAppearanceControls('settings');
        });
    }

    bind(Constants.ID_BUILTIN_DROPDOWN, handleSettingsChange);
    bind(Constants.ID_BUILTIN_SIZE_SELECT, handleSettingsChange);
    bind(Constants.ID_BUILTIN_SIZE_INPUT, handleSettingsChange);
    bind(Constants.ID_CUSTOM_DROPDOWN, handleSettingsChange);

    const btnManage = document.getElementById(Constants.ID_BTN_MANAGE_CUSTOM);
    if (btnManage) btnManage.onclick = openManageModal;

    const btnAdd = document.getElementById(Constants.ID_BTN_ADD_CUSTOM);
    if (btnAdd) btnAdd.onclick = openAddModal;

    // 移除旧的白名单按钮监听 (ID_WHITELIST_BUTTON 已不存在)

    // 白名单 TAB 点击事件
    const wlTab = document.getElementById(Constants.ID_TAB_WHITELIST);
    if (wlTab) {
        wlTab.addEventListener('click', () => {
            // 切换到白名单页面时刷新数据
            populateWhitelistManagementUI();
        });
    }

    // UI主题 TAB 点击事件
    const themeTab = document.getElementById(Constants.ID_TAB_THEME);
    if (themeTab) {
        themeTab.addEventListener('click', () => {
            applyThemeStyles();
            refreshPanelBgQuickPicks();
        });
    }

    // 按钮图标 TAB 点击事件
    const iconTab = document.getElementById(Constants.ID_TAB_ICON);
    if (iconTab) {
        iconTab.addEventListener('click', () => {
            updateCharacterPreview();
            updateUserPreview();
        });
    }

    window.addEventListener('resize', updateTabGliderState, { passive: true });

    // 使用说明按钮点击事件
    const helpBtn = document.getElementById(Constants.ID_BTN_OPEN_HELP);
    if (helpBtn) {
        helpBtn.onclick = () => {
             openHelpModal();
        };
    }

    // 排序设置按钮点击事件
    const sortBtn = document.getElementById(Constants.ID_BTN_OPEN_SORT);
    if (sortBtn) {
        sortBtn.onclick = () => {
             openSortModal();
        };
    }

    // (已移除局部 updateGliderPosition 定义)

    const tabs = document.querySelectorAll('.qr-settings-tab-item');
    tabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
            tabs.forEach(t => t.classList.remove('active'));
            const currentTab = e.currentTarget;
            currentTab.classList.add('active');

            // 移动滑块 (调用导出函数)
            updateTabGliderState();

            const pages = document.querySelectorAll('.qr-settings-page');
            pages.forEach(p => p.classList.remove('active'));

            const targetId = currentTab.getAttribute('data-tab');
            const targetPage = document.getElementById(targetId);
            if(targetPage) targetPage.classList.add('active');
        });
    });

    const themeDropdown = document.getElementById('themes');
    if (themeDropdown) {
        themeDropdown.addEventListener('change', () => {
            setTimeout(() => {
                updateIconDisplay();
            }, 500);
        });
    }

    // 更新按钮监听
    const btnUpdate = document.getElementById(Constants.ID_BTN_CHECK_UPDATE);
    if (btnUpdate) {
        btnUpdate.onclick = async (e) => {
            // 防止冒泡导致折叠面板
            e.stopPropagation();
            const btn = document.getElementById(Constants.ID_BTN_CHECK_UPDATE);
            // 如果已经是红色状态(有更新)，点击则弹出更新确认弹窗
            if (btn.classList.contains('has-update')) {
                showUpdateModal();
            } else {
                // 否则强制检查
                btn.textContent = translate("检测中...", 'qra_checking');
                await refreshUpdateUI(true);
                const isUpdated = btn.classList.contains('has-update');
                if (!isUpdated) btn.textContent = translate("已是最新", 'qra_up_to_date');
            }
        };
    }

    // ============================================================
    // 防止操作弹窗时导致背后的 ST 扩展面板关闭
    // ============================================================
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (overlay) {
        // 定义一个阻止冒泡的函数
        const stopPropagation = (e) => {
            e.stopPropagation();
        };

        // SillyTavern 在 script.js 中监听的是 'touchstart' 和 'mousedown'
        // 我们需要在这些事件到达 html 之前在 overlay 层将其截断
        overlay.addEventListener('mousedown', stopPropagation);
        overlay.addEventListener('touchstart', stopPropagation);
        overlay.addEventListener('click', stopPropagation);

        // 同样阻止滚轮事件冒泡，防止滚动弹窗列表时误触（可选，但推荐）
        overlay.addEventListener('wheel', stopPropagation, { passive: true });
    }
    // ============================================================

    // 绑定设置项帮助图标点击事件
    const settingHelpIcons = document.querySelectorAll('.qr-setting-help-icon');
    settingHelpIcons.forEach(icon => {
        icon.addEventListener('click', (e) => {
            e.stopPropagation();
            const helpKey = icon.getAttribute('data-help');
            openSettingHelpModal(helpKey);
        });
    });

    // 白名单页面说明区域 - "不再显示"按钮逻辑
    const btnDismissHelp = document.getElementById(Constants.ID_BTN_DISMISS_WHITELIST_HELP);
    if (btnDismissHelp) {
        btnDismissHelp.onclick = () => {
            const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
            settings.hideWhitelistHelp = true;
            saveSettings();

            const box = document.getElementById(Constants.ID_WHITELIST_HELP_BOX);
            if (box) box.style.display = 'none';
        };
    }

    // 初始化日志设置
    initLogSettings();

    // 头像旋转开关事件（角色卡面板与User头像面板双向同步）
    const rotationToggles = [
        document.getElementById('qr-toggle-avatar-rotation'),
        document.getElementById('qr-toggle-user-avatar-rotation'),
    ].filter(Boolean);
    rotationToggles.forEach((toggleEl) => {
        toggleEl.addEventListener('change', (e) => {
            const checked = e.target.checked;
            const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
            settings.enableAvatarRotation = checked;
            rotationToggles.forEach((other) => {
                if (other !== toggleEl) other.checked = checked;
            });
            saveSettings();
        });
    });

    // 监听原生 QR v2 合并开关的改动，实现反向双向同步
    document.body.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'qr--isCombined') {
            const combinedCheck = document.getElementById(Constants.ID_COMBINED_BUTTONS_CHECKBOX);
            if (combinedCheck) {
                combinedCheck.checked = e.target.checked;
            }
        }
    });
}

// 渲染面板背景快捷选用芯片（复用用户在“按钮图标”中保存的自定义图标）
function renderQuickPickChips(container, onSelect) {
    if (!container) return;
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    const savedIcons = Array.isArray(settings?.savedCustomIcons) ? settings.savedCustomIcons : [];
    const currentUrl = (settings?.panelBgCustomUrl || '').trim();

    container.innerHTML = '';
    if (savedIcons.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'flex';
    savedIcons.forEach((icon) => {
        if (!icon?.url) return;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'qr-bg-quick-chip';
        chip.dataset.url = icon.url.trim();
        if (currentUrl && currentUrl === icon.url.trim()) {
            chip.classList.add('active');
        }
        chip.title = icon.name || icon.url;

        const img = document.createElement('img');
        img.src = icon.url;
        img.alt = '';
        img.onerror = () => { img.style.display = 'none'; };

        const label = document.createElement('span');
        label.textContent = icon.name || translate('未命名图标', 'qra_unnamed_icon');

        chip.append(img, label);
        chip.addEventListener('click', (e) => {
            e.stopPropagation();
            onSelect(icon.url);
        });
        container.appendChild(chip);
    });
}

export function refreshPanelBgQuickPicks() {
    const selectBgUrl = (url) => {
        const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
        settings.panelBgMode = Constants.PANEL_BG_MODES.CUSTOM;
        settings.panelBgCustomUrl = url;
        applyThemeStyles();
        syncAppearanceControls('quick-pick');
        saveSettings();
    };

    renderQuickPickChips(document.getElementById(Constants.ID_PANEL_BG_QUICK_PICKS), selectBgUrl);
}

export function getPanelBgModeMeta(mode, bgInfo = null, settings = null) {
    if (mode === Constants.PANEL_BG_MODES.CHARACTER) {
        const charInfo = bgInfo || getCurrentCharacterBackgroundInfo();
        return {
            icon: 'fa-user',
            label: translate('当前角色卡', 'qra_panel_bg_character'),
            image: sanitizeVisualImageUrl(charInfo?.thumbUrl || charInfo?.url || ''),
            isAvatar: true,
        };
    }
    if (mode === Constants.PANEL_BG_MODES.USER) {
        const userInfo = bgInfo || getCurrentUserAvatarInfo();
        return {
            icon: 'fa-circle-user',
            label: translate('当前User头像', 'qra_panel_bg_user'),
            image: sanitizeVisualImageUrl(userInfo?.thumbUrl || userInfo?.url || ''),
            isAvatar: true,
        };
    }
    if (mode === Constants.PANEL_BG_MODES.CUSTOM) {
        const s = settings || getQRSettings();
        return {
            icon: 'fa-link',
            label: translate('自定义图片', 'qra_panel_bg_custom'),
            image: sanitizeVisualImageUrl(s.panelBgCustomUrl || ''),
            isAvatar: false,
        };
    }
    return {
        icon: 'fa-image',
        label: translate('不设置背景图', 'qra_panel_bg_none'),
        image: '',
        isAvatar: true,
    };
}

export function copyThemeTokensToOverlay(targetEl) {
    if (!targetEl || !document.body) return;
    const computed = window.getComputedStyle(document.body);
    const vars = [
        '--SmartThemeBlurTintColor',
        '--SmartThemeBodyColor',
        '--SmartThemeBorderColor',
        '--SmartThemeQuoteColor',
        '--SmartThemeEmColor',
        '--SmartThemeChatTintColor',
        '--mainFontFamily',
        '--mainFontSize',
    ];
    vars.forEach((name) => {
        const val = computed.getPropertyValue(name)?.trim();
        if (val) targetEl.style.setProperty(name, val);
    });
}

function syncPanelBgMenuActiveState(menu, bgMode) {
    if (!menu) return;
    const settings = getQRSettings();
    const charInfo = getCurrentCharacterBackgroundInfo();
    const userInfo = getCurrentUserAvatarInfo();
    menu.querySelectorAll('[data-bg-mode]').forEach((item) => {
        const active = item.dataset.bgMode === bgMode;
        item.classList.toggle('active', active);
        item.setAttribute('aria-checked', String(active));
        const visual = item.querySelector('.qr-panel-bg-menu-item-visual');
        if (visual) {
            renderVisualElement(visual, {
                ...resolvePanelBgVisualSpec(item.dataset.bgMode, settings, charInfo, userInfo),
                variant: 'settings',
            });
        }
    });
}

function updatePanelBgModeTrigger(settings, charInfo = null) {
    const trigger = document.getElementById(Constants.ID_PANEL_BG_MODE_TRIGGER);
    const mode = settings.panelBgMode || Constants.PANEL_BG_MODES.NONE;
    const meta = getPanelBgModeMeta(mode, charInfo, settings);

    if (trigger) {
        const content = trigger.querySelector('.qr-panel-bg-trigger-content');
        trigger.dataset.bgMode = mode;
        trigger.title = `${translate('菜单面板背景', 'qra_card_panel_bg_title')}: ${meta.label}`;

        if (content) {
            let visualEl = content.querySelector('.qr-panel-bg-trigger-visual');
            let labelEl = content.querySelector('.qr-panel-bg-trigger-label');
            if (!visualEl || !labelEl) {
                content.textContent = '';
                visualEl = document.createElement('span');
                visualEl.className = 'qr-panel-bg-trigger-visual';
                visualEl.setAttribute('aria-hidden', 'true');
                labelEl = document.createElement('span');
                labelEl.className = 'qr-panel-bg-trigger-label';
                content.append(visualEl, labelEl);
            }
            renderVisualElement(visualEl, {
                imageUrl: meta.image,
                isAvatar: meta.isAvatar,
                fallbackIcon: meta.icon,
                variant: 'trigger',
            });
            labelEl.textContent = meta.label;
        }
    }

    // 同步首次设置栏里的「面板背景」按钮图标（角色卡/User头像/自定义图片缩略图）
    const obBgBtn = document.getElementById(Constants.ID_ONBOARDING_PANEL_BG_BTN);
    if (obBgBtn) {
        obBgBtn.dataset.bgMode = mode;
        const visualEl = obBgBtn.querySelector('.qr-ob-chip-visual');
        if (visualEl) {
            renderVisualElement(visualEl, {
                imageUrl: meta.image,
                isAvatar: meta.isAvatar,
                fallbackIcon: meta.icon,
                variant: 'chip',
            });
        }
    }
}

let activePanelBgMenu = null;

export function closePanelBgMenu() {
    if (!activePanelBgMenu) return;
    const { trigger, menu, cleanup } = activePanelBgMenu;
    activePanelBgMenu = null;
    cleanup?.();
    if (menu) {
        menu.hidden = true;
        menu.classList.remove('open');
    }
    if (trigger) {
        trigger.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
    }
}

function positionPanelBgMenu(trigger, menu) {
    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const padding = 8;
    const gap = 6;
    const width = Math.min(Math.max(rect.width, menuRect.width || 210), viewportWidth - padding * 2);
    const height = menuRect.height || 136;

    let left = Math.min(rect.right - width, viewportWidth - width - padding);
    left = Math.max(padding, left);

    const spaceBelow = viewportHeight - rect.bottom - gap - padding;
    const spaceAbove = rect.top - gap - padding;
    let top;
    if (spaceBelow < height && spaceAbove > spaceBelow) {
        top = Math.max(padding, rect.top - gap - height);
        menu.dataset.placement = 'top';
    } else {
        top = Math.min(viewportHeight - height - padding, rect.bottom + gap);
        top = Math.max(padding, top);
        menu.dataset.placement = 'bottom';
    }

    menu.style.minWidth = `${Math.round(width)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
}

export function togglePanelBgMenu(trigger, menu) {
    if (!trigger || !menu) return;
    if (activePanelBgMenu?.menu === menu) {
        closePanelBgMenu();
        return;
    }

    closePanelBgMenu();
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    syncPanelBgMenuActiveState(menu, settings?.panelBgMode || Constants.PANEL_BG_MODES.NONE);

    if (menu.parentElement !== document.documentElement) {
        document.documentElement.appendChild(menu);
    }
    copyThemeTokensToOverlay(menu);
    menu.hidden = false;
    menu.classList.add('open');
    trigger.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    positionPanelBgMenu(trigger, menu);

    const onOutside = (event) => {
        if (menu.contains(event.target) || trigger.contains(event.target)) return;
        closePanelBgMenu();
    };
    const onKey = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closePanelBgMenu();
            trigger.focus({ preventScroll: true });
        }
    };
    const onScroll = (event) => {
        if (event.target instanceof Node && menu.contains(event.target)) return;
        closePanelBgMenu();
    };
    const onResize = () => closePanelBgMenu();

    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', onResize, { passive: true });

    activePanelBgMenu = {
        trigger,
        menu,
        cleanup: () => {
            document.removeEventListener('pointerdown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
            window.visualViewport?.removeEventListener('resize', onResize);
        },
    };
}

// 自定义背景图片弹窗：结构、交互与视觉直接对齐 Context-Using 的 askBackgroundImageUrl 模态框
export function openPanelBgCustomModal(initialValue = '') {
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!settings) return;

    document.getElementById(Constants.ID_PANEL_BG_MODAL)?.remove();
    const previousFocus = document.activeElement;
    const savedIcons = Array.isArray(settings.savedCustomIcons) ? settings.savedCustomIcons.filter((item) => item?.url) : [];

    const overlay = document.createElement('div');
    overlay.id = Constants.ID_PANEL_BG_MODAL;
    overlay.className = 'qr-panel-bg-modal-overlay';
    overlay.innerHTML = `
        <div class="qr-panel-bg-modal-box" role="dialog" aria-modal="true" aria-labelledby="${Constants.ID_PANEL_BG_MODAL}-title">
            <div class="qr-panel-bg-modal-header">
                <span id="${Constants.ID_PANEL_BG_MODAL}-title">${translate('自定义背景图片', 'qra_panel_bg_custom_title')}</span>
                <button type="button" class="qr-panel-bg-modal-close" data-action="close" title="${translate('关闭', 'qra_title_close')}" aria-label="${translate('关闭', 'qra_title_close')}">&times;</button>
            </div>
            <div class="qr-panel-bg-modal-tip">${translate('填写图片直链（图床链接），支持 http(s) 或 data:image 链接。背景图会应用到所有主题。', 'qra_panel_bg_custom_tip')}</div>
            <div class="qr-panel-bg-modal-label-row">
                <label class="qr-panel-bg-modal-label" for="${Constants.ID_PANEL_BG_MODAL_INPUT}">${translate('图片链接', 'qra_panel_bg_image_url')}</label>
                <a class="qr-panel-bg-free-host" href="https://catbox.moe/" target="_blank" rel="noopener noreferrer">${translate('免费图床', 'qra_link_image_host')}</a>
            </div>
            <input type="text" id="${Constants.ID_PANEL_BG_MODAL_INPUT}" class="qr-panel-bg-modal-input" placeholder="${translate('https://example.com/background.jpg', 'qra_panel_bg_url_placeholder')}" value="${escapeUpdateHtml(initialValue || settings.panelBgCustomUrl || '')}">
            ${savedIcons.length > 0 ? `
            <div class="qr-panel-bg-modal-picks-section">
                <span class="qr-panel-bg-modal-picks-label">${translate('快捷选用已保存图标', 'qra_panel_bg_quick_picks_label')}</span>
                <div id="${Constants.ID_PANEL_BG_MODAL_PICKS}" class="qr-bg-quick-picks qr-panel-bg-modal-picks"></div>
            </div>` : ''}
            <div class="qr-panel-bg-modal-footer">
                <button type="button" class="qr-panel-bg-modal-btn qr-panel-bg-modal-btn-cancel" data-action="close">${translate('取消', 'qra_btn_cancel')}</button>
                <button type="button" class="qr-panel-bg-modal-btn qr-panel-bg-modal-btn-primary" data-action="save">${translate('确定', 'qra_btn_save')}</button>
            </div>
        </div>`;

    // 挂载到 <html> 直下并同步主题变量，彻底规避部分酒馆主题把 body 设为 transform/fixed 导致遮罩与弹窗偏移裁切
    document.documentElement.appendChild(overlay);
    copyThemeTokensToOverlay(overlay);
    void overlay.offsetWidth;
    overlay.classList.add('visible');

    const input = overlay.querySelector(`#${Constants.ID_PANEL_BG_MODAL_INPUT}`);
    const picks = overlay.querySelector(`#${Constants.ID_PANEL_BG_MODAL_PICKS}`);
    if (picks) {
        renderQuickPickChips(picks, (url) => {
            input.value = url;
            picks.querySelectorAll('.qr-bg-quick-chip').forEach((chip) => {
                chip.classList.toggle('active', chip.dataset.url === url);
            });
            input.focus({ preventScroll: true });
        });
    }

    let closed = false;
    const finish = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        overlay.classList.remove('visible');
        setTimeout(() => overlay.remove(), 160);
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
    const warn = (message) => {
        if (window.toastr) {
            window.toastr.warning(message, '', {
                positionClass: 'toast-top-center',
                preventDuplicates: true,
            });
        } else {
            alert(message);
        }
    };
    const submit = () => {
        const url = String(input?.value || '').trim();
        if (!url) {
            warn(translate('请填写图片链接', 'qra_panel_bg_url_required'));
            input?.focus();
            return;
        }
        if (!formatSafeCssImageUrl(url)) {
            warn(translate('请输入有效的 http(s) 或 data:image 图片链接', 'qra_panel_bg_url_invalid'));
            input?.focus();
            return;
        }

        settings.panelBgMode = Constants.PANEL_BG_MODES.CUSTOM;
        settings.panelBgCustomUrl = url;
        applyThemeStyles();
        syncAppearanceControls('modal');
        saveSettings();
        finish();
    };
    const onKey = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            submit();
        }
    };

    overlay.querySelectorAll('[data-action="close"]').forEach((button) => {
        button.addEventListener('click', finish);
    });
    overlay.querySelector('[data-action="save"]')?.addEventListener('click', submit);
    overlay.addEventListener('click', (event) => {
        event.stopPropagation();
        if (event.target === overlay) finish();
    });
    overlay.addEventListener('pointerdown', (event) => event.stopPropagation());
    overlay.addEventListener('mousedown', (event) => event.stopPropagation());
    overlay.addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true });
    overlay.addEventListener('wheel', (event) => event.stopPropagation(), { passive: true });
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => input?.focus({ preventScroll: true }), 30);
}

// 双向同步设置面板、首次设置栏与真实菜单的外观控件状态
export function syncAppearanceControls(source = '') {
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!settings) return;

    const theme = settings.uiTheme || Constants.UI_THEMES.LIGHT;
    const isGlass = Boolean(settings.panelGlassEnabled);
    const isBlur = Boolean(settings.enableBackdrop);
    const bgMode = settings.panelBgMode || Constants.PANEL_BG_MODES.NONE;
    const bgInfo = bgMode === Constants.PANEL_BG_MODES.CHARACTER
        ? getCurrentCharacterBackgroundInfo()
        : bgMode === Constants.PANEL_BG_MODES.USER
            ? getCurrentUserAvatarInfo()
            : null;

    // 1. 设置面板控件
    if (source !== 'settings') {
        const themeDd = document.getElementById(Constants.ID_UI_THEME_DROPDOWN);
        if (themeDd && themeDd.value !== theme) {
            themeDd.value = theme;
            themeDd.dispatchEvent(new Event('qr:sync'));
        }
        const glassChk = document.getElementById(Constants.ID_PANEL_GLASS_CHECKBOX);
        if (glassChk) glassChk.checked = isGlass;

        const blurChk = document.getElementById(Constants.ID_BACKDROP_ENABLED_CHECKBOX);
        if (blurChk) blurChk.checked = isBlur;

        const quickAppearanceChk = document.getElementById(Constants.ID_QUICK_APPEARANCE_CHECKBOX);
        if (quickAppearanceChk) quickAppearanceChk.checked = shouldShowOnboardingHeader(settings);
    }

    syncPanelBgMenuActiveState(document.getElementById(Constants.ID_PANEL_BG_MODE_MENU), bgMode);
    updatePanelBgModeTrigger(settings, bgInfo);

    // 首次设置栏的下拉菜单（面板背景 / 按钮图标）始终按当前设置刷新：
    // 即使是在设置页面切换了图标来源，这里也要把首次设置栏的选中态与图标同步过来。
    syncOnboardingAppearanceMenus(settings);
    // 反之，在首次设置栏切换图标来源后，设置页「按钮图标」页签也要同步
    syncIconSourcePanel(settings);

    // 2. 首次设置栏控件（若当前存在）
    if (source !== 'onboarding') {
        const obTheme = document.getElementById(Constants.ID_ONBOARDING_THEME_SELECT);
        if (obTheme && obTheme.value !== theme) {
            obTheme.value = theme;
            obTheme.dispatchEvent(new Event('qr:sync'));
        }

        const obGlass = document.getElementById(Constants.ID_ONBOARDING_GLASS_CHECK);
        if (obGlass) {
            obGlass.checked = isGlass;
            obGlass.closest('.qr-ob-toggle-chip')?.classList.toggle('is-checked', isGlass);
        }

        const obBlur = document.getElementById(Constants.ID_ONBOARDING_BLUR_CHECK);
        if (obBlur) {
            obBlur.checked = isBlur;
            obBlur.closest('.qr-ob-toggle-chip')?.classList.toggle('is-checked', isBlur);
        }
    }

    refreshPanelBgQuickPicks();
}

// 刷新内嵌迷你预览标签与设置页面板背景状态
function updateThemePreviewMeta(settings, hasValidBg, bgInfo) {
    const theme = settings.uiTheme || Constants.UI_THEMES.LIGHT;
    const isGlass = Boolean(settings.panelGlassEnabled);
    const bgMode = settings.panelBgMode || Constants.PANEL_BG_MODES.NONE;

    // 1. 迷你预览顶部标签胶囊
    const tagsEl = document.getElementById('qr-assistant-preview-tags');
    if (tagsEl) {
        const tags = [getThemeDisplayLabel(theme)];
        if (isGlass) {
            tags.push(translate('毛玻璃', 'qra_tag_glass'));
        }
        if (bgMode === Constants.PANEL_BG_MODES.CHARACTER) {
            tags.push(translate('当前角色卡', 'qra_panel_bg_character'));
        } else if (bgMode === Constants.PANEL_BG_MODES.USER) {
            tags.push(translate('当前User头像', 'qra_panel_bg_user'));
        } else if (bgMode === Constants.PANEL_BG_MODES.CUSTOM) {
            tags.push(translate('自定义图片', 'qra_panel_bg_custom'));
        }
        tagsEl.innerHTML = tags.map((t) => `<span class="qr-preview-tag">${escapeUpdateHtml(t)}</span>`).join('');
    }

    // 2. 设置页自定义背景紧凑摘要区
    const customWrapper = document.getElementById(Constants.ID_PANEL_BG_CUSTOM_WRAPPER);
    if (customWrapper) {
        const isCustom = bgMode === Constants.PANEL_BG_MODES.CUSTOM;
        customWrapper.classList.toggle('visible', isCustom);
        if (isCustom) {
            const customUrl = String(settings.panelBgCustomUrl || '').trim();
            const thumb = document.getElementById(Constants.ID_PANEL_BG_CUSTOM_THUMB);
            const label = document.getElementById(Constants.ID_PANEL_BG_CUSTOM_LABEL);
            if (thumb) {
                if (customUrl && hasValidBg) {
                    thumb.src = customUrl;
                    thumb.hidden = false;
                } else {
                    thumb.removeAttribute('src');
                    thumb.hidden = true;
                }
            }
            if (label) {
                label.textContent = customUrl || translate('尚未设置图片链接，点击右侧填写', 'qra_panel_bg_custom_empty');
                label.title = customUrl;
            }
        }
    }

    // 3. 设置页与首次设置栏背景模式触发器同步
    updatePanelBgModeTrigger(settings, bgInfo);
}

// --- 主题切换水波纹（严格对齐 Context-Using 的 View Transitions：从目标面板左下角扩散到右上角） ---
let activeThemeTransition = null;
const THEME_RIPPLE_DURATION_MS = 520;
const THEME_RIPPLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function isVisibleSurface(element) {
    if (!element?.isConnected) return false;
    if (element.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}

function getThemeRippleRect() {
    const menu = sharedState.domElements.menu || document.getElementById(Constants.ID_MENU);
    const previewStage = document.getElementById(Constants.ID_THEME_PREVIEW_STAGE);
    const targets = [];

    if (menu?.classList.contains('visible') && isVisibleSurface(menu)) {
        targets.push(menu);
    }
    if (isVisibleSurface(previewStage)) {
        targets.push(previewStage);
    }

    if (targets.length === 0) return null;
    if (targets.length === 1) return targets[0].getBoundingClientRect();

    const rects = targets.map((el) => el.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    const right = Math.max(...rects.map((r) => r.right));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    return {
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
    };
}

export function applyThemeWithRipple(newTheme, { afterFinish = null } = {}) {
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!settings || !newTheme) return;

    if ((settings.uiTheme || Constants.UI_THEMES.LIGHT) === newTheme) {
        applyThemeStyles();
        if (typeof afterFinish === 'function') afterFinish();
        return;
    }

    closePanelBgMenu();

    const applyNow = () => {
        settings.uiTheme = newTheme;
        applyThemeStyles();
    };
    const finish = () => {
        saveSettings();
        if (typeof afterFinish === 'function') afterFinish();
    };
    const cleanup = () => {
        document.documentElement.classList.remove('qr-theme-switching');
    };
    const reduceMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rect = getThemeRippleRect();

    if (reduceMotion || !rect || typeof document.startViewTransition !== 'function') {
        applyNow();
        finish();
        return;
    }

    // 与 Context-Using 一致：以受主题影响的面板左下角为圆心，半径覆盖对角线 + 40px 余量，
    // 在 520ms 内由左下向右上平滑扩散。
    const originX = rect.left;
    const originY = rect.bottom;
    const radius = Math.hypot(rect.width, rect.height) + 40;

    if (activeThemeTransition) {
        try { activeThemeTransition.skipTransition(); } catch (error) { /* 旧动画可能已结束 */ }
        activeThemeTransition = null;
    }

    try {
        document.documentElement.classList.add('qr-theme-switching');
        const transition = document.startViewTransition(applyNow);
        activeThemeTransition = transition;

        transition.ready.then(() => {
            if (activeThemeTransition !== transition) return;
            document.documentElement.animate(
                {
                    clipPath: [
                        `circle(0px at ${originX}px ${originY}px)`,
                        `circle(${radius}px at ${originX}px ${originY}px)`,
                    ],
                },
                {
                    duration: THEME_RIPPLE_DURATION_MS,
                    easing: THEME_RIPPLE_EASING,
                    pseudoElement: '::view-transition-new(root)',
                },
            );
        }).catch(() => {});

        transition.finished.catch(() => {}).finally(() => {
            if (activeThemeTransition === transition) {
                activeThemeTransition = null;
                cleanup();
                finish();
            }
        });
    } catch (error) {
        Logger.warn(LogCategory.SYSTEM, '主题水波纹切换失败，已回退为即时切换:', error);
        cleanup();
        applyNow();
        finish();
    }
}

// 应用主题、毛玻璃与菜单面板背景到真实菜单和设置页迷你预览
export function applyThemeStyles() {
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!settings) return;

    const theme = settings.uiTheme || Constants.UI_THEMES.LIGHT;
    const isGlass = Boolean(settings.panelGlassEnabled);
    const bgMode = settings.panelBgMode || Constants.PANEL_BG_MODES.NONE;

    // 1. 互斥管理 body 主题类名
    const allThemeClasses = Object.values(Constants.UI_THEMES)
        .filter((t) => t !== 'light' && t !== 'system')
        .map((t) => `qra-${t}`);
    allThemeClasses.push('qra-theme-system');
    document.body.classList.remove(...allThemeClasses);

    if (theme === Constants.UI_THEMES.SYSTEM) {
        document.body.classList.add('qra-theme-system');
    } else if (theme !== Constants.UI_THEMES.LIGHT) {
        document.body.classList.add(`qra-${theme}`);
    }

    // 2. 毛玻璃状态同步到 body、真实菜单与迷你预览
    document.body.classList.toggle('qr-panel-glass', isGlass);

    // 3. 解析菜单面板背景图 URL
    let resolvedUrl = '';
    let bgInfo = null;
    if (bgMode === Constants.PANEL_BG_MODES.CHARACTER) {
        bgInfo = getCurrentCharacterBackgroundInfo();
        resolvedUrl = bgInfo.url;
    } else if (bgMode === Constants.PANEL_BG_MODES.USER) {
        bgInfo = getCurrentUserAvatarInfo();
        resolvedUrl = bgInfo.url;
    } else if (bgMode === Constants.PANEL_BG_MODES.CUSTOM) {
        resolvedUrl = settings.panelBgCustomUrl || '';
    }

    const safeCssBgUrl = formatSafeCssImageUrl(resolvedUrl);
    const hasValidBg = Boolean(safeCssBgUrl);

    const surfaces = [
        sharedState.domElements.menu || document.getElementById(Constants.ID_MENU),
        document.getElementById(Constants.ID_THEME_PREVIEW_MENU)
    ].filter(Boolean);

    surfaces.forEach((surface) => {
        surface.classList.toggle('qr-panel-glass', isGlass);
        surface.classList.toggle('qr-panel-has-bg', hasValidBg);
        if (hasValidBg) {
            surface.style.setProperty('--qr-panel-bg-image', safeCssBgUrl);
        } else {
            surface.style.removeProperty('--qr-panel-bg-image');
        }
    });

    updateThemePreviewMeta(settings, hasValidBg, bgInfo);

    // 聊天/角色卡/Persona 变化后，首次设置栏与设置页按钮图标来源下拉中的头像也要跟着刷新
    syncOnboardingAppearanceMenus(settings);
    document.getElementById(Constants.ID_ICON_SOURCE_SELECT)?.dispatchEvent(new Event('qr:sync'));
}

// --- 预览更新辅助函数 ---
export function updateBuiltinPreview(type) {
    const el = document.getElementById(Constants.ID_BUILTIN_PREVIEW);
    if(!el) return;
    const iconClass = Constants.ICON_CLASS_MAP[type] || 'fa-star-and-crescent';

    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const sizeMode = settings.builtinIconSize || 'match';

    let sizeStyle = '';
    if (sizeMode !== 'match') {
        const numVal = parseFloat(sizeMode);
        if (!isNaN(numVal) && numVal > 0) {
            sizeStyle = `font-size: ${sizeMode}em;`;
        }
    }

    el.innerHTML = `<i class="fa-solid ${iconClass}" style="${sizeStyle}"></i><span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>`;
}

function updateCustomPreview(url) {
    const el = document.getElementById(Constants.ID_CUSTOM_PREVIEW);
    if(!el) return;
    if (url) {
        el.innerHTML = `<img src="${url}"><span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>`;
    } else {
        el.innerHTML = `<span data-i18n="qra_custom_no_icon">无</span><span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>`;
    }
}

export function updateCharacterPreview() {
    const el = document.getElementById(`${Constants.ID_PANEL_CHARACTER}-preview`);
    if (!el) return;
    const avatarImg = document.querySelector("#avatar_load_preview");
    if (avatarImg && avatarImg.src) {
        el.innerHTML = `<img src="${avatarImg.src}" class="qr-character-preview-avatar"><span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>`;
    } else {
        el.innerHTML = `<span data-i18n="qra_char_no_avatar">无角色头像</span><span class="qr-icon-preview-label" data-i18n="qra_label_preview">预览</span>`;
    }
}

export function updateUserPreview() {
    const el = document.getElementById(`${Constants.ID_PANEL_USER}-preview`);
    if (!el) return;
    const { thumbUrl } = getCurrentUserAvatarInfo();
    const previewLabel = translate('预览', 'qra_label_preview');
    const noAvatarLabel = translate('无User头像', 'qra_user_no_avatar');
    if (thumbUrl) {
        el.innerHTML = `<img src="${escapeUpdateHtml(thumbUrl)}" class="qr-character-preview-avatar qr-user-preview-avatar" alt="user"><span class="qr-icon-preview-label" data-i18n="qra_label_preview">${previewLabel}</span>`;
        const img = el.querySelector('img');
        if (img) {
            img.onerror = () => {
                el.innerHTML = `<span data-i18n="qra_user_no_avatar">${noAvatarLabel}</span><span class="qr-icon-preview-label" data-i18n="qra_label_preview">${previewLabel}</span>`;
            };
        }
    } else {
        el.innerHTML = `<span data-i18n="qra_user_no_avatar">${noAvatarLabel}</span><span class="qr-icon-preview-label" data-i18n="qra_label_preview">${previewLabel}</span>`;
    }
}

// --- 弹窗逻辑 ---
function openManageModal() {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);

    // 渲染管理列表
    overlay.innerHTML = createManageModalHtml(settings.savedCustomIcons);
    overlay.classList.add('visible');

    // 关闭按钮
    document.getElementById(Constants.ID_BTN_CLOSE_MANAGE).onclick = () => {
        overlay.classList.remove('visible');
        refreshCustomDropdown(); // 关闭时刷新一下外面的下拉框
    };

    // --- 删除逻辑 ---
    window.quickReplyMenu.deleteIcon = (index) => {
        if(!confirm(translate('确定删除这个图标吗？', 'qra_confirm_delete_icon'))) return;

        // 如果删除的是当前正在使用的图标，重置为默认
        const deletedUrl = settings.savedCustomIcons[index].url;
        if (settings.customIconUrl === deletedUrl) {
            settings.customIconUrl = '';
            // 可选：重置为星标
            // settings.iconType = Constants.ICON_TYPES.STAR;
            updateIconDisplay();
        }

        settings.savedCustomIcons.splice(index, 1);
        saveSettings();
        refreshCustomDropdown();
        refreshPanelBgQuickPicks();
        syncAppearanceControls('settings');
        openManageModal(); // 重新渲染列表
    };

    // --- 编辑逻辑 ---
    window.quickReplyMenu.editIcon = (index) => {
        const icon = settings.savedCustomIcons[index];
        if (!icon) return;

        // 1. 渲染编辑界面覆盖当前弹窗
        overlay.innerHTML = createEditModalHtml(icon);

        // 2. 绑定预览逻辑 (与新增逻辑一致)
        const inputUrl = document.getElementById(Constants.ID_INPUT_ADD_URL);
        const inputSize = document.getElementById(Constants.ID_INPUT_ADD_SIZE);
        const previewBox = document.getElementById(Constants.ID_PREVIEW_ADD);

        const updatePreview = () => {
             const u = inputUrl.value.trim();
             const s = inputSize.value || '1.2';
             if (u) {
                 previewBox.innerHTML = `<img src="${u}" style="max-width:80%; max-height:80%; height: ${s}em;">`;
             }
        };
        inputUrl.addEventListener('input', updatePreview);
        inputSize.addEventListener('input', updatePreview);

        // 3. 绑定"返回"按钮 (回到管理列表)
        document.getElementById('qr-btn-cancel-edit').onclick = () => {
            openManageModal();
        };

        // 4. 绑定"保存"按钮
        document.getElementById('qr-btn-save-edit').onclick = () => {
            const newName = document.getElementById(Constants.ID_INPUT_ADD_NAME).value.trim();
            const newUrl = inputUrl.value.trim();
            const newSize = inputSize.value;

            if (newName && newUrl) {
                // 更新数据
                settings.savedCustomIcons[index] = {
                    name: newName,
                    url: newUrl,
                    size: newSize
                };

                // 如果修改的是当前正在使用的图标，需要实时更新主界面
                // 只要 URL 没变，或者 URL 变了且等于当前选中的 URL (这句逻辑主要是为了覆盖 url 修改的情况)
                if (settings.iconType === Constants.ICON_TYPES.CUSTOM) {
                     // 简单粗暴：如果 URL 匹配旧的，更新为新的
                     if (settings.customIconUrl === icon.url) {
                         settings.customIconUrl = newUrl;
                     }
                     // 无论如何，只要是自定义模式，都触发一次图标刷新，确保 Size 变化被应用
                     if (settings.customIconUrl === newUrl) {
                         updateIconDisplay();
                     }
                }

                saveSettings();
                refreshCustomDropdown();
                refreshPanelBgQuickPicks();
                syncAppearanceControls('settings');
                openManageModal(); // 保存后回到管理列表
            } else {
                alert(translate("名称和链接不能为空", 'qra_alert_name_url_required'));
            }
        };
    };
}

function openAddModal() {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    overlay.innerHTML = createAddModalHtml();
    overlay.classList.add('visible');

    const inputUrl = document.getElementById(Constants.ID_INPUT_ADD_URL);
    const inputName = document.getElementById(Constants.ID_INPUT_ADD_NAME);
    const inputSize = document.getElementById(Constants.ID_INPUT_ADD_SIZE);
    const preview = document.getElementById(Constants.ID_PREVIEW_ADD);

    // 封装更新预览函数
    const updatePreview = () => {
        const url = inputUrl.value.trim();
        const size = inputSize.value || '1.2';
        if (url) {
            preview.innerHTML = `<img src="${url}" style="max-width:80%; max-height:80%; height: ${size}em;">`;
        } else {
            preview.innerHTML = '<span>Wait...</span>';
        }
    };

    // 实时预览监听
    inputUrl.addEventListener('input', updatePreview);
    inputSize.addEventListener('input', updatePreview);

    document.getElementById(Constants.ID_BTN_SAVE_NEW).onclick = () => {
        const url = inputUrl.value.trim();
        const name = inputName.value.trim() || translate('未命名图标', 'qra_unnamed_icon');
        const size = inputSize.value || '1.2';

        if (!url) {
            alert(translate('请输入图标链接', 'qra_alert_url_required'));
            return;
        }

        const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
        if (!settings.savedCustomIcons) settings.savedCustomIcons = [];

        if (isBuiltinIconType(settings.iconType)) {
            settings._builtinIconType = settings.iconType;
        }
        settings.savedCustomIcons.push({ name, url, size });
        settings.customIconUrl = url;
        settings.iconType = Constants.ICON_TYPES.CUSTOM;

        saveSettings();
        overlay.classList.remove('visible');

        refreshCustomDropdown();
        refreshPanelBgQuickPicks();
        // 切换下拉框并触发事件
        const select = document.getElementById(Constants.ID_ICON_SOURCE_SELECT);
        if(select) {
            select.value = 'custom';
            select.dispatchEvent(new Event('change'));
        }
    };
}

function refreshCustomDropdown() {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const dd = document.getElementById(Constants.ID_CUSTOM_DROPDOWN);
    if (!dd) return;

    dd.innerHTML = `<option value="">${translate('-- 请选择 --', 'qra_custom_select')}</option>`;
    if (settings.savedCustomIcons) {
        settings.savedCustomIcons.forEach(icon => {
            const opt = document.createElement('option');
            opt.value = icon.url;
            opt.textContent = icon.name;
            dd.appendChild(opt);
        });
    }
    dd.value = settings.customIconUrl || '';
    updateCustomPreview(dd.value);
}

// 独立的 Modal Overlay HTML，用于注入到 body
export function createModalOverlayHtml() {
    return `<div id="${Constants.ID_MODAL_OVERLAY}" class="qr-modal-overlay"></div>`;
}

// --- 使用说明弹窗逻辑 ---

function createHelpModalHtml() {
    const lang = getCurrentLocale();
    const content = helpDocs[lang] || helpDocs['en'] || helpDocs['zh-cn'];

    return `
    <div class="qr-modal-box qr-help-mode" id="${Constants.ID_MODAL_HELP}">
        <!-- 1. 头部 -->
        <div class="qr-help-header">
            <div class="qr-help-header-left">
                <button class="qr-help-sidebar-toggle" id="${Constants.ID_BTN_TOGGLE_SIDEBAR}" title="${translate('目录', 'qra_title_toc')}">
                    <i class="fa-solid fa-bars"></i>
                </button>
                <span data-i18n="qra_help_title">QR助手 使用说明</span>
            </div>
            <button class="qr-help-close-btn" onclick="document.getElementById('${Constants.ID_MODAL_OVERLAY}').classList.remove('visible')">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>

        <!-- 2. 双栏布局区 -->
        <div class="qr-help-split-layout">
            <!-- 左侧目录 -->
            <div class="qr-help-sidebar">
                <div class="qr-toc-item active" data-target="help-video" data-i18n="qra_help_toc_video">视频示例</div>
                <div class="qr-toc-item" data-target="help-core" data-i18n="qra_help_toc_core">核心功能</div>
                <div class="qr-toc-item" data-target="help-detail" data-i18n="qra_help_toc_detail">具体功能</div>
                <div class="qr-toc-item sub" data-target="help-whitelist" data-i18n="qra_help_toc_whitelist">白名单</div>
                <div class="qr-toc-item sub" data-target="help-icons" data-i18n="qra_help_toc_icons">按钮图标</div>
                <div class="qr-toc-item sub" data-target="help-theme" data-i18n="qra_help_toc_theme">UI 主题</div>
                <div class="qr-toc-item sub" data-target="help-sort" data-i18n="qra_help_toc_sort">菜单按钮排序</div>
                <div class="qr-toc-item sub" data-target="help-shortcut" data-i18n="qra_help_toc_shortcut">电脑快捷键</div>
                <div class="qr-toc-item sub" data-target="help-others" data-i18n="qra_help_toc_others">其他功能</div>
                <div class="qr-toc-item sub" data-target="help-thirdparty-api" data-i18n="qra_help_toc_thirdparty_api">第三方插件 API</div>
                <div class="qr-toc-item sub" data-target="help-compat" data-i18n="qra_help_toc_compat">兼容其他插件</div>
                <div class="qr-toc-item sub" data-target="help-update" data-i18n="qra_help_toc_update">检测更新</div>
            </div>

            <!-- 右侧正文 -->
            <div class="qr-help-content" id="qr-help-scroll-view">
                ${content}
            </div>
        </div>
    </div>`;
}

function openHelpModal() {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    overlay.innerHTML = createHelpModalHtml();
    overlay.classList.add('visible');

    // 为代码块注入右上角复制按钮
    overlay.querySelectorAll('.qr-help-content pre').forEach(pre => {
        const wrapper = document.createElement('div');
        wrapper.className = 'qr-code-block';
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(pre);

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'qr-code-copy-btn';
        copyBtn.title = translate('复制代码', 'qra_btn_copy_code');
        copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i>';

        copyBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const code = pre.querySelector('code')?.innerText ?? pre.innerText;

            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(code);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = code;
                    textarea.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    textarea.remove();
                }
                copyBtn.innerHTML = '<i class="fa-solid fa-check"></i>';
                copyBtn.classList.add('copied');
                copyBtn.classList.remove('copy-failed');
            } catch (err) {
                copyBtn.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i>';
                copyBtn.classList.add('copy-failed');
                copyBtn.classList.remove('copied');
            }

            setTimeout(() => {
                copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i>';
                copyBtn.classList.remove('copied', 'copy-failed');
            }, 1500);
        });

        wrapper.appendChild(copyBtn);
    });

    const splitLayout = overlay.querySelector('.qr-help-split-layout');
    const sidebar = overlay.querySelector('.qr-help-sidebar');
    const toggleBtn = document.getElementById(Constants.ID_BTN_TOGGLE_SIDEBAR);

    // 绑定侧边栏收缩/展开按钮
    if (toggleBtn && splitLayout) {
        toggleBtn.addEventListener('click', () => {
            splitLayout.classList.toggle('qr-sidebar-open');
        });
        // 点击正文区域关闭侧边栏（移动端）
        const content = overlay.querySelector('.qr-help-content');
        if (content) {
            content.addEventListener('click', () => {
                splitLayout.classList.remove('qr-sidebar-open');
            });
        }
    }

    // 绑定目录点击事件
    const items = Array.from(overlay.querySelectorAll('.qr-toc-item'));
    const scrollView = document.getElementById('qr-help-scroll-view');

    // 平滑滚动期间暂停联动，避免高亮被动画途中的章节抢走
    let suppressSyncUntil = 0;

    // 计算元素顶部相对滚动容器顶部的距离
    const getOffsetFromViewTop = (el) => {
        if (!el || !scrollView) return 0;
        return el.getBoundingClientRect().top - scrollView.getBoundingClientRect().top;
    };

    // 滚动联动：正文顶部对齐到容器顶部的章节 → 高亮对应目录项
    const syncActiveItem = () => {
        if (!scrollView) return;
        if (performance.now() < suppressSyncUntil) return;

        const atBottom = scrollView.scrollTop + scrollView.clientHeight >= scrollView.scrollHeight - 2;
        let activeItem = items[0];

        if (atBottom) {
            // 已滚到底：高亮最后一个有内容的章节
            for (let i = items.length - 1; i >= 0; i--) {
                if (document.getElementById(items[i].getAttribute('data-target'))) {
                    activeItem = items[i];
                    break;
                }
            }
        } else {
            // 取"顶部已越过容器顶边"的最后一个章节
            for (const item of items) {
                const el = document.getElementById(item.getAttribute('data-target'));
                if (!el) continue;
                if (getOffsetFromViewTop(el) <= 8) {
                    activeItem = item;
                }
            }
        }

        if (activeItem && !activeItem.classList.contains('active')) {
            items.forEach(i => i.classList.remove('active'));
            activeItem.classList.add('active');
        }
    };

    items.forEach(item => {
        item.addEventListener('click', () => {
            // 切换高亮
            items.forEach(i => i.classList.remove('active'));
            item.classList.add('active');

            // 滚动定位：目标标题首行直接对齐滚动容器顶部
            const targetId = item.getAttribute('data-target');
            const targetEl = document.getElementById(targetId);
            if (targetEl && scrollView) {
                const topPos = scrollView.scrollTop + getOffsetFromViewTop(targetEl);
                suppressSyncUntil = performance.now() + 800;
                scrollView.scrollTo({ top: topPos, behavior: 'smooth' });
            }

            // 移动端点击目录项后自动关闭侧边栏
            if (splitLayout) {
                splitLayout.classList.remove('qr-sidebar-open');
            }
        });
    });

    // 滚动联动：滚动正文时自动高亮对应的目录项
    if (scrollView) {
        scrollView.addEventListener('scroll', syncActiveItem, { passive: true });
        syncActiveItem();
    }
}

// --- 更新确认弹窗 ---
let latestUpdateInfo = null;

function escapeUpdateHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function copyTextToClipboard(text) {
    try {
        if (window.isSecureContext && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) {}

    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, textarea.value.length);
        const copied = document.execCommand('copy');
        textarea.remove();
        return Boolean(copied);
    } catch (e) {
        return false;
    }
}

function formatUpdateFailureMessage(res, localVersion, latestVersion) {
    const code = res?.code || 'HTTP_ERROR';
    const statusLabel = res?.httpStatus ? `HTTP ${res.httpStatus}` : '';
    const detail = res?.serverMessage ? `：${res.serverMessage}` : '';

    switch (code) {
        case 'FORBIDDEN':
            return translate(
                '更新失败（HTTP 403）：当前账号没有管理员权限，无法更新全局扩展。请联系管理员操作，或将插件安装到个人扩展目录。',
                'qra_update_err_forbidden'
            );
        case 'NOT_THIRD_PARTY':
            return translate(
                '更新失败：当前插件位于酒馆内置扩展目录，不支持通过扩展接口自动更新或删除，请手动替换或改为通过第三方扩展安装。',
                'qra_update_err_not_third_party'
            );
        case 'NOT_FOUND':
        case 'AMBIGUOUS':
            return translate(
                '更新失败：未能精准定位当前 QR 助手目录，可能已被移动或存在重复目录。请前往【管理扩展程序】手动处理。',
                'qra_update_err_not_found'
            );
        case 'STALE_REMOTE':
            return translate(
                '当前绑定的远程仓库未同步到最新版本（本地版本仍低于远程最新），建议直接使用下方方案删除后通过官方链接重装。',
                'qra_update_err_stale_remote'
            ) + ` (${res?.diskVersion || localVersion} -> ${latestVersion})`;
        case 'CONFLICT':
            return translate(
                '更新失败（HTTP 409）：当前有其他扩展更新任务正在进行，请稍后重试。',
                'qra_update_err_conflict'
            );
        case 'TIMEOUT':
            return translate(
                '更新失败：服务端更新超时或被中断，请稍后重试，或使用下方方案删除重装。',
                'qra_update_err_timeout'
            ) + (statusLabel ? ` (${statusLabel})` : '');
        case 'NETWORK_ERROR':
            return translate(
                '更新失败：无法连接到酒馆后台服务，请确认酒馆仍在运行后重试。',
                'qra_update_err_network'
            );
        case 'DISCOVER_FAILED':
            return translate(
                '更新失败：无法读取酒馆扩展列表，请刷新页面后重试。',
                'qra_update_err_discover'
            ) + (statusLabel ? ` (${statusLabel})` : '');
        case 'SERVER_ERROR':
            if (res?.serverMessage) {
                return translate('更新失败（HTTP 500）', 'qra_update_err_server_prefix') + detail;
            }
            return translate(
                '更新失败（HTTP 500）：服务端执行 Git 更新失败，常见原因为本地文件冲突/被修改、仓库状态异常或瞬时网络波动。可先重试一次，或直接使用下方方案删除后重装。',
                'qra_update_err_server'
            );
        default:
            return translate(
                '更新失败，请查看控制台日志，或使用下方方案删除后重装。',
                'qra_update_err_generic'
            ) + (statusLabel ? ` (${statusLabel})` : '') + detail;
    }
}

function formatDeleteFailureMessage(res) {
    const code = res?.code || 'HTTP_ERROR';
    const statusLabel = res?.httpStatus ? `HTTP ${res.httpStatus}` : '';
    const detail = res?.serverMessage ? `：${res.serverMessage}` : '';

    switch (code) {
        case 'FORBIDDEN':
            return translate(
                '删除失败（HTTP 403）：当前账号没有管理员权限，无法删除全局扩展。请联系管理员或手动删除扩展目录。',
                'qra_delete_err_forbidden'
            );
        case 'NOT_THIRD_PARTY':
            return translate(
                '删除失败：当前插件位于酒馆内置扩展目录，不支持自动删除，请手动清理。',
                'qra_delete_err_not_third_party'
            );
        case 'AMBIGUOUS':
            return translate(
                '删除已取消：检测到多个候选目录，为防止误删已中止操作。请前往【管理扩展程序】手动删除。',
                'qra_delete_err_ambiguous'
            );
        case 'NOT_FOUND':
            return translate(
                '未能找到要删除的目录（可能已被删除），请刷新页面后使用重装链接重新安装。',
                'qra_delete_err_not_found'
            );
        case 'SERVER_ERROR':
            return translate(
                '删除失败（HTTP 500）：服务端删除目录出错（Windows 下可能是 .git 文件被占用导致），请到酒馆【管理扩展程序】或本地扩展目录手动删除后再重新安装。',
                'qra_delete_err_server'
            );
        case 'NETWORK_ERROR':
            return translate(
                '删除失败：无法连接到酒馆后台服务，请确认酒馆仍在运行。',
                'qra_delete_err_network'
            );
        default:
            return translate(
                '删除失败，请前往酒馆【管理扩展程序】手动删除后再重新安装。',
                'qra_delete_err_generic'
            ) + (statusLabel ? ` (${statusLabel})` : '') + detail;
    }
}

function canOfferAutoDelete(code) {
    return ![
        'FORBIDDEN',
        'NOT_THIRD_PARTY',
        'NOT_FOUND',
        'AMBIGUOUS',
        'NETWORK_ERROR',
        'DISCOVER_FAILED'
    ].includes(code);
}

function createUpdateModalHtml(localVersion, latestVersion) {
    const safeLocal = escapeUpdateHtml(localVersion || 'Unknown');
    const safeLatest = escapeUpdateHtml(latestVersion || 'Unknown');
    const safeReinstallUrl = escapeUpdateHtml(REINSTALL_GIT_URL);
    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_UPDATE}">
        <div class="qr-modal-header" data-i18n="qra_modal_update_title">插件更新</div>
        <div class="qr-update-version-box">
            <div class="qr-update-version-row">
                <span class="qr-update-version-label" data-i18n="qra_update_current_version">当前版本</span>
                <span class="qr-update-version-value">${safeLocal}</span>
            </div>
            <div class="qr-update-version-row">
                <span class="qr-update-version-label" data-i18n="qra_update_latest_version">最新版本</span>
                <span class="qr-update-version-value is-latest">${safeLatest}</span>
            </div>
        </div>
        <div class="qr-update-tip">
            <p class="qr-update-tip-text" data-i18n="qra_update_tip">如果更新失败，可以在酒馆扩展页面的【管理扩展程序】列表中手动更新 QR 助手；或者可以直接删除 QR 助手，再使用下方链接重新安装，即可以更新至最新版本（重装不会丢失现有配置）。</p>
            <div class="qr-update-url-row">
                <code class="qr-update-url-code">${safeReinstallUrl}</code>
                <button type="button" id="${Constants.ID_BTN_COPY_REINSTALL_URL}" class="menu_button qr-update-copy-btn" data-i18n="qra_btn_copy">复制</button>
            </div>
            <p class="qr-update-baibao-note" data-i18n="qra_update_baibao_note">更新失败和是否安装柏宝箱/柏宝库插件无关系，不用特意下载柏宝系列。</p>
        </div>
        <div id="${Constants.ID_UPDATE_FEEDBACK}" class="qr-update-feedback" hidden></div>
        <div id="${Constants.ID_UPDATE_RECOVERY}" class="qr-update-recovery" hidden>
            <div class="qr-update-recovery-desc" data-i18n="qra_update_recovery_desc">自动更新失败，可以直接删掉当前旧版再粘贴链接重装（原有配置不会丢失）：</div>
            <button type="button" id="${Constants.ID_BTN_DELETE_SELF}" class="menu_button qr-btn-danger" data-i18n="qra_btn_copy_and_delete">复制链接并立即删除</button>
            <div class="qr-update-recovery-hint" data-i18n="qra_update_recovery_hint">点击后会自动复制重装链接，删除完成并刷新页面后，在酒馆【安装扩展】粘贴链接即可安装最新版本。</div>
        </div>
        <div class="qr-modal-footer">
            <button type="button" id="${Constants.ID_BTN_CONFIRM_UPDATE}" class="menu_button primary" data-i18n="qra_btn_update_now">立即更新</button>
            <button type="button" id="${Constants.ID_BTN_CANCEL_UPDATE}" class="menu_button" data-i18n="qra_btn_cancel">取消</button>
        </div>
    </div>`;
}

function showUpdateModal() {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    const verDisplay = document.getElementById(Constants.ID_VERSION_DISPLAY);
    const localVersion = latestUpdateInfo?.localVersion || verDisplay?.textContent || 'Unknown';
    const latestVersion = latestUpdateInfo?.latestVersion || 'Unknown';

    overlay.innerHTML = createUpdateModalHtml(localVersion, latestVersion);
    overlay.classList.add('visible');

    import('../../../i18n.js').then(({ applyLocale }) => {
        if (typeof applyLocale === 'function') applyLocale();
    });

    const btnUpdate = document.getElementById(Constants.ID_BTN_CONFIRM_UPDATE);
    const btnCancel = document.getElementById(Constants.ID_BTN_CANCEL_UPDATE);
    const btnCopyUrl = document.getElementById(Constants.ID_BTN_COPY_REINSTALL_URL);
    const btnDeleteSelf = document.getElementById(Constants.ID_BTN_DELETE_SELF);
    const feedbackEl = document.getElementById(Constants.ID_UPDATE_FEEDBACK);
    const recoveryEl = document.getElementById(Constants.ID_UPDATE_RECOVERY);
    const urlCodeEl = overlay.querySelector('.qr-update-url-code');

    let isBusy = false;
    let copyResetTimer = null;

    const flashCopyButton = (copied) => {
        if (!btnCopyUrl) return;
        if (copyResetTimer) {
            clearTimeout(copyResetTimer);
            copyResetTimer = null;
        }
        if (copied) {
            btnCopyUrl.textContent = translate('已复制', 'qra_btn_copied');
            btnCopyUrl.classList.add('copied');
        } else {
            btnCopyUrl.textContent = translate('请手动复制', 'qra_btn_copy_manual');
            btnCopyUrl.classList.remove('copied');
            if (urlCodeEl && window.getSelection) {
                const range = document.createRange();
                range.selectNodeContents(urlCodeEl);
                const sel = window.getSelection();
                sel?.removeAllRanges();
                sel?.addRange(range);
            }
        }
        copyResetTimer = setTimeout(() => {
            copyResetTimer = null;
            if (!btnCopyUrl.isConnected) return;
            btnCopyUrl.textContent = translate('复制', 'qra_btn_copy');
            btnCopyUrl.classList.remove('copied');
        }, 1800);
    };

    const setFeedback = (type, message) => {
        if (!feedbackEl) return;
        feedbackEl.className = `qr-update-feedback is-${type}`;
        feedbackEl.textContent = message;
        feedbackEl.hidden = false;
    };

    const setButtonsBusy = (busy) => {
        isBusy = busy;
        if (btnUpdate) btnUpdate.disabled = busy;
        if (btnCancel) btnCancel.disabled = busy;
        if (btnDeleteSelf) btnDeleteSelf.disabled = busy;
    };

    if (btnCancel) {
        btnCancel.onclick = () => {
            if (isBusy) return;
            overlay.classList.remove('visible');
        };
    }

    if (btnCopyUrl) {
        btnCopyUrl.onclick = async () => {
            const copied = await copyTextToClipboard(REINSTALL_GIT_URL);
            flashCopyButton(copied);
        };
    }

    if (btnUpdate) {
        btnUpdate.onclick = async () => {
            if (isBusy) return;
            if (!confirm(translate('更新操作将刷新页面，请确保已保存对话。\n确定更新吗？', 'qra_confirm_update'))) {
                return;
            }

            setButtonsBusy(true);
            btnUpdate.textContent = translate('更新中...', 'qra_updating');
            if (feedbackEl) feedbackEl.hidden = true;

            try {
                const res = await performUpdate(latestVersion);
                if (res.ok) {
                    if (recoveryEl) recoveryEl.hidden = true;
                    const successText = res.code === 'ALREADY_UP_TO_DATE'
                        ? translate('本地文件已是最新，页面即将刷新...', 'qra_alert_update_already_latest')
                        : (
                            translate('更新成功，页面即将刷新...', 'qra_alert_update_success')
                            + (res.shortCommitHash ? ` (${res.shortCommitHash})` : '')
                        );
                    setFeedback('success', successText);
                    setTimeout(() => location.reload(), 1500);
                    return;
                }

                setFeedback('error', formatUpdateFailureMessage(res, localVersion, latestVersion));
                if (recoveryEl) {
                    recoveryEl.hidden = !canOfferAutoDelete(res.code);
                }
                setButtonsBusy(false);
                btnUpdate.textContent = translate('重试更新', 'qra_btn_retry_update');
            } catch (e) {
                setFeedback('error', translate('更新请求发生错误: ', 'qra_alert_update_error') + (e?.message || e));
                if (recoveryEl) recoveryEl.hidden = false;
                setButtonsBusy(false);
                btnUpdate.textContent = translate('重试更新', 'qra_btn_retry_update');
            }
        };
    }

    if (btnDeleteSelf) {
        btnDeleteSelf.onclick = async () => {
            if (isBusy) return;

            // 先在用户点击手势内复制重装链接，避免 confirm() 阻塞后部分浏览器拒绝剪贴板写入
            const copied = await copyTextToClipboard(REINSTALL_GIT_URL);
            if (copied) {
                flashCopyButton(true);
            }

            // 严格预检当前自身目录，确认目标唯一且可删除，再弹确认框
            setButtonsBusy(true);
            const located = await resolveSelfExtensionInfo({ strict: true });
            if (!located.ok) {
                setFeedback('error', formatDeleteFailureMessage(located));
                setButtonsBusy(false);
                return;
            }

            const scopeText = located.isGlobal
                ? translate('全局扩展', 'qra_ext_scope_global')
                : translate('个人扩展', 'qra_ext_scope_local');
            const copyHint = copied
                ? translate('重装链接已自动复制到剪贴板：', 'qra_confirm_delete_copied')
                : translate('自动复制受限，请先记住或手动复制重装链接：', 'qra_confirm_delete_copy_failed');

            const confirmMsg =
                `${translate('即将删除当前 QR 助手目录：', 'qra_confirm_delete_target')}${located.folderPath}（${scopeText}）\n`
                + `${translate('你的白名单、主题、图标等配置不会丢失。', 'qra_confirm_delete_keep_settings')}\n\n`
                + `${copyHint}\n${REINSTALL_GIT_URL}\n\n`
                + `${translate('删除完成后页面将刷新，请前往酒馆【安装扩展】粘贴链接重新安装。\n确定立即删除吗？', 'qra_confirm_delete_proceed')}`;

            if (!confirm(confirmMsg)) {
                setButtonsBusy(false);
                return;
            }

            btnDeleteSelf.textContent = translate('删除中...', 'qra_deleting');
            try {
                const delRes = await performDelete();
                if (delRes.ok) {
                    setFeedback('success', translate('已删除旧版 QR 助手，页面即将刷新...', 'qra_delete_success_inline'));
                    const doneMsg =
                        `${translate('已删除当前 QR 助手：', 'qra_alert_delete_done_prefix')}${delRes.extensionInfo?.folderPath || located.folderPath}\n\n`
                        + `${copied
                            ? translate('重装链接已复制到剪贴板：', 'qra_confirm_delete_copied')
                            : translate('请复制以下链接用于重装：', 'qra_alert_delete_copy_manual')}\n`
                        + `${REINSTALL_GIT_URL}\n\n`
                        + `${translate('点击确定后将刷新页面，刷新后请在酒馆【安装扩展】中粘贴该链接重新安装（原有配置不会丢失）。', 'qra_alert_delete_done_next')}`;
                    alert(doneMsg);
                    location.reload();
                    return;
                }

                setFeedback('error', formatDeleteFailureMessage(delRes));
                setButtonsBusy(false);
                btnDeleteSelf.textContent = translate('复制链接并立即删除', 'qra_btn_copy_and_delete');
            } catch (e) {
                setFeedback('error', translate('删除请求发生错误: ', 'qra_alert_delete_error') + (e?.message || e));
                setButtonsBusy(false);
                btnDeleteSelf.textContent = translate('复制链接并立即删除', 'qra_btn_copy_and_delete');
            }
        };
    }
}

// 更新 UI 状态
export async function refreshUpdateUI(force = false) {
    const btn = document.getElementById(Constants.ID_BTN_CHECK_UPDATE);
    const verDisplay = document.getElementById(Constants.ID_VERSION_DISPLAY);
    
    // 如果是强制检查，先显示 Loading 状态
    if (force && verDisplay) verDisplay.textContent = translate("检测中...", 'qra_checking');

    const result = await checkForUpdates(force);
    latestUpdateInfo = result || null;

    // 只要有结果返回，就优先更新版本号显示
    if (result && verDisplay) {
        verDisplay.textContent = result.localVersion || 'Unknown';
    }

    // 接下来处理“是否有更新”的按钮状态
    const badge = document.getElementById(Constants.ID_NEW_VERSION_BADGE);
    
    if (!result) {
        // 极端情况：没有任何结果
        if (verDisplay) verDisplay.textContent = "Error";
        return;
    }

    if (result.hasUpdate) {
        if (badge) badge.classList.add('visible');
        if (btn) {
            btn.textContent = translate("发现新版本", 'qra_new_version_found');
            btn.classList.add('has-update');
            btn.title = `最新版本: ${result.latestVersion}`;
        }
    } else {
        if (badge) badge.classList.remove('visible');
        if (btn) {
            // 如果 remote 检查失败，显示提示
            if (result.latestVersion === "Check Failed") {
                btn.textContent = translate("检测失败", 'qra_check_failed');
            } else {
                btn.textContent = translate("检查更新", 'qra_btn_check_update');
            }
            btn.classList.remove('has-update');
            btn.removeAttribute('title');
        }
    }
}

// --- 日志面板功能 ---

/**
 * 生成日志弹窗的 HTML 结构
 */
function createLogModalHtml() {
    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_LOG}" style="width: 800px; height: 80vh; max-height: 90vh;">
        <!-- 修改点：添加 flex 布局样式，确保标题在左，按钮组在右 -->
        <div class="qr-modal-header" style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 16px; font-weight: bold;" data-i18n="qra_log_title">运行日志</span>

            <!-- 右侧按钮组容器 -->
            <div style="display: flex; gap: 8px; align-items: center;">
                <button id="${Constants.ID_BTN_COPY_LOG}" class="menu_button qr-log-header-btn" data-i18n="qra_btn_copy">复制</button>
                <button id="${Constants.ID_BTN_DOWNLOAD_LOG}" class="menu_button qr-log-header-btn" data-i18n="qra_btn_download">下载</button>
                <button id="${Constants.ID_BTN_CLEAR_LOG}" class="menu_button qr-log-header-btn" style="color: #d32f2f; border-color: rgba(211, 47, 47, 0.3);" data-i18n="qra_btn_clear">清空</button>

                <!-- 竖线分隔符 -->
                <div style="width: 1px; height: 18px; background: #ccc; margin: 0 6px;"></div>

                <!-- 关闭按钮 -->
                <button class="qr-help-close-btn" onclick="document.getElementById('${Constants.ID_MODAL_OVERLAY}').classList.remove('visible')" title="${translate('关闭', 'qra_title_close')}" style="height: 24px; width: 24px; display: flex; align-items: center; justify-content: center;">
                    <i class="fa-solid fa-xmark" style="font-size: 18px;"></i>
                </button>
            </div>
        </div>

        <div id="${Constants.ID_LOG_VIEWER}" class="qr-log-viewer"></div>
    </div>`;
}

/**
 * 渲染日志内容到视图
 */
function renderLogsToView(viewerElement) {
    if (!viewerElement) return;

    // 获取当前设置的过滤等级
    const filterLevel = Logger.currentLevel;

    // 修改：先 filter 过滤符合等级的日志，再 map 生成 HTML
    viewerElement.innerHTML = Logger.logs
        .filter(log => log.level >= filterLevel)
        .map(log => {
            let color = '#333';
            let bgStyle = '';

            if (log.level === LogLevel.ERROR) color = '#d32f2f';
            else if (log.level === LogLevel.WARN) color = '#f57c00';
            else if (log.level === LogLevel.DEBUG) color = '#757575';

            if (log.category === 'Core') {
                color = '#7b1fa2';
                bgStyle = 'background: rgba(123, 31, 162, 0.05); border-left: 3px solid #7b1fa2; padding-left: 8px;';
            }

            const timeStr = `<span style="color: #999; margin-right: 8px;">[${log.timestamp.split('T')[1].replace('Z','')}]</span>`;
            const catStr = `<span style="font-weight:bold; color: ${color}; margin-right: 8px;">[${log.category}]</span>`;

            let dataPart = '';
            if (log.data) {
                try {
                    // 如果包含堆栈信息 (由 logger.js 处理过)，显示折叠面板
                    if (log.data.stack) {
                        dataPart = `
                        <div style="margin-top: 4px; font-size: 0.85em; opacity: 0.8;">
                            <details>
                                <summary style="cursor: pointer; text-decoration: underline;">${translate('查看错误堆栈 (Stack Trace)', 'qra_stack_trace')}</summary>
                                <pre style="white-space: pre-wrap; word-break: break-all; background: rgba(0,0,0,0.1); padding: 5px; border-radius: 4px; margin-top: 5px; font-family: monospace;">${log.data.stack}</pre>
                            </details>
                        </div>`;
                    } else {
                        // 普通对象，显示简短的 JSON
                        const jsonStr = JSON.stringify(log.data);
                        // 截断太长的日志防止卡顿
                        const displayStr = jsonStr.length > 200 ? jsonStr.substring(0, 200) + '...' : jsonStr;
                        dataPart = `<div style="margin-top: 2px; font-size: 0.85em; opacity: 0.7; font-family: monospace;">Data: ${displayStr}</div>`;
                    }
                } catch (e) {
                    dataPart = `<div style="color: red;">[Data Render Error]</div>`;
                }
            }

            return `<div style="margin-bottom: 6px; border-bottom: 1px solid #f0f0f0; padding-bottom: 4px; ${bgStyle}">
                ${timeStr}${catStr}<span style="color:${color}">${log.message}</span>
                ${dataPart}
            </div>`;
        }).join('');

    viewerElement.scrollTop = viewerElement.scrollHeight;
}

/**
 * 显示日志弹窗
 */
function showLogModal() {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    overlay.innerHTML = createLogModalHtml();
    overlay.classList.add('visible');

    const viewer = document.getElementById(Constants.ID_LOG_VIEWER);
    renderLogsToView(viewer);

    // 绑定事件
    const btnCopy = document.getElementById(Constants.ID_BTN_COPY_LOG);
    if (btnCopy) {
        btnCopy.onclick = () => {
            navigator.clipboard.writeText(Logger.exportLogs()).then(() => {
                const originalText = btnCopy.textContent;
                btnCopy.textContent = translate('已复制!', 'qra_copied');
                setTimeout(() => btnCopy.textContent = originalText, 1500);
            });
        };
    }

    const btnDownload = document.getElementById(Constants.ID_BTN_DOWNLOAD_LOG);
    if (btnDownload) {
        btnDownload.onclick = () => {
            try {
                // 1. 生成 JSON 字符串 (格式化缩进为 2 空格)
                const jsonContent = JSON.stringify(Logger.logs, null, 2);

                // 2. 创建 application/json 类型的 Blob
                const blob = new Blob([jsonContent], { type: 'application/json' });
                const url = URL.createObjectURL(blob);

                // 3. 生成文件名: qr_helper_logs_2023-10-27T10-00-00.json
                const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
                const filename = `qr_helper_logs_${timestamp}.json`;

                // 4. 触发下载
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();

                // 5. 清理
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                Logger.info(LogCategory.SYSTEM, '日志已导出为 JSON 文件');
            } catch (e) {
                Logger.error(LogCategory.SYSTEM, '导出日志失败', e);
                toastr.error(translate('导出日志失败，请查看控制台', 'qra_toastr_export_failed'));
            }
        };
    }

    const btnClear = document.getElementById(Constants.ID_BTN_CLEAR_LOG);
    if (btnClear) {
        btnClear.onclick = () => {
            if (confirm(translate('确定清空所有日志吗？', 'qra_confirm_clear_logs'))) {
                Logger.clear();
                renderLogsToView(viewer);
            }
        };
    }
}

// 初始化日志设置
function initLogSettings() {
    const logLevelSelect = document.getElementById('qr-log-level-select');
    if (logLevelSelect) {
        logLevelSelect.addEventListener('change', (e) => {
            const level = parseInt(e.target.value);

            // 1. 设置运行时级别
            Logger.setLevel(level);

            // 2. 保存到持久化设置
            const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
            settings.logLevel = level;
            saveSettings();

            Logger.info(LogCategory.SYSTEM, `日志级别已更新并保存为: ${e.target.options[e.target.selectedIndex].text}`);

            // 如果日志弹窗当前是打开的，立即重新渲染以应用过滤
            const viewer = document.getElementById(Constants.ID_LOG_VIEWER);
            if (viewer && document.getElementById(Constants.ID_MODAL_LOG)) {
                renderLogsToView(viewer);
            }
        });
    }

    const viewLogsBtn = document.getElementById('qr-view-logs-btn');
    if (viewLogsBtn) {
        viewLogsBtn.addEventListener('click', () => {
            showLogModal();
        });
    }

    // 设置面板直接下载日志
    const downloadLogsPanelBtn = document.getElementById('qr-download-logs-panel-btn');
    if (downloadLogsPanelBtn) {
        downloadLogsPanelBtn.addEventListener('click', () => {
            try {
                // 1. 生成 JSON 字符串 (格式化缩进为 2 空格)
                const jsonContent = JSON.stringify(Logger.logs, null, 2);

                // 2. 创建 application/json 类型的 Blob
                const blob = new Blob([jsonContent], { type: 'application/json' });
                const url = URL.createObjectURL(blob);

                // 3. 生成文件名: qr_helper_logs_2023-10-27T10-00-00.json
                const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
                const filename = `qr_helper_logs_${timestamp}.json`;

                // 4. 触发下载
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();

                // 5. 清理
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                Logger.info(LogCategory.SYSTEM, '日志已导出为 JSON 文件');
            } catch (e) {
                Logger.error(LogCategory.SYSTEM, '导出日志失败', e);
                toastr.error(translate('导出日志失败，请查看控制台', 'qra_toastr_export_failed'));
            }
        });
    }
}

// 导出日志初始化函数供 setupEventListeners 调用
export function setupLogEventListeners() {
    initLogSettings();
}

// --- 排序管理弹窗与拖拽逻辑 ---

function createSortModalHtml(settings) {
    const isCustomChecked = settings.enableCustomSort ? 'checked' : '';
    const showDragArea = settings.enableCustomSort ? '' : 'style="display: none;"';
    return `
        <div class="qr-modal-box" id="${Constants.ID_MODAL_SORT}" style="width: 500px; max-width: 95vw; position: relative;">

            <!-- 内部子弹窗遮罩，样式完全复用设置说明弹窗 -->
            <div id="qr-sort-inner-overlay" style="display: none; position: absolute; inset: 0; background: rgba(0,0,0,0.5); border-radius: 12px; z-index: 50; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
                <div class="qr-modal-box" style="width: 450px; max-width: 90%;">
                    <div class="qr-modal-header" style="display: flex; justify-content: space-between; align-items: center;">
                        <span data-i18n="qra_help_tooltip">查看详细说明</span>
                        <button class="qr-help-close-btn" onclick="document.getElementById('qr-sort-inner-overlay').style.display='none'" title="关闭" data-i18n="[title]qra_title_close">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                    <div class="qr-sort-help-text" style="padding: 15px 10px; overflow-y: auto; max-height: 50vh; line-height: 1.6; font-size: 14px; white-space: pre-wrap;" data-i18n="qra_sort_desc">此模式允许您自定义排列QR菜单上的按钮顺序。
关闭时，QR菜单上的按钮将会自适应排列（默认模式）。
开启时，将会根据以下方式的排列显示在QR菜单上，因此你可以自行拖拽以下分组按钮进行自定义排列。

其中，半透明虚化的按钮表示是当前未启用的脚本/QR，而非半透明虚化的按钮则是表示当前已启用的脚本/QR。

它们在下方的顺序位置，就是您实际打开QR助手菜单面板看到的顺序（启用自定义排序模式）。

而当半透明虚化的按钮在聊天中启用时，那么它就会按照下方区域的位置顺序，显示在QR助手的菜单面板中。

此外，这个半透明虚化的按钮是可以移除。移除之后，如果该按钮启用时，它会默认显示在菜单面板的靠后位置。

如果大家依然不能理解上方的描述，可以直接截图发给AI使其解释，或者在社区原贴询问。</div>
                    <div class="qr-modal-footer">
                        <button class="menu_button primary" data-i18n="qra_btn_read" style="margin: 0 auto;" onclick="document.getElementById('qr-sort-inner-overlay').style.display='none'">已阅</button>
                    </div>
                </div>
            </div>

            <div class="qr-modal-header" style="display: flex; justify-content: space-between; align-items: center;">
                <span data-i18n="qra_sort_title">菜单分组排序管理</span>
                <div style="display: flex; gap: 12px; align-items: center;">
                    <button id="qr-sort-preview-btn" class="qr-help-close-btn" data-i18n="[title]qra_label_preview" title="预览">
                        <i class="fa-solid fa-eye"></i>
                    </button>
                    <button class="qr-help-close-btn" onclick="document.getElementById('${Constants.ID_MODAL_OVERLAY}').classList.remove('visible')">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>

            <div class="qr-sort-toggle-block" style="background: rgba(0,0,0,0.03); padding: 10px; border-radius: 6px; margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-weight: bold;" data-i18n="qra_sort_enable">开启自定义排序模式</span>
                        <i class="fa-solid fa-circle-question qr-sort-help-toggle" id="${Constants.ID_SORT_HELP_TOGGLE}" style="cursor: pointer; color: #999; font-size: 14px;" data-i18n="[title]qra_help_tooltip" title="查看详细说明"></i>
                    </div>
                    <label class="qr-toggle">
                        <input type="checkbox" id="${Constants.ID_SORT_MODE_TOGGLE}" ${isCustomChecked}>
                        <span class="qr-slider"></span>
                    </label>
                </div>
                <div id="qr-sort-inline-desc" style="margin-top: 10px; font-size: 12px; color: #666; white-space: pre-wrap; display: ${!settings.enableCustomSort ? 'block' : 'none'};" data-i18n="qra_sort_inline_desc">此模式允许您自定义排列QR菜单上的按钮顺序。
关闭时，QR菜单上的按钮将会自适应排列（默认模式）。
开启时，将会根据以下方式的排列显示在QR菜单上，因此你可以自行拖拽以下分组按钮进行自定义排列。
您可以点击上方的 <i class="fa-solid fa-circle-question"></i> 图标查看更详细的说明，同时在进行自定义排序时，也可以通过点击右上角的 <i class="fa-solid fa-eye"></i> 图标来实时预览排序的效果。</div>
            </div>

            <div class="qr-sort-columns-container" id="qr-sort-columns-container" ${showDragArea}>
                <div class="qr-sort-column">
                    <div class="qr-sort-list" id="qr-sort-list-left" data-col="left"></div>
                </div>
                <div class="qr-sort-column">
                    <div class="qr-sort-list" id="qr-sort-list-right" data-col="right"></div>
                </div>
            </div>
        </div>`;
}

// 暴露给 ui.js 调用
window.quickReplyMenu = window.quickReplyMenu || {};
window.quickReplyMenu.openSortModal = openSortModal;

// 导出函数供 index.js 使用
export function openSortModal() {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    if (!settings.groupOrder) settings.groupOrder = { left: [], right: [] };

    overlay.innerHTML = createSortModalHtml(settings);
    overlay.classList.add('visible');

    // 预览按钮点击事件
    const previewBtn = document.getElementById('qr-sort-preview-btn');
    if (previewBtn) {
        previewBtn.addEventListener('click', () => {
            // 1. 临时隐藏排序弹窗（保留内部状态）
            overlay.style.display = 'none';

            // 2. 触发小火箭按钮打开菜单
            const rocketBtn = document.getElementById(Constants.ID_ROCKET_BUTTON);
            if (rocketBtn && !rocketBtn.classList.contains('active')) {
                rocketBtn.click();
            }

            // 3. 动态注入"退出预览"按钮到菜单底部
            const menu = document.getElementById(Constants.ID_MENU);
            let exitContainer = null;

            if (menu) {
                // 创建底部包裹容器，确保居中与边框隔离
                exitContainer = document.createElement('div');
                exitContainer.id = 'qr-preview-exit-container';
                exitContainer.style.cssText = 'padding: 12px; display: flex; justify-content: center; align-items: center; border-top: 1px solid var(--qp-border); background: var(--qp-bg); flex-shrink: 0; z-index: 10;';

                // 创建按钮本身
                const exitBtn = document.createElement('button');
                exitBtn.className = 'menu_button primary';
                exitBtn.style.cssText = 'margin: 0; min-width: 140px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);';
                // 适配多语言翻译
                exitBtn.textContent = typeof translate === 'function' ? translate('退出预览', 'qra_btn_exit_preview') : '退出预览';

                // 绑定点击事件：触发菜单关闭
                exitBtn.addEventListener('click', () => {
                    if (rocketBtn && rocketBtn.classList.contains('active')) {
                        rocketBtn.click();
                    }
                });

                exitContainer.appendChild(exitBtn);
                menu.appendChild(exitContainer);

                // 4. 监听菜单的关闭事件（包括点按钮、点遮罩、按 ESC 等所有方式）
                const observer = new MutationObserver((mutations) => {
                    mutations.forEach((mutation) => {
                        if (mutation.attributeName === 'class' && !menu.classList.contains('visible')) {
                            // 菜单已完全关闭，恢复排序弹窗
                            overlay.style.display = '';

                            // 清理动态注入的底部按钮
                            if (exitContainer && exitContainer.parentNode) {
                                exitContainer.parentNode.removeChild(exitContainer);
                            }
                            observer.disconnect(); // 释放内存
                        }
                    });
                });
                observer.observe(menu, { attributes: true });
            } else {
                // 兜底逻辑：意外情况下直接恢复
                overlay.style.display = '';
            }
        });
    }

    // 开关事件绑定
    document.getElementById(Constants.ID_SORT_MODE_TOGGLE).addEventListener('change', (e) => {
        settings.enableCustomSort = e.target.checked;
        saveSettings();

        // 同步更新主页面上的设置按钮文本
        const mainSortBtn = document.getElementById(Constants.ID_BTN_OPEN_SORT);
        if (mainSortBtn) {
            if (settings.enableCustomSort) {
                mainSortBtn.textContent = translate('已开启自定义排序模式', 'qra_sort_btn_enabled');
                // 改写为对应翻译 key，避免 removeAttribute('data-i18n') 触发酒馆 i18n.js MutationObserver 空值报错
                mainSortBtn.setAttribute('data-i18n', 'qra_sort_btn_enabled');
            } else {
                mainSortBtn.textContent = translate('设置', 'qra_btn_settings');
                mainSortBtn.setAttribute('data-i18n', 'qra_btn_settings');
            }
        }

        // 动态显示/隐藏帮助图标
        const helpToggle = document.getElementById(Constants.ID_SORT_HELP_TOGGLE);
        if (helpToggle) {
            helpToggle.style.display = settings.enableCustomSort ? 'inline' : 'none';
        }

        // 动态显示/隐藏内联说明文本 (当自定义排序禁用时，显示这段文本)
        const inlineDesc = document.getElementById('qr-sort-inline-desc');
        if (inlineDesc) {
            inlineDesc.style.display = !settings.enableCustomSort ? 'block' : 'none';
        }

        // 动态显示/隐藏拖拽区域
        const dragContainer = document.getElementById('qr-sort-columns-container');
        if (dragContainer) {
            dragContainer.style.display = settings.enableCustomSort ? 'flex' : 'none';
        }

        // 如果开启自定义排序，渲染分组列表
        if (settings.enableCustomSort) {
            renderSortLists(settings);
        }
    });

    // 帮助图标点击弹窗
    const helpToggle = document.getElementById(Constants.ID_SORT_HELP_TOGGLE);
    if (helpToggle) {
        helpToggle.style.display = settings.enableCustomSort ? 'inline' : 'none';
        helpToggle.addEventListener('click', () => {
            const innerOverlay = document.getElementById('qr-sort-inner-overlay');
            if (innerOverlay) {
                innerOverlay.style.display = 'flex';
            }
        });
    }

    // 只在开启自定义排序时渲染分组列表
    if (settings.enableCustomSort) {
        renderSortLists(settings);
    }
}

// --- 实时深度内存扫描仪 ---
// 作用：绕过激活和显示限制，从酒馆底层内存中揪出所有隐藏、禁用或其他角色的按钮
function scanAllMemoryForButtons() {
    const resultMap = new Map();
    const stContext = window.SillyTavern?.getContext();

    const addBtn = (groupName, label) => {
        if (!groupName || !label) return;
        if (!resultMap.has(groupName)) resultMap.set(groupName, new Set());
        resultMap.get(groupName).add(label);
    };

    // 1. 扫描 QR V2 (包含当前加载但被设置为 Hidden 的分组)
    if (window.quickReplyApi?.settings) {
        const scanQr = (setList) => {
            if (!Array.isArray(setList)) return;
            setList.forEach(link => {
                if (link?.set?.name && Array.isArray(link.set.qrList)) {
                    link.set.qrList.forEach(qr => {
                        if (qr.label) addBtn(link.set.name, qr.label.trim());
                    });
                }
            });
        };
        scanQr(window.quickReplyApi.settings.config?.setList);
        scanQr(window.quickReplyApi.settings.chatConfig?.setList);
        scanQr(window.quickReplyApi.settings.charConfig?.setList);
    }

    // 2. 扫描 LWB / 小白X (包含被设置为 Disabled 的任务)
    if (window.XBTasks) {
        const getTasks = (source) => Array.isArray(source) ? source : [];
        getTasks(window.XBTasks.global).forEach(t => { if (t.name) addBtn(`LWB-global-${t.name}`, t.name.trim()); });
        getTasks(window.XBTasks.preset).forEach(t => { if (t.name) addBtn(Constants.LWB_PRESET_GROUP_KEY, t.name.trim()); });

        let currentCharName = "Character";
        const hasCharId = stContext?.characterId !== undefined && stContext?.characterId !== null;
        if (hasCharId && stContext.characters) {
            currentCharName = stContext.characters[stContext.characterId]?.name || "Character";
        }
        getTasks(window.XBTasks.character).forEach(t => { if (t.name) addBtn(currentCharName, t.name.trim()); });
    }

    // 3. 扫描酒馆内存中的所有角色 (挖掘其他角色的私有按钮)
    if (stContext?.characters) {
        stContext.characters.forEach(char => {
            const exts = char.data?.extensions || {};

            // 挖掘其他角色的 LWB 任务（同时兼容新版 xiaobaix-tasks.tasks 与旧版 XBTasks）
            const lwbCharTasks = Array.isArray(exts['xiaobaix-tasks']?.tasks)
                ? exts['xiaobaix-tasks'].tasks
                : (Array.isArray(exts.XBTasks) ? exts.XBTasks : null);
            if (lwbCharTasks) {
                lwbCharTasks.forEach(t => {
                    if (t?.name) addBtn(char.name, t.name.trim());
                });
            }

            // 挖掘其他角色的 QRv2 配置 (尝试兼容不同的存储键名)
            const qrData = exts['quick-reply'] || exts['ch_quick_reply'] || exts['qr'];
            if (qrData) {
                const setList = Array.isArray(qrData) ? qrData : (Array.isArray(qrData.setList) ? qrData.setList : null);
                if (setList) {
                    setList.forEach(setObj => {
                        const set = setObj.set || setObj; // 兼容不同结构
                        if (set.name && Array.isArray(set.qrList)) {
                            set.qrList.forEach(qr => {
                                if (qr.label) addBtn(set.name, qr.label.trim());
                            });
                        }
                    });
                }
            }
        });
    }

    return resultMap;
}

function getCurrentOpenAiPresetName() {
    try {
        const stContext = window.SillyTavern?.getContext?.();
        if (stContext?.mainApi && stContext.mainApi !== 'openai') return '';
        const pmName = stContext?.getPresetManager?.('openai')?.getSelectedPresetName?.();
        if (pmName) return String(pmName).trim();
        const thName = window.TavernHelper?.getLoadedPresetName?.();
        return thName ? String(thName).trim() : '';
    } catch {
        return '';
    }
}

// --- 替换原有的 renderSortLists 方法 ---
function renderSortLists(settings) {
    // 1. 获取当前界面上激活的按钮
    const { scripts, standard } = fetchQuickReplies();
    const whitelist = Array.isArray(settings.whitelist) ? settings.whitelist : [];

    // 白名单过滤：已在白名单中的项不应出现在排序管理中
    const generateId = (item) => {
        if (item.source === 'JSSlashRunner') return `JSR::${item.scriptId}`;
        if (item.source === 'QuickReplyV2') return `QRV2::${item.setName}`;
        if (item.source === 'LittleWhiteBox') {
            if (item.taskScope === 'character') return 'LWB::Character_Set';
            return `LWB::${item.taskScope}::${item.taskId}`;
        }
        if (item.source === 'RawDomElement') return item.domId;
        return null;
    };
    const isWhitelisted = (item) => {
        const id = generateId(item);
        return id && whitelist.includes(id);
    };

    const groupDataMap = new Map();
    const allItems = [...scripts, ...standard].filter(item => !isWhitelisted(item));
    allItems.forEach(item => {
        if (item.setName) {
            if (!groupDataMap.has(item.setName)) {
                groupDataMap.set(item.setName, []);
            }
            groupDataMap.get(item.setName).push(item);
        }
    });

    // 2. 实时深度内存扫描，获取幽灵数据
    const memoryScannerMap = scanAllMemoryForButtons();

    // 3. 孤儿收容：发现新分组则补充到底部
    groupDataMap.forEach((items, name) => {
        if (!settings.groupOrder.left.includes(name) && !settings.groupOrder.right.includes(name)) {
            const isScript = items.some(item => item.source === 'JSSlashRunner' || item.source === 'LittleWhiteBox');
            if (isScript) settings.groupOrder.left.push(name);
            else settings.groupOrder.right.push(name);
        }
    });

    // 4. 渲染单列逻辑
    const renderList = (colId, listKey) => {
        const listEl = document.getElementById(colId);
        listEl.innerHTML = '';

        settings.groupOrder[listKey].forEach(name => {
            const groupItems = groupDataMap.get(name) || [];
            const isActive = groupItems.length > 0;

            // 如果是幽灵分组，尝试从内存扫描结果中提取按钮
            let ghostItems = [];
            if (!isActive && memoryScannerMap.has(name)) {
                ghostItems = Array.from(memoryScannerMap.get(name)).map(label => ({ label }));
            }

            // 决定当前应当显示的按钮数量
            const displayCount = isActive ? groupItems.length : ghostItems.length;

            // 创建分组容器
            const groupContainer = document.createElement('div');
            groupContainer.className = 'qr-sort-group';
            if (!isActive) groupContainer.classList.add('ghost');

            // 分组头部（可拖拽）
            const headerEl = document.createElement('div');
            headerEl.className = 'qr-sort-group-header';
            headerEl.draggable = true;
            headerEl.dataset.name = name;

            const itemCount = displayCount > 0 ? `<span class="qr-sort-item-count">${displayCount}</span>` : '';

            // LWB分组统一加前缀以匹配白名单显示
            let displayName = name;
            const isLwbPresetGroup = name === Constants.LWB_PRESET_GROUP_KEY;
            const isLwbActive = groupItems.some(item => item.source === 'LittleWhiteBox');

            if (isLwbPresetGroup) {
                const presetName = isActive ? getCurrentOpenAiPresetName() : '';
                displayName = presetName ? `小白X-预设 (${presetName})` : '小白X-预设';
            } else if (isLwbActive) {
                const firstLwbItem = groupItems.find(item => item.source === 'LittleWhiteBox');
                if (firstLwbItem.isLwbCharSet) {
                    displayName = `小白X-${name}`;
                } else {
                    displayName = `小白X-${firstLwbItem.taskId}`;
                }
            } else {
                if (name.startsWith('LWB-global-')) {
                    displayName = `小白X-${name.replace('LWB-global-', '')}`;
                } else if (name.startsWith('LWB-preset-')) {
                    displayName = `小白X-${name.replace('LWB-preset-', '')}`;
                }
            }

            const delBtnHtml = !isActive ? `<button class="qr-sort-del-btn" title="${translate('删除记录', 'qra_sort_del_record')}"><i class="fa-solid fa-trash-can"></i></button>` : '';

            headerEl.innerHTML = `
                <div style="display:flex; align-items:center; flex:1; overflow:hidden;">
                    <i class="fa-solid fa-grip-lines qr-sort-drag-handle"></i>
                    <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:bold;">${escapeUpdateHtml(displayName)}</span>
                    ${itemCount}
                </div>
                ${delBtnHtml}
                <button class="qr-sort-expand-btn" title="${translate('展开/收起', 'qra_sort_expand_collapse')}">
                    <i class="fa-solid fa-chevron-down"></i>
                </button>
            `;

            // 【Bug 修复】为幽灵分组的删除按钮绑定 onclick 事件
            const delBtn = headerEl.querySelector('.qr-sort-del-btn');
            if (delBtn) {
                delBtn.onclick = (e) => {
                    e.stopPropagation();
                    const arr = settings.groupOrder[listKey];
                    const idx = arr.indexOf(name);
                    if (idx > -1) arr.splice(idx, 1);
                    groupContainer.remove();
                    saveSettings();
                };
            }

            // 展开/收起按钮
            const expandBtn = headerEl.querySelector('.qr-sort-expand-btn');
            const contentEl = document.createElement('div');
            contentEl.className = 'qr-sort-group-content';
            contentEl.style.display = 'none'; // 默认收起

            expandBtn.onclick = (e) => {
                e.stopPropagation();
                const isExpanded = contentEl.style.display !== 'none';
                contentEl.style.display = isExpanded ? 'none' : 'block';
                expandBtn.querySelector('i').className = isExpanded ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
            };

            // --- 渲染内部按钮 ---
            const itemsToRender = isActive ? groupItems : ghostItems;

            if (itemsToRender.length > 0) {
                itemsToRender.forEach(item => {
                    const btnEl = document.createElement('div');
                    btnEl.className = 'qr-sort-group-item';

                    // 幽灵状态按钮样式弱化，以作视觉区分
                    if (!isActive) {
                        btnEl.classList.add('is-ghost');
                    }

                    btnEl.innerHTML = `<span>${item.label || item.name || 'Unknown'}</span>`;
                    contentEl.appendChild(btnEl);
                });
            } else {
                contentEl.innerHTML = `<div style="padding:10px; text-align:center; color:#999; font-size:12px;">${translate('该分组当前未在酒馆内存中找到有效按钮', 'qra_sort_group_empty')}</div>`;
            }

            groupContainer.appendChild(headerEl);
            groupContainer.appendChild(contentEl);
            listEl.appendChild(groupContainer);

            // 绑定拖拽事件到头部
            bindDragEvents(headerEl, groupContainer);
        });

        // 为空列绑定接收拖拽的能力
        listEl.addEventListener('dragover', e => {
            e.preventDefault();
            const draggingGroup = document.querySelector('.qr-sort-group.dragging');
            if (draggingGroup && !listEl.contains(draggingGroup)) {
                listEl.appendChild(draggingGroup);
            }
        });
    };

    renderList('qr-sort-list-left', 'left');
    renderList('qr-sort-list-right', 'right');
}

let draggedItem = null;
let draggedGroup = null;

function bindDragEvents(headerEl, groupContainer) {
    // ==================================================
    // 1. 保留原有的电脑端 HTML5 鼠标拖拽逻辑
    // ==================================================
    headerEl.addEventListener('dragstart', (e) => {
        draggedItem = headerEl;
        draggedGroup = groupContainer;

        // 核心修复：延迟添加 dragging 类。
        // HTML5 拖拽会在触发的瞬间截取视觉快照作为 Ghost 影像。
        // 延迟执行能确保浏览器截取到完整的可见图像，避免影像变成透明。
        setTimeout(() => {
            if (draggedGroup) draggedGroup.classList.add('dragging');
        }, 0);

        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', '');
        }
    });

    headerEl.addEventListener('dragend', () => {
        if (draggedGroup) draggedGroup.classList.remove('dragging');
        draggedItem = null;
        draggedGroup = null;
        saveSortOrderFromDOM();
    });

    // 核心修复：扩大拖放接收区。直接绑定到 groupContainer 而非 headerEl，吸附将极为精准。
    groupContainer.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (groupContainer === draggedGroup || !draggedGroup) return;

        const listEl = groupContainer.parentNode;
        const rect = groupContainer.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;

        try {
            if (e.clientY < midpoint) {
                listEl.insertBefore(draggedGroup, groupContainer);
            } else {
                listEl.insertBefore(draggedGroup, groupContainer.nextSibling);
            }
        } catch (err) {}
    });

    // ==================================================
    // 2. 移动端纯 JS 触摸 (Touch) 接管逻辑
    // ==================================================
    let touchTimer = null;
    let isTouchDragging = false;
    let startY = 0;
    let startX = 0;
    let cloneEl = null;

    headerEl.addEventListener('touchstart', (e) => {
        // 防止误触内部的展开/删除按钮
        if (e.target.closest('button')) return;

        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;

        // 设定 300ms 长按才激活拖拽，区分普通滑动
        touchTimer = setTimeout(() => {
            isTouchDragging = true;
            draggedItem = headerEl;
            draggedGroup = groupContainer;
            groupContainer.classList.add('dragging');

            // 1. 创建跟随手指的视觉克隆体
            cloneEl = groupContainer.cloneNode(true);
            cloneEl.classList.remove('dragging');
            cloneEl.classList.add('qr-sort-drag-clone');

            // 获取初始位置锁定
            const rect = groupContainer.getBoundingClientRect();
            cloneEl.style.width = `${rect.width}px`;
            cloneEl.style.left = `${rect.left}px`;
            cloneEl.style.top = `${rect.top}px`;
            document.body.appendChild(cloneEl);

            // 提供微弱震动反馈
            if (navigator.vibrate) navigator.vibrate(50);
        }, 300);
    }, { passive: true });

    headerEl.addEventListener('touchmove', (e) => {
        if (!isTouchDragging) {
            // 如果滑动超过一定距离，取消拖拽判定
            if (Math.abs(e.touches[0].clientY - startY) > 10 || Math.abs(e.touches[0].clientX - startX) > 10) {
                clearTimeout(touchTimer);
            }
            return;
        }

        // 拦截浏览器的默认滚动行为
        if (e.cancelable) e.preventDefault();

        const touch = e.touches[0];

        // 2. 更新克隆体位置 (使用 transform 保证 GPU 流畅渲染)
        if (cloneEl) {
            const deltaX = touch.clientX - startX;
            const deltaY = touch.clientY - startY;
            cloneEl.style.transform = `translate(${deltaX}px, ${deltaY}px) scale(1.02)`;
        }

        // 3. 核心魔法变更：使用 visibility 替代 display: none
        // 这样原元素仍然占据空间，下方的列表不会塌陷上移，彻底解决跳变现象
        groupContainer.style.visibility = 'hidden';
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        groupContainer.style.visibility = '';

        if (!target) return;

        // 4. 终极防报错：确保全局节点未被意外清空
        if (!draggedGroup || !draggedGroup.parentNode) return;

        const targetHeader = target.closest('.qr-sort-group-header');
        if (targetHeader && targetHeader !== headerEl) {
            // 碰到了另一个分组，计算位置并挤兑
            const targetGroup = targetHeader.closest('.qr-sort-group');
            const listEl = targetGroup.parentNode;
            const rect = targetHeader.getBoundingClientRect();
            const midpoint = rect.top + rect.height / 2;

            try {
                if (touch.clientY < midpoint) {
                    listEl.insertBefore(draggedGroup, targetGroup);
                } else {
                    listEl.insertBefore(draggedGroup, targetGroup.nextSibling);
                }
            } catch (err) {
                // 吞掉极少数极端情况下的并发渲染错误
            }
        } else {
            // 碰到了空白列（跨列拖拽支持）
            const targetList = target.closest('.qr-sort-list');
            if (targetList && !targetList.contains(draggedGroup)) {
                try {
                    targetList.appendChild(draggedGroup);
                } catch (err) {}
            }
        }
    }, { passive: false });

    const endTouchDrag = () => {
        clearTimeout(touchTimer);
        if (isTouchDragging) {
            isTouchDragging = false;
            groupContainer.classList.remove('dragging');

            // 5. 销毁克隆体
            if (cloneEl) {
                cloneEl.remove();
                cloneEl = null;
            }

            draggedItem = null;
            draggedGroup = null;
            saveSortOrderFromDOM();
        }
    };

    headerEl.addEventListener('touchend', endTouchDrag);
    headerEl.addEventListener('touchcancel', endTouchDrag);
}

function saveSortOrderFromDOM() {
    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];

    const getNames = (colId) => {
        const groups = document.querySelectorAll(`#${colId} .qr-sort-group`);
        return Array.from(groups).map(el => el.querySelector('.qr-sort-group-header').dataset.name);
    };

    settings.groupOrder.left = getNames('qr-sort-list-left');
    settings.groupOrder.right = getNames('qr-sort-list-right');
    saveSettings();
}

// --- 公告弹窗逻辑 ---
function createAnnouncementModalHtml() {
    const lang = getCurrentLocale();
    const content = announcementDocs[lang] || announcementDocs['en'] || announcementDocs['zh-cn'];

    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_ANNOUNCEMENT}">
        <div style="padding: 10px 15px; overflow-y: auto; max-height: 50vh; color: #000; line-height: 1.6; font-size: 14px;">
            ${content}
        </div>
        <div class="qr-modal-footer">
            <button id="${Constants.ID_BTN_CLOSE_ANNOUNCEMENT}" class="menu_button primary" data-i18n="qra_btn_read">已阅</button>
        </div>
    </div>`;
}

export function showAnnouncementModalIfNeeded() {
    const announcementId = Constants.ANNOUNCEMENT_ID;
    if (!announcementId) return;

    const settings = window.SillyTavern.getContext().extensionSettings[Constants.EXTENSION_NAME];
    const ANNOUNCEMENT_KEY = `announcement_read_${announcementId}`;

    // 如果已经阅读过了，直接跳过
    if (!settings || settings[ANNOUNCEMENT_KEY]) return;

    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    // 生成并显示弹窗
    overlay.innerHTML = createAnnouncementModalHtml();
    overlay.classList.add('visible');

    // 当展现弹窗的瞬间立刻标记为已读并保存设置
    // 这样即便用户不点关闭而是直接刷新网页，弹窗下次也不会再出现了
    settings[ANNOUNCEMENT_KEY] = true;
    saveSettings();

    // 重新应用翻译，确保"已阅"按钮根据系统语言变换
    import('../../../i18n.js').then(({ applyLocale }) => {
        if (typeof applyLocale === 'function') applyLocale();
    });

    // 绑定关闭事件
    const btnClose = document.getElementById(Constants.ID_BTN_CLOSE_ANNOUNCEMENT);
    if (btnClose) {
        btnClose.onclick = () => {
            overlay.classList.remove('visible');
        };
    }
}

// --- 设置项独立说明弹窗逻辑 ---
function createSettingHelpModalHtml(helpKey) {
    let titleI18n = '';
    let defaultTitle = '';
    let contentI18n = '';
    let defaultContent = '';

    if (helpKey === 'autoshrink') {
        titleI18n = 'qra_card_autoshrink_title';
        defaultTitle = '按钮自动折叠';
        contentI18n = 'qra_setting_help_autoshrink';
        defaultContent = '启用该功能后，插件将会将聊天输入框上方的按钮区域都折叠起来。\n\n而当点击鼠标移动到或者手动点击输入框区域时，则又会自动展开显示所有按钮。\n\n该功能可以与白名单按钮搭配使用，因为只有白名单按钮（或输入助手按钮）才会在聊天输入框上方显示。如果大家使用QR助手时，不了解或者没有使用白名单功能以及输入助手则可以不用开启。';
    } else if (helpKey === 'backdrop') {
        titleI18n = 'qra_card_backdrop_title';
        defaultTitle = '聊天背景模糊效果';
        contentI18n = 'qra_setting_help_backdrop';
        defaultContent = '启用该功能后，当每次点击聊天输入框右边发送按钮左边的QR助手按钮打开菜单面板时，聊天背景都会进行模糊处理。\n\n打个比方，这就跟手机切后台一样，切后台时桌面是模糊的。该功能实现的就是这种效果，打开菜单面板时把聊天背景模糊化处理。\n\n因此，该功能有利于减少视觉疲劳。';
    } else if (helpKey === 'combined') {
        titleI18n = 'qra_card_combined_title';
        defaultTitle = '合并快速回复';
        contentI18n = 'qra_setting_help_combined';
        defaultContent = '启用该功能后，将会使聊天输入框上方的按钮都紧贴在一块，而不是每个脚本/QR的内的按钮都单独为一行。\n\n该功能也是搭配白名单功能使用的，因为只有移入白名单的按钮才会保留显示在聊天输入框区域上方。\n\n这个功能实际上就是酒馆原生的快速回复中的"合并快速回复"，是一个开关，作用完全一样（大家在快速回复或者QR助手中开启/禁用该开关都是可以的，这两个地方是双向同步更新的）。\n\n在QR助手也重复做这个开关主要是方便大家进行启用/禁用。';
    } else if (helpKey === 'panelGlass') {
        titleI18n = 'qra_card_panel_glass_title';
        defaultTitle = '菜单毛玻璃效果';
        contentI18n = 'qra_setting_help_panel_glass';
        defaultContent = '启用该功能后，QR助手菜单面板本体将切换为半透明磨砂毛玻璃质感，可自由叠加到全部 UI 主题之上。\n\n该效果与「聊天背景模糊效果」（对菜单背后的整页聊天背景施加模糊遮罩）相互独立，可以单独开启，也可以与「菜单面板背景」搭配呈现柔和的磨砂立绘质感。';
    } else if (helpKey === 'panelBg') {
        titleI18n = 'qra_card_panel_bg_title';
        defaultTitle = '菜单面板背景';
        contentI18n = 'qra_setting_help_panel_bg';
        defaultContent = '允许为菜单面板本体叠加底图，提供四种模式：\n\n1. 不设置背景图（纯色背景）：仅显示所选 UI 主题配色与纹理。\n2. 当前角色卡作为背景图：自动读取当前聊天角色的高清头像作为菜单底图，切换角色时自动更新。\n3. 当前User头像作为背景图：自动读取当前用户（Persona）的高清头像作为菜单底图，切换 Persona 时自动更新。\n4. 上传自定义图片（图床链接）：点击后在弹窗中粘贴图片直链，或快捷选用在「按钮图标」页面保存过的自定义图标。\n\n搭配「菜单毛玻璃效果」开启时，底图会柔焦雾化并与主题色调自然融合，兼顾美观与按钮文字可读性。';
    } else if (helpKey === 'quickAppearance') {
        titleI18n = 'qra_card_quick_appearance_title';
        defaultTitle = '快速外观设置';
        contentI18n = 'qra_setting_help_quick_appearance';
        defaultContent = '开启该开关后，QR助手菜单面板顶部将始终显示「快速外观设置」栏，方便您随时直接切换 UI 主题、面板背景、按钮图标、毛玻璃与聊天背景模糊。\n\n所有 UI 设置项修改后都会实时自动保存生效，无需点击【完成设置】按钮；若需临时腾出空间，也可点击该区域右上角的折叠图标将其收起。\n\n点击【完成设置】按钮或关闭本开关后，该设置栏将不再显示。';
    } else if (helpKey === 'sort') {
        titleI18n = 'qra_card_sort_title';
        defaultTitle = '菜单按钮排序';
        contentI18n = 'qra_setting_help_sort';
        defaultContent = '启用该功能后，QR助手的菜单中的按钮将会按照您设置的顺序位置进行排序。\n\n该功能默认禁用，禁用时由插件设计的逻辑对菜单中的按钮进行自适应排序。\n\n插件设计的排序逻辑是比较符合大多数人的习惯，一般也够用了，当然也欢迎大家按照自己的习惯进行自定义排序。\n\n该功能启用后，选项右侧的"设置"按钮将会变为"已开启自定义排序模式"。';
    }

    return `
    <div class="qr-modal-box" id="${Constants.ID_MODAL_SETTING_HELP}" style="max-width: 500px;">
        <div class="qr-modal-header" style="display: flex; justify-content: space-between; align-items: center;">
            <span data-i18n="${titleI18n}">${defaultTitle}</span>
            <button class="qr-help-close-btn" onclick="document.getElementById('${Constants.ID_MODAL_OVERLAY}').classList.remove('visible')" title="关闭" data-i18n="[title]qra_title_close">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div class="qr-sort-help-text" style="padding: 15px 10px; overflow-y: auto; max-height: 50vh; line-height: 1.6; font-size: 14px; white-space: pre-wrap;" data-i18n="${contentI18n}">${defaultContent}</div>
        <div class="qr-modal-footer">
            <button id="${Constants.ID_BTN_CLOSE_SETTING_HELP}" class="menu_button primary" data-i18n="qra_btn_read" style="margin: 0 auto;">已阅</button>
        </div>
    </div>`;
}

function openSettingHelpModal(helpKey) {
    const overlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (!overlay) return;

    overlay.innerHTML = createSettingHelpModalHtml(helpKey);
    overlay.classList.add('visible');

    // 重新应用翻译，确保刚生成的弹窗内容被正确转换为所选语言
    import('../../../i18n.js').then(({ applyLocale }) => {
        if (typeof applyLocale === 'function') applyLocale();
    });

    const btnClose = document.getElementById(Constants.ID_BTN_CLOSE_SETTING_HELP);
    if (btnClose) {
        btnClose.onclick = () => {
            overlay.classList.remove('visible');
        };
    }
}
