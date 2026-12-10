// ui.js
import * as Constants from './constants.js';
import { fetchQuickReplies } from './api.js';
import { sharedState } from './state.js';
import { applyWhitelistDOMChanges } from './whitelist.js';
import { Logger, LogCategory } from './logger.js';
import { saveSettings, applyThemeStyles, applyThemeWithRipple, updateIconDisplay, buildThemeOptionsHtml, syncAppearanceControls, openPanelBgCustomModal, copyThemeTokensToOverlay } from './settings.js';
import { enhanceSettingsSelects, closeAllSettingsSelects, destroySettingsSelects } from './custom-select.js';
import { translate } from '../../../i18n.js';

// 滚动条自动隐藏/显示逻辑辅助函数 (导出供 Settings 使用)
export const attachScrollListener = (element) => {
    let scrollTimeout;
    element.addEventListener('scroll', () => {
        // 添加类名以显示滚动条
        if (!element.classList.contains('is-scrolling')) {
            element.classList.add('is-scrolling');
        }

        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
            element.classList.remove('is-scrolling');
        }, 500); // 停止滚动 0.5s 后隐藏
    }, { passive: true });

    // 鼠标悬停时也显示滚动条，防止用户想拖动时消失
    element.addEventListener('mouseenter', () => element.classList.add('is-scrolling'));
    element.addEventListener('mouseleave', () => element.classList.remove('is-scrolling'));
};

export function createMenuElement() {
    const menu = document.createElement('div');
    menu.id = Constants.ID_MENU;
    menu.setAttribute('role', 'dialog');
    menu.tabIndex = -1;

    // 1. 创建内容包裹层 (承载原来的左右两栏)
    const bodyContainer = document.createElement('div');
    bodyContainer.className = 'qr-body-container';

    // 2. 左栏
    const leftColumn = document.createElement('div');
    leftColumn.className = 'column column-left';
    const leftList = document.createElement('div');
    leftList.className = 'action-list';
    leftList.id = 'qr-list-left';
    attachScrollListener(leftList);
    leftColumn.appendChild(leftList);

    // 3. 右栏
    const rightColumn = document.createElement('div');
    rightColumn.className = 'column column-right';
    const rightList = document.createElement('div');
    rightList.className = 'action-list';
    rightList.id = 'qr-list-right';
    attachScrollListener(rightList);
    rightColumn.appendChild(rightList);

    // 4. 组装
    bodyContainer.appendChild(leftColumn);
    bodyContainer.appendChild(rightColumn);
    menu.appendChild(bodyContainer);

    return menu;
}

export function createQuickReplyItem(reply) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = Constants.CLASS_ACTION_ITEM;

    item.dataset.label = reply.label?.trim() || '';
    item.dataset.isStandard = String(reply.isStandard !== false);
    item.dataset.setName = reply.setName || 'Unknown';
    item.dataset.source = reply.source || 'Unknown';

    if (reply.source === 'JSSlashRunner') {
        item.dataset.isApiBased = String(!!reply.isApiBased);
        if (reply.isApiBased) item.dataset.buttonId = reply.buttonId;
        item.dataset.scriptId = reply.scriptId;
    } else if (reply.source === 'LittleWhiteBox') {
        item.dataset.taskId = reply.taskId;
        item.dataset.taskScope = reply.taskScope;
    } else if (reply.source === 'RawDomElement') {
        item.dataset.domId = reply.domId;
    }

    // 第四点需求：内部包裹 span 以配合 CSS 实现 margin: auto 居中效果
    const span = document.createElement('span');

    // 支持渲染第三方插件传入的图标 HTML 标签
    if (item.dataset.label.includes('<i ') || item.dataset.label.includes('<img ')) {
        span.innerHTML = item.dataset.label;
    } else {
        span.textContent = item.dataset.label;
    }
    item.appendChild(span);

    // 第三点需求：移除原生 title，使用自定义悬停逻辑
    item.removeAttribute('title');

    // =========================================================
    // 配置：是否启用详细信息弹窗 (默认禁用)
    // 如果需要恢复悬停/长按显示信息，请将下方变量设为 true
    const ENABLE_MENU_TOOLTIPS = false;
    // =========================================================

    if (ENABLE_MENU_TOOLTIPS) {
        // 绑定悬停事件显示自定义 Tooltip
        item.addEventListener('mouseenter', (e) => {
            showTooltip(e, reply);
        });
        item.addEventListener('mouseleave', () => {
            hideTooltip();
        });
    }

    // --- 长摁逻辑 (兼容 PC 和 Mobile) ---
    let pressTimer;
    let hasTriggeredSortModal = false; // 标记是否已触发排序弹窗
    const clearTimer = () => {
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
    };

    const handleLongPressStart = (e) => {
        clearTimer();
        hasTriggeredSortModal = false; // 重置触发标记

        // 1. 保留原有的 600ms 提示框逻辑 (如果 ENABLE_MENU_TOOLTIPS 开启的话)
        if (ENABLE_MENU_TOOLTIPS) {
            // ... 原有 toastr 逻辑已在事件监听外独立处理 ...
        }

        // 2. 新增 3000ms 触发自定义排序逻辑
        pressTimer = setTimeout(() => {
            hasTriggeredSortModal = true; // 标记已触发

            // 震动反馈 (支持的设备)
            if (navigator.vibrate) navigator.vibrate(50);

            // 先弹出排序管理弹窗
            if (window.quickReplyMenu && window.quickReplyMenu.openSortModal) {
                window.quickReplyMenu.openSortModal();
            }

            // 延迟关闭菜单，确保弹窗先打开
            requestAnimationFrame(() => {
                sharedState.menuVisible = false;
                updateMenuVisibilityUI();
            });

            // 清除定时器引用，防止重复触发
            pressTimer = null;
        }, 3000); // 长按三秒
    };

    const handleLongPressEnd = (e) => {
        // 如果已经触发过排序弹窗，直接返回
        if (hasTriggeredSortModal) {
            hasTriggeredSortModal = false; // 重置标记
            clearTimer();
            return;
        }
        clearTimer();
    };

    // 绑定 Mobile 和 PC 事件
    item.addEventListener('touchstart', handleLongPressStart, { passive: true });
    item.addEventListener('touchend', handleLongPressEnd, { passive: true });
    item.addEventListener('touchmove', clearTimer, { passive: true });

    item.addEventListener('mousedown', handleLongPressStart);
    item.addEventListener('mouseup', handleLongPressEnd);
    item.addEventListener('mouseleave', clearTimer);

    if (ENABLE_MENU_TOOLTIPS) {
        // 为 600ms 保留单独的计时器防止冲突
        let tooltipTimer;
        item.addEventListener('touchstart', (e) => {
            tooltipTimer = setTimeout(() => {
                // 第二点需求：长摁显示详细信息
                // 1. 来源解析
                let sourceText = translate('未知来源', 'qra_source_unknown');
                if (reply.source === 'JSSlashRunner') sourceText = translate('酒馆助手 (JSR)', 'qra_source_jsr');
                else if (reply.source === 'QuickReplyV2') sourceText = translate('快速回复 (QR)', 'qra_source_qr');
                else if (reply.source === 'LittleWhiteBox') sourceText = translate('小白X (LWB)', 'qra_source_lwb');
                else if (reply.source === 'RawDomElement') sourceText = translate('酒馆插件', 'qra_source_thirdparty') || '酒馆插件';

                // 2. 作用域解析
                let scopeText = translate('角色', 'qra_scope_character');
                if (reply.scope === 'global') scopeText = translate('全局', 'qra_scope_global');
                else if (reply.scope === 'character') scopeText = translate('角色', 'qra_scope_character');
                else if (reply.scope === 'preset') scopeText = translate('预设', 'qra_scope_preset');

                // 兼容旧逻辑防御
                if (!reply.scope && reply.taskScope) {
                     scopeText = reply.taskScope === 'global' ? translate('全局', 'qra_scope_global') : translate('角色', 'qra_scope_character');
                }

                // 3. 脚本/集来源
                const setSource = reply.setName || 'Default';
                const btnName = reply.label;

                // 构建 HTML
                const htmlContent = `
                    <div style="text-align:left; font-size:0.9em; line-height:1.5;">
                        <div>${translate('来源', 'qra_tooltip_source')}: ${sourceText}</div>
                        <div>${translate('范围', 'qra_tooltip_scope')}: ${scopeText}</div>
                        <div>${translate('归属', 'qra_tooltip_belong')}: ${setSource}</div>
                        <div style="margin-top:4px; font-weight:bold; color:red; font-size:1.1em;">${btnName}</div>
                    </div>
                `;

                if (window.toastr) {
                    window.toastr.info(htmlContent, '', {
                        timeOut: 4000,
                        positionClass: 'toast-top-center',
                        preventDuplicates: true,
                        escapeHtml: false // 允许 HTML
                    });
                } else {
                    alert(`${translate('来源', 'qra_tooltip_source')}: ${sourceText}\n${translate('范围', 'qra_tooltip_scope')}: ${scopeText}\n${translate('归属', 'qra_tooltip_belong')}: ${setSource}\n${btnName}`);
                }
            }, 600);
        }, { passive: true });

        item.addEventListener('touchend', () => {
            if (tooltipTimer) {
                clearTimeout(tooltipTimer);
                tooltipTimer = null;
            }
        }, { passive: true });
        item.addEventListener('touchmove', () => {
            if (tooltipTimer) {
                clearTimeout(tooltipTimer);
                tooltipTimer = null;
            }
        }, { passive: true });
    }

    return item;
}

function createEmptyState(text) {
    const div = document.createElement('div');
    div.className = 'empty-state';
    div.textContent = text;
    return div;
}

export function renderQuickReplies(scriptReplies, standardReplies) {
    const leftList = document.getElementById('qr-list-left');
    const rightList = document.getElementById('qr-list-right');

    if (!leftList || !rightList) return;

    const populateContainer = (container, replies, emptyText) => {
        container.innerHTML = '';
        const parentColumn = container.parentElement;
        const oldEmpty = parentColumn.querySelector('.empty-state');
        if (oldEmpty) oldEmpty.remove();

        if (replies && replies.length > 0) {
            container.style.display = 'flex';

            let currentGroup = null;
            replies.forEach((reply, index) => {
                const btn = createQuickReplyItem(reply);

                // 相同来源(setName)合并进同一个 .qr-action-group 容器，彻底消除组内分割线与半透明合成缝隙
                const prev = replies[index - 1];
                const next = replies[index + 1];
                const currSet = reply.setName;

                const isPrevSame = prev && prev.setName === currSet;
                const isNextSame = next && next.setName === currSet;

                btn.addEventListener('click', (e) => {
                     if (window.quickReplyMenu?.handleQuickReplyClick) {
                        window.quickReplyMenu.handleQuickReplyClick(e);
                     }
                });

                if (!isPrevSame && isNextSame) {
                    btn.classList.add('group-start');
                    currentGroup = document.createElement('div');
                    currentGroup.className = 'qr-action-group';
                    currentGroup.appendChild(btn);
                    container.appendChild(currentGroup);
                } else if (isPrevSame && isNextSame) {
                    btn.classList.add('group-middle');
                    if (currentGroup) currentGroup.appendChild(btn);
                    else container.appendChild(btn);
                } else if (isPrevSame && !isNextSame) {
                    btn.classList.add('group-end');
                    if (currentGroup) currentGroup.appendChild(btn);
                    else container.appendChild(btn);
                    currentGroup = null;
                } else {
                    currentGroup = null;
                    container.appendChild(btn);
                }
            });
        } else {
            container.style.display = 'none';
            parentColumn.appendChild(createEmptyState(emptyText));
        }
    };

    // 左栏：显示脚本 (JSR, LWB)
    populateContainer(leftList, scriptReplies, translate('没有可用的脚本按钮', 'qra_empty_scripts'));
    // 右栏：显示标准快速回复 (QR v2)
    populateContainer(rightList, standardReplies, translate('没有可用的快速回复', 'qra_empty_standard'));
}

function showBackdropImmediate(backdrop) {
    if (!backdrop) return;
    // 同时附加 qr-backdrop-blurred 以兼容旧版 style.css 尚未刷新缓存的场景
    backdrop.classList.add('visible', 'qr-backdrop-blurred');
}

function hideBackdropImmediate(backdrop) {
    if (!backdrop) return;
    backdrop.classList.remove('visible', 'qr-backdrop-blurred');
}

export function updateMenuVisibilityUI() {
    const { menu, rocketButton, backdrop } = sharedState.domElements;
    const show = sharedState.menuVisible;

    if (!menu || !rocketButton) return;

    if (show) {
        const docW = document.documentElement?.clientWidth || window.innerWidth;
        const vpW = window.visualViewport ? window.visualViewport.width : window.innerWidth;
        const vw = Math.min(docW, vpW);
        const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        const isMobile = vw < 600;
        const targetWidth = isMobile ? Math.round(vw * 0.94) : Math.round(Math.min(vw * 0.85, 800));

        menu.style.width = `${targetWidth}px`;
        menu.style.maxHeight = `${vh - 40}px`;

        const settings = window.SillyTavern?.getContext()?.extensionSettings?.[Constants.EXTENSION_NAME];

        // 每次打开菜单前同步一次主题、毛玻璃与角色卡/自定义面板背景
        applyThemeStyles();

        // 先在隐藏状态下渲染内容，再显示菜单，避免首次打开时出现"由小变大"的视觉跳变
        try {
            if (shouldShowOnboardingHeader(settings)) {
                renderOnboardingHeader(menu, settings);
            } else {
                removeOnboardingHeader();
            }

            const { scripts, standard } = fetchQuickReplies();
            const { leftList, rightList } = performAutoGrouping(scripts, standard);

            renderQuickReplies(leftList, rightList);
            applyWhitelistDOMChanges();
        } catch (e) {
            Logger.error(LogCategory.UI, '获取回复列表失败', e);
            if (menu) {
                const bodyContainer = menu.querySelector('.qr-body-container');
                if (bodyContainer) {
                    bodyContainer.innerHTML = `
                        <div style="padding: 20px; width: 100%; text-align: center; color: #ff6b6b;">
                            <i class="fa-solid fa-triangle-exclamation" style="font-size: 2em; margin-bottom: 10px;"></i>
                            <div style="font-weight: bold;">${translate('菜单渲染出错', 'qra_menu_render_error')}</div>
                            <div style="font-size: 0.8em; opacity: 0.8; margin-top: 5px;">${e.message || "Unknown Error"}</div>
                            <div style="font-size: 0.8em; opacity: 0.6; margin-top: 10px;">${translate('请按 F12 查看控制台详细日志', 'qra_menu_check_console')}</div>
                        </div>
                    `;
                }
            }
        }

        // 内容就绪后再显示菜单
        menu.classList.add('visible');
        rocketButton.classList.add('active');

        // 仅在设置开启时，才添加旋转动画类名
        if (settings?.enableAvatarRotation) {
            rocketButton.classList.add('qr-avatar-rotated');
        }

        // 遮罩层：与菜单面板同帧直出，确保背景模糊与菜单同步呈现
        if (settings?.enableBackdrop && backdrop) {
            showBackdropImmediate(backdrop);
        } else {
            hideBackdropImmediate(backdrop);
        }
    } else {
        menu.classList.remove('visible');
        closeAllOnboardingPopovers();
        closeAllSettingsSelects();
        hideBackdropImmediate(sharedState.domElements.backdrop);
        rocketButton.classList.remove('active');
        rocketButton.classList.remove('qr-avatar-rotated');
        applyWhitelistDOMChanges();
    }
}

// --- 自定义 Tooltip 逻辑 ---
let tooltipEl = null;

function getTooltipElement() {
    if (!tooltipEl) {
        tooltipEl = document.createElement('div');
        tooltipEl.id = 'qr-tooltip';
        document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
}

export function showTooltip(e, reply, hideLabel = false) {
    const el = getTooltipElement();
    const targetBtn = e.currentTarget;

    // 解析来源信息
    let sourceText = translate('未知来源', 'qra_source_unknown');
    if (reply.source === 'JSSlashRunner') sourceText = translate('酒馆助手 (JSR)', 'qra_source_jsr');
    else if (reply.source === 'QuickReplyV2') sourceText = translate('快速回复 (QR)', 'qra_source_qr');
    else if (reply.source === 'LittleWhiteBox') sourceText = translate('小白X (LWB)', 'qra_source_lwb');
    else if (reply.source === 'RawDomElement') sourceText = translate('酒馆插件', 'qra_source_thirdparty') || '酒馆插件';

    let scopeText = translate('角色', 'qra_scope_character');
    if (reply.scope === 'global') scopeText = translate('全局', 'qra_scope_global');
    else if (reply.scope === 'character') scopeText = translate('角色', 'qra_scope_character');
    else if (reply.scope === 'preset') scopeText = translate('预设', 'qra_scope_preset');

    const setSource = reply.setName || 'Default';
    const displaySource = reply.source === 'LittleWhiteBox' ? 'XB-Task' : setSource;

    let contentHtml = `
        <div style="text-align:left; line-height:1.5;">
            <div style="color:#666; font-size:0.9em;">${translate('来源', 'qra_tooltip_source')}: ${sourceText}</div>
            <div style="color:#666; font-size:0.9em;">${translate('范围', 'qra_tooltip_scope')}: ${scopeText}</div>
    `;

    // 如果不隐藏归属和标题（主菜单模式）
    if (!hideLabel) {
        contentHtml += `
            <div style="color:#666; font-size:0.9em;">${translate('归属', 'qra_tooltip_belong')}: ${displaySource}</div>
            <div style="margin-top:6px; font-weight:600; color:#333; font-size:1.1em; border-top:1px solid #eee; padding-top:4px;">
                ${reply.label}
            </div>
        `;
    }

    contentHtml += `</div>`;
    el.innerHTML = contentHtml;
    el.classList.add('visible');

    const btnRect = targetBtn.getBoundingClientRect();
    const tooltipRect = el.getBoundingClientRect();

    // 改进定位逻辑：检查是否在设置面板（白名单区域）
    const isWhitelistItem = targetBtn.classList.contains('qrq-whitelist-item');
    const isLeftColumn = !isWhitelistItem && targetBtn.closest('.column-left') !== null;

    let top = btnRect.bottom;
    let left = 0;

    if (isWhitelistItem) {
        // 白名单项：统一在按钮右下角对齐
        left = btnRect.left;
    } else if (isLeftColumn) {
        left = btnRect.left - tooltipRect.width;
    } else {
        left = btnRect.right;
    }

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
}

export function hideTooltip() {
    const el = getTooltipElement();
    el.classList.remove('visible');
}

/**
 * 检测当前是否为电脑端设备（用于决定是否展示双击 Ctrl 快捷提示，以及在手机/平板端隐藏副标题）
 */
function isDesktopDevice() {
    if (navigator.userAgentData?.mobile === true) return false;
    const ua = navigator.userAgent || '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|HarmonyOS|Silk|Kindle|PlayBook/i.test(ua)) {
        return false;
    }
    // iPadOS 桌面模式会伪装成 MacIntel，但具备多点触控
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) {
        return false;
    }
    if (typeof window.matchMedia === 'function') {
        const isCoarsePrimary = window.matchMedia('(pointer: coarse)').matches;
        const noHover = window.matchMedia('(hover: none)').matches;
        const hasFinePointer = window.matchMedia('(any-pointer: fine)').matches;
        if ((isCoarsePrimary && !hasFinePointer) || (isCoarsePrimary && noHover)) {
            return false;
        }
    }
    return true;
}

/**
 * 按当前设备类型同步 #qr-assistant-onboarding-header 的桌面端标记与 Ctrl 快捷提示节点
 */
function syncOnboardingDesktopState(header) {
    if (!header) return;
    const isDesktop = isDesktopDevice();
    header.classList.toggle('qr-ob-is-desktop', isDesktop);

    const subtitleEl = header.querySelector('.qr-ob-subtitle');
    if (!subtitleEl) return;

    const existingHint = subtitleEl.querySelector('.qr-ob-shortcut-hint');
    if (isDesktop) {
        if (!existingHint) {
            const hintEl = document.createElement('span');
            hintEl.className = 'qr-ob-shortcut-hint';
            hintEl.textContent = translate('你可以双击 Ctrl 键快速打开/关闭该菜单哦！', 'qra_onboarding_desktop_ctrl_hint');
            subtitleEl.appendChild(hintEl);
        }
    } else if (existingHint) {
        existingHint.remove();
    }
}

/**
 * 判断当前是否应在菜单面板顶部显示「快速外观设置」栏
 */
export function shouldShowOnboardingHeader(settings) {
    if (!settings) return false;
    if (settings.showQuickAppearanceHeader === true) return true;
    const parsedOnboardingVersion = Number(settings.onboardingHeaderVersion);
    const seenOnboardingVersion = Number.isFinite(parsedOnboardingVersion) ? parsedOnboardingVersion : 0;
    return seenOnboardingVersion < Constants.ONBOARDING_HEADER_VERSION;
}

let activeOnboardingCleanup = null;

function cleanupOnboardingResources() {
    if (typeof activeOnboardingCleanup === 'function') {
        const fn = activeOnboardingCleanup;
        activeOnboardingCleanup = null;
        fn();
        return;
    }
    closeAllOnboardingPopovers();
    closeAllSettingsSelects();
    const header = document.getElementById(Constants.ID_ONBOARDING_HEADER);
    if (header) destroySettingsSelects(header);
    document.getElementById(Constants.ID_ONBOARDING_ICON_MENU)?.remove();
    document.getElementById(Constants.ID_ONBOARDING_ICON_BUILTIN_MENU)?.remove();
    document.getElementById(Constants.ID_ONBOARDING_PANEL_BG_MENU)?.remove();
}

export function removeOnboardingHeader() {
    cleanupOnboardingResources();
    const header = document.getElementById(Constants.ID_ONBOARDING_HEADER);
    if (header) header.remove();
}

export function syncOnboardingHeaderUI() {
    const menu = sharedState.domElements.menu || document.getElementById(Constants.ID_MENU);
    const settings = window.SillyTavern?.getContext?.()?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (!menu || !settings) return;

    if (shouldShowOnboardingHeader(settings)) {
        if (sharedState.menuVisible) {
            renderOnboardingHeader(menu, settings);
        }
    } else {
        removeOnboardingHeader();
    }
}

function applyOnboardingCollapsedState(header, isCollapsed) {
    if (!header) return;
    header.classList.toggle('is-collapsed', isCollapsed);
    const btnCollapse = header.querySelector(`#${Constants.ID_ONBOARDING_BTN_COLLAPSE}`);
    if (btnCollapse) {
        const label = isCollapsed
            ? translate('展开快速外观设置', 'qra_onboarding_expand')
            : translate('折叠快速外观设置', 'qra_onboarding_collapse');
        btnCollapse.setAttribute('aria-expanded', String(!isCollapsed));
        btnCollapse.title = label;
        btnCollapse.setAttribute('aria-label', label);
    }
}

/**
 * 显示「完成设置」自定义弹窗（挂载到 <html> 直下，避免被短菜单或酒馆主题 transform 裁切）
 */
function showOnboardingCompleteModal() {
    document.getElementById(Constants.ID_ONBOARDING_DONE_MODAL)?.remove();
    const previousFocus = document.activeElement;

    const overlay = document.createElement('div');
    overlay.id = Constants.ID_ONBOARDING_DONE_MODAL;
    overlay.className = 'qr-ob-done-modal-overlay';
    overlay.innerHTML = `
        <div class="qr-ob-done-modal-box" role="dialog" aria-modal="true" aria-labelledby="${Constants.ID_ONBOARDING_DONE_MODAL}-title">
            <div class="qr-ob-done-modal-header">
                <div class="qr-ob-done-modal-title-wrap">
                    <i class="fa-solid fa-circle-check qr-ob-done-modal-icon" aria-hidden="true"></i>
                    <span id="${Constants.ID_ONBOARDING_DONE_MODAL}-title">${translate('设置已完成', 'qra_onboarding_complete_title')}</span>
                </div>
                <button type="button" class="qr-ob-done-modal-close" data-action="close" title="${translate('关闭', 'qra_title_close')}" aria-label="${translate('关闭', 'qra_title_close')}">&times;</button>
            </div>
            <div class="qr-ob-done-modal-body">
                <p>${translate('已完成UI设置，该UI设置菜单栏将不再显示。', 'qra_onboarding_done_modal_p1')}</p>
                <p>${translate('如果您想要再次修改菜单UI主题，可以点击酒馆顶部菜单栏的 <i class="fa-solid fa-cubes"></i> 扩展管理图标，找到 <strong>【QR助手】</strong>，切换到 <strong>"UI主题"</strong> 页面进行调整。', 'qra_onboarding_done_modal_p2')}</p>
                <p>${translate('最后，如果您希望该UI设置菜单栏可以始终显示在菜单面板上面方便调整，则可以开启"UI主题"中的【快速外观设置】开关！（UI设置都是实时自动保存生效的，无需点击【完成设置】按钮）。', 'qra_onboarding_done_modal_p3')}</p>
                ${Constants.ONBOARDING_DONE_MODAL_IMAGE_URL ? `
                <div class="qr-ob-done-modal-media">
                    <img class="qr-ob-done-modal-image" src="${escapeAttr(Constants.ONBOARDING_DONE_MODAL_IMAGE_URL)}" alt="" loading="eager" referrerpolicy="no-referrer">
                </div>` : ''}
            </div>
            <div class="qr-ob-done-modal-footer">
                <button type="button" class="qr-ob-done-modal-btn" data-action="close">${translate('知道了', 'qra_onboarding_got_it')}</button>
            </div>
        </div>
    `;

    document.documentElement.appendChild(overlay);
    copyThemeTokensToOverlay(overlay);
    const modalImg = overlay.querySelector('.qr-ob-done-modal-image');
    modalImg?.addEventListener('error', () => {
        modalImg.closest('.qr-ob-done-modal-media')?.remove();
    });
    void overlay.offsetWidth;
    overlay.classList.add('visible');

    let closed = false;
    const finish = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        overlay.classList.remove('visible');
        setTimeout(() => overlay.remove(), 160);
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };

    const onKey = (event) => {
        if (event.key === 'Escape' || event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            finish();
        }
    };

    overlay.querySelectorAll('[data-action="close"]').forEach((btn) => {
        btn.addEventListener('click', (event) => {
            event.stopPropagation();
            finish();
        });
    });
    overlay.addEventListener('click', (event) => {
        event.stopPropagation();
        if (event.target === overlay) finish();
    });
    overlay.addEventListener('pointerdown', (event) => event.stopPropagation());
    overlay.addEventListener('mousedown', (event) => event.stopPropagation());
    overlay.addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true });
    overlay.addEventListener('wheel', (event) => event.stopPropagation(), { passive: true });
    document.addEventListener('keydown', onKey, true);

    setTimeout(() => {
        overlay.querySelector('.qr-ob-done-modal-btn')?.focus({ preventScroll: true });
    }, 30);
}

/**
 * 显示自定义图标引导弹窗
 * @param {HTMLElement} menuContainer 菜单容器
 */
function showCustomIconGuidance(menuContainer) {
    const existingOverlay = menuContainer.querySelector('.qr-ob-guidance-overlay');
    if (existingOverlay) return;

    const overlay = document.createElement('div');
    overlay.className = 'qr-ob-guidance-overlay';
    overlay.innerHTML = `
        <div class="qr-ob-guidance-box">
            <div class="qr-ob-guidance-title">${translate('新增自定义图标', 'qra_onboarding_custom_guide_title')}</div>
            <div class="qr-ob-guidance-text">
                ${translate('请点击酒馆顶部菜单栏的 <i class="fa-solid fa-cubes"></i> 扩展管理图标，找到 <strong>【QR助手】</strong>，切换到 <strong>"按钮图标"</strong> 页面新增并启用自定义图标。', 'qra_onboarding_custom_guide_text')}
            </div>
            <button class="qr-ob-btn" id="qr-ob-guidance-close">${translate('知道了', 'qra_onboarding_got_it')}</button>
        </div>
    `;
    menuContainer.appendChild(overlay);

    document.getElementById('qr-ob-guidance-close').addEventListener('click', () => {
        overlay.style.transition = 'opacity 0.15s';
        overlay.style.opacity = '0';
        setTimeout(() => overlay.remove(), 150);
    });
}

// 关闭首次设置栏的二级子菜单（不关闭一级菜单）
function closeOnboardingSubmenu() {
    document.querySelectorAll('.qr-ob-icon-menu.qr-ob-icon-submenu.open').forEach((el) => {
        el.classList.remove('open');
    });
    document.querySelectorAll('.qr-ob-icon-option.qr-ob-has-submenu').forEach((el) => {
        el.classList.remove('submenu-open');
        delete el.dataset.submenuSide;
        el.setAttribute('aria-expanded', 'false');
    });
}

function closeAllOnboardingPopovers() {
    document.querySelectorAll('.qr-ob-icon-menu.open').forEach((el) => {
        el.classList.remove('open');
    });
    closeOnboardingSubmenu();
    [Constants.ID_ONBOARDING_ICON_SOURCE, Constants.ID_ONBOARDING_PANEL_BG_BTN].forEach((id) => {
        document.getElementById(id)?.setAttribute('aria-expanded', 'false');
    });
}

// 二级子菜单以 fixed 浮层挂载到 body，并显示在一级菜单选项的左下方
function positionOnboardingSubmenu(triggerEl, submenu) {
    if (submenu.parentElement !== document.body) {
        document.body.appendChild(submenu);
    }
    submenu.classList.add('open');

    // 先归零再测量：部分酒馆主题会给 <html> 加 transform，此时 fixed 元素的
    // 坐标原点会变成文档而不是视口，用 (0,0) 处的实际渲染位置做一次换算即可兼容。
    submenu.style.left = '0px';
    submenu.style.top = '0px';
    const originRect = submenu.getBoundingClientRect();

    const optionRect = triggerEl.getBoundingClientRect();
    // 水平位置以一级菜单外框为基准，避免父菜单 padding + border 吃掉间隙
    const parentMenu = triggerEl.closest('.qr-ob-icon-menu');
    const parentRect = parentMenu ? parentMenu.getBoundingClientRect() : optionRect;

    const vw = window.visualViewport?.width || window.innerWidth;
    const vh = window.visualViewport?.height || window.innerHeight;
    const pad = 8;
    const gap = 6;

    // 优先向左展开（“左下方”）；左侧空间不足时才翻到右侧
    let side = 'left';
    let left = parentRect.left - originRect.width - gap;
    if (left < pad) {
        const rightSide = parentRect.right + gap;
        if (rightSide + originRect.width <= vw - pad) {
            left = rightSide;
            side = 'right';
        } else {
            left = Math.max(pad, vw - originRect.width - pad);
        }
    }

    // 与触发选项顶部对齐、向下展开；下方放不下则整体上移并夹在视口内
    let top = optionRect.top;
    if (top + originRect.height > vh - pad) {
        top = Math.max(pad, vh - originRect.height - pad);
    }

    submenu.dataset.side = side;
    triggerEl.classList.add('submenu-open');
    triggerEl.dataset.submenuSide = side;
    triggerEl.setAttribute('aria-expanded', 'true');

    submenu.style.left = `${Math.round(left - originRect.left)}px`;
    submenu.style.top = `${Math.round(top - originRect.top)}px`;
}

function toggleOnboardingSubmenu(triggerEl, submenu) {
    const willOpen = !submenu.classList.contains('open');
    closeOnboardingSubmenu();
    if (!willOpen) return;
    positionOnboardingSubmenu(triggerEl, submenu);
}

// 将首次设置栏下拉菜单以 fixed 浮层方式挂载到 body，避免菜单高度较小时被 #qr-assistant 的 overflow: hidden 裁剪
function toggleOnboardingPopover(triggerBtn, menuEl) {
    const willOpen = !menuEl.classList.contains('open');
    closeAllOnboardingPopovers();
    closeAllSettingsSelects();
    if (!willOpen) return;

    if (menuEl.parentElement !== document.body) {
        document.body.appendChild(menuEl);
    }

    menuEl.classList.add('open');
    triggerBtn.setAttribute('aria-expanded', 'true');

    // 与二级子菜单保持同一套原点换算，兼容给 <html> 加 transform 的酒馆主题
    menuEl.style.left = '0px';
    menuEl.style.top = '0px';
    const originRect = menuEl.getBoundingClientRect();

    const btnRect = triggerBtn.getBoundingClientRect();
    const vw = window.visualViewport?.width || window.innerWidth;
    const vh = window.visualViewport?.height || window.innerHeight;
    const pad = 8;
    const gap = 4;

    const menuWidth = originRect.width || 136;
    const menuHeight = originRect.height || 100;

    let left = btnRect.left + (btnRect.width - menuWidth) / 2;
    left = Math.max(pad, Math.min(vw - menuWidth - pad, left));

    const spaceBelow = vh - btnRect.bottom - gap - pad;
    const spaceAbove = btnRect.top - gap - pad;
    let top;
    if (spaceBelow < menuHeight && spaceAbove > spaceBelow) {
        top = Math.max(pad, btnRect.top - gap - menuHeight);
    } else {
        top = Math.min(vh - menuHeight - pad, btnRect.bottom + gap);
        top = Math.max(pad, top);
    }

    menuEl.style.left = `${Math.round(left - originRect.left)}px`;
    menuEl.style.top = `${Math.round(top - originRect.top)}px`;
}

function escapeAttr(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * 渲染首次设置栏 (Onboarding Header)
 * @param {HTMLElement} menuContainer 菜单容器
 * @param {Object} settings 设置对象
 */
function renderOnboardingHeader(menuContainer, settings) {
    const existingHeader = document.getElementById(Constants.ID_ONBOARDING_HEADER);
    if (existingHeader) {
        syncOnboardingDesktopState(existingHeader);
        applyOnboardingCollapsedState(existingHeader, Boolean(settings.onboardingHeaderCollapsed));
        syncAppearanceControls('onboarding');
        return;
    }

    const header = document.createElement('div');
    header.id = Constants.ID_ONBOARDING_HEADER;

    const showDesktopShortcutHint = isDesktopDevice();
    const isCollapsed = Boolean(settings.onboardingHeaderCollapsed);
    header.classList.toggle('qr-ob-is-desktop', showDesktopShortcutHint);
    header.classList.toggle('is-collapsed', isCollapsed);

    const currentTheme = settings.uiTheme || Constants.UI_THEMES.LIGHT;
    const optionsHtml = buildThemeOptionsHtml(currentTheme, { useDataI18n: false });

    const isBlur = Boolean(settings.enableBackdrop);
    const isPanelGlass = Boolean(settings.panelGlassEnabled);
    const currentBgMode = settings.panelBgMode || Constants.PANEL_BG_MODES.NONE;
    const collapseLabel = isCollapsed
        ? translate('展开快速外观设置', 'qra_onboarding_expand')
        : translate('折叠快速外观设置', 'qra_onboarding_collapse');

    // 各菜单选项的图标（头像 / 内置图标）由 syncAppearanceControls 实时填充，这里只保留占位节点
    const builtinOptionsHtml = Constants.BUILTIN_ICON_OPTIONS.map((opt) => `
        <div class="qr-ob-icon-option" role="menuitemradio" aria-checked="false" data-builtin-icon="${opt.type}">
            <i class="fa-solid ${Constants.ICON_CLASS_MAP[opt.type]}"></i>
            <span>${translate(opt.label, opt.i18n)}</span>
        </div>`).join('');

    header.innerHTML = `
        <div class="qr-ob-top-bar">
            <div class="qr-ob-title-wrap">
                <span class="qr-ob-title-badge" aria-hidden="true"><i class="fa-solid fa-wand-magic-sparkles"></i></span>
                <div class="qr-ob-title-text">
                    <strong>${translate('快速外观设置', 'qra_onboarding_theme')}</strong>
                    <span class="qr-ob-subtitle">
                        <span class="qr-ob-subtitle-text">${translate('选好喜欢的外观，随时可在设置中调整', 'qra_onboarding_subtitle')}</span>
                        ${showDesktopShortcutHint ? `<span class="qr-ob-shortcut-hint">${translate('你可以双击 Ctrl 键快速打开/关闭该菜单哦！', 'qra_onboarding_desktop_ctrl_hint')}</span>` : ''}
                    </span>
                </div>
            </div>
            <div class="qr-ob-top-actions">
                <button type="button" id="${Constants.ID_ONBOARDING_BTN_DONE}" class="qr-ob-btn">
                    <i class="fa-solid fa-check"></i>
                    <span>${translate('完成设置', 'qra_onboarding_done')}</span>
                </button>
                <button type="button" id="${Constants.ID_ONBOARDING_BTN_COLLAPSE}" class="qr-ob-collapse-btn" aria-expanded="${String(!isCollapsed)}" aria-controls="${Constants.ID_ONBOARDING_TOOLBAR}" title="${escapeAttr(collapseLabel)}" aria-label="${escapeAttr(collapseLabel)}">
                    <i class="fa-solid fa-chevron-up" aria-hidden="true"></i>
                </button>
            </div>
        </div>
        <div id="${Constants.ID_ONBOARDING_TOOLBAR}" class="qr-ob-toolbar-collapse">
            <div class="qr-ob-toolbar">
                <div class="qr-ob-theme-field">
                    <i class="fa-solid fa-palette qr-ob-field-icon" aria-hidden="true"></i>
                    <select id="${Constants.ID_ONBOARDING_THEME_SELECT}" class="qr-ob-select" aria-label="${translate('UI 主题', 'qra_label_ui_theme')}">
                        ${optionsHtml}
                    </select>
                </div>
                <div class="qr-ob-actions-grid">
                    <div class="qr-ob-popover-wrap">
                        <button type="button" id="${Constants.ID_ONBOARDING_PANEL_BG_BTN}" class="qr-ob-chip-btn" aria-haspopup="menu" aria-expanded="false" data-bg-mode="${escapeAttr(currentBgMode)}" title="${translate('菜单面板背景', 'qra_card_panel_bg_title')}">
                            <span class="qr-ob-chip-visual"></span>
                            <span class="qr-ob-chip-label">${translate('面板背景', 'qra_onboarding_panel_bg')}</span>
                            <i class="fa-solid fa-chevron-down qr-ob-chip-caret" aria-hidden="true"></i>
                        </button>
                        <div id="${Constants.ID_ONBOARDING_PANEL_BG_MENU}" class="qr-ob-icon-menu" role="menu">
                            <div class="qr-ob-icon-option" data-bg-mode="${Constants.PANEL_BG_MODES.NONE}">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('不设置背景图（纯色背景）', 'qra_panel_bg_none_option')}</span>
                            </div>
                            <div class="qr-ob-icon-option" data-bg-mode="${Constants.PANEL_BG_MODES.CHARACTER}">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('当前角色卡作为背景图', 'qra_panel_bg_character_option')}</span>
                            </div>
                            <div class="qr-ob-icon-option" data-bg-mode="${Constants.PANEL_BG_MODES.USER}">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('当前User头像作为背景图', 'qra_panel_bg_user_option')}</span>
                            </div>
                            <div class="qr-ob-icon-option" data-bg-mode="${Constants.PANEL_BG_MODES.CUSTOM}">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('上传自定义图片（图床链接）', 'qra_panel_bg_custom_option')}</span>
                            </div>
                        </div>
                    </div>
                    <div class="qr-ob-popover-wrap">
                        <button type="button" id="${Constants.ID_ONBOARDING_ICON_SOURCE}" class="qr-ob-chip-btn" aria-haspopup="menu" aria-expanded="false" title="${translate('切换图标来源', 'qra_onboarding_icon_tip')}">
                            <span class="qr-ob-chip-visual"></span>
                            <span class="qr-ob-chip-label">${translate('按钮图标', 'qra_onboarding_icon')}</span>
                            <i class="fa-solid fa-chevron-down qr-ob-chip-caret" aria-hidden="true"></i>
                        </button>
                        <div id="${Constants.ID_ONBOARDING_ICON_MENU}" class="qr-ob-icon-menu" role="menu">
                            <div class="qr-ob-icon-option" role="menuitemradio" aria-checked="false" data-source="character">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('当前角色卡', 'qra_onboarding_char_card')}</span>
                            </div>
                            <div class="qr-ob-icon-option" role="menuitemradio" aria-checked="false" data-source="user">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('当前User头像', 'qra_onboarding_user_avatar')}</span>
                            </div>
                            <div class="qr-ob-icon-option qr-ob-has-submenu" role="menuitemradio" aria-haspopup="menu" aria-expanded="false" aria-checked="false" data-source="builtin">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('内置图标', 'qra_onboarding_builtin')}</span>
                                <i class="fa-solid fa-chevron-left qr-ob-icon-submenu-caret" aria-hidden="true"></i>
                            </div>
                            <div class="qr-ob-icon-option" role="menuitemradio" aria-checked="false" data-source="custom">
                                <span class="qr-ob-icon-visual"></span>
                                <span>${translate('自定义图标', 'qra_onboarding_custom')}</span>
                            </div>
                        </div>
                        <div id="${Constants.ID_ONBOARDING_ICON_BUILTIN_MENU}" class="qr-ob-icon-menu qr-ob-icon-submenu" role="menu" aria-label="${translate('内置图标', 'qra_onboarding_builtin')}">
                            ${builtinOptionsHtml}
                        </div>
                    </div>
                    <label class="qr-ob-toggle-chip${isPanelGlass ? ' is-checked' : ''}" title="${translate('菜单毛玻璃效果', 'qra_card_panel_glass_title')}">
                        <input type="checkbox" id="${Constants.ID_ONBOARDING_GLASS_CHECK}" ${isPanelGlass ? 'checked' : ''}>
                        <span class="qr-ob-toggle-indicator" aria-hidden="true"></span>
                        <span class="qr-ob-chip-label">${translate('毛玻璃', 'qra_tag_glass')}</span>
                    </label>
                    <label class="qr-ob-toggle-chip${isBlur ? ' is-checked' : ''}" title="${translate('聊天背景模糊效果', 'qra_card_backdrop_title')}">
                        <input type="checkbox" id="${Constants.ID_ONBOARDING_BLUR_CHECK}" ${isBlur ? 'checked' : ''}>
                        <span class="qr-ob-toggle-indicator" aria-hidden="true"></span>
                        <span class="qr-ob-chip-label">${translate('聊天背景模糊', 'qra_onboarding_blur')}</span>
                    </label>
                </div>
            </div>
        </div>
    `;

    // 插入到 menu 最上方
    menuContainer.insertBefore(header, menuContainer.firstChild);
    enhanceSettingsSelects(header);
    // 首次渲染后立即用当前设置同步下拉菜单的选中态与真实头像/内置图标
    syncAppearanceControls('onboarding');

    // --- 绑定交互事件 ---
    const abortCtrl = new AbortController();

    // 1. 主题实时预览（水波纹过渡）
    const themeSelect = document.getElementById(Constants.ID_ONBOARDING_THEME_SELECT);
    themeSelect.addEventListener('change', (e) => {
        applyThemeWithRipple(e.target.value, {
            afterFinish: () => syncAppearanceControls('onboarding'),
        });
    });

    // 1.2 毛玻璃样式实时预览
    const glassCheck = document.getElementById(Constants.ID_ONBOARDING_GLASS_CHECK);
    glassCheck.addEventListener('change', (e) => {
        settings.panelGlassEnabled = e.target.checked;
        glassCheck.closest('.qr-ob-toggle-chip')?.classList.toggle('is-checked', settings.panelGlassEnabled);
        applyThemeStyles();
        syncAppearanceControls('onboarding');
        saveSettings();
    });

    // 1.3 面板背景图选择（不设置 / 当前角色卡 / 自定义图片弹窗）
    const panelBgBtn = document.getElementById(Constants.ID_ONBOARDING_PANEL_BG_BTN);
    const panelBgMenu = document.getElementById(Constants.ID_ONBOARDING_PANEL_BG_MENU);

    // 1.5 按钮图标来源切换
    const iconSourceBtn = document.getElementById(Constants.ID_ONBOARDING_ICON_SOURCE);
    const iconMenu = document.getElementById(Constants.ID_ONBOARDING_ICON_MENU);
    const iconBuiltinMenu = document.getElementById(Constants.ID_ONBOARDING_ICON_BUILTIN_MENU);

    panelBgBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleOnboardingPopover(panelBgBtn, panelBgMenu);
    });

    panelBgMenu.querySelectorAll('.qr-ob-icon-option').forEach((option) => {
        option.addEventListener('click', (e) => {
            e.stopPropagation();
            const mode = option.dataset.bgMode;
            closeAllOnboardingPopovers();

            if (mode === Constants.PANEL_BG_MODES.CUSTOM) {
                openPanelBgCustomModal();
                return;
            }

            settings.panelBgMode = mode;
            panelBgMenu.querySelectorAll('.qr-ob-icon-option').forEach((o) => o.classList.remove('active'));
            option.classList.add('active');
            applyThemeStyles();
            syncAppearanceControls('onboarding');
            saveSettings();
        });
    });

    // 切换按钮图标下拉菜单显隐
    iconSourceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleOnboardingPopover(iconSourceBtn, iconMenu);
    });

    // 各图标选项点击事件
    iconMenu.querySelectorAll('.qr-ob-icon-option[data-source]').forEach(option => {
        option.addEventListener('click', (e) => {
            e.stopPropagation();
            const source = option.dataset.source;

            // 「内置图标」：一级菜单保持展开，在其左下方展开内置图标二级子菜单
            if (source === 'builtin') {
                toggleOnboardingSubmenu(option, iconBuiltinMenu);
                return;
            }

            closeOnboardingSubmenu();
            closeAllOnboardingPopovers();

            if (source === 'custom') {
                showCustomIconGuidance(menuContainer);
                return;
            }

            // 切换前保存当前内置图标快照
            if (
                settings.iconType !== Constants.ICON_TYPES.CUSTOM
                && settings.iconType !== Constants.ICON_TYPES.CHARACTER_CARD
                && settings.iconType !== Constants.ICON_TYPES.USER_AVATAR
            ) {
                settings._builtinIconType = settings.iconType;
            }

            if (source === 'character') {
                settings.iconType = Constants.ICON_TYPES.CHARACTER_CARD;
            } else if (source === 'user') {
                settings.iconType = Constants.ICON_TYPES.USER_AVATAR;
            } else {
                settings.iconType = settings._builtinIconType || Constants.ICON_TYPES.STAR;
            }

            saveSettings();
            updateIconDisplay();
            // 统一刷新选中态、按钮胶囊图标与菜单内头像
            syncAppearanceControls('onboarding');
        });
    });

    // 二级子菜单：选择具体的内置图标
    iconBuiltinMenu.querySelectorAll('[data-builtin-icon]').forEach((item) => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            const builtinType = item.dataset.builtinIcon;
            if (!builtinType) return;

            settings._builtinIconType = builtinType;
            settings.iconType = builtinType;

            saveSettings();
            updateIconDisplay();
            closeAllOnboardingPopovers();
            syncAppearanceControls('onboarding');
        });
    });

    // 点击其他区域关闭弹出下拉（捕获阶段监听 pointerdown，避免被自定义下拉框的 stopPropagation 拦住导致叠层）
    document.addEventListener('pointerdown', (e) => {
        const target = e.target;
        if (!(target instanceof Node)) return;
        if (!iconSourceBtn.contains(target) && !iconMenu.contains(target) && !iconBuiltinMenu.contains(target)) {
            if (iconMenu.classList.contains('open') || iconBuiltinMenu.classList.contains('open')) {
                iconMenu.classList.remove('open');
                iconSourceBtn.setAttribute('aria-expanded', 'false');
                closeOnboardingSubmenu();
            }
        }
        if (!panelBgBtn.contains(target) && !panelBgMenu.contains(target)) {
            if (panelBgMenu.classList.contains('open')) {
                panelBgMenu.classList.remove('open');
                panelBgBtn.setAttribute('aria-expanded', 'false');
            }
        }
    }, { capture: true, signal: abortCtrl.signal });

    // 自定义下拉框通过键盘或点击打开时，立即收起首次设置栏浮层
    document.addEventListener('qr:custom-select-open', closeAllOnboardingPopovers, { signal: abortCtrl.signal });

    // ESC 键逐级关闭：先关内置图标二级子菜单，再关一级下拉菜单
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (iconBuiltinMenu.classList.contains('open')) {
            e.preventDefault();
            e.stopPropagation();
            closeOnboardingSubmenu();
            return;
        }
        if (iconMenu.classList.contains('open') || panelBgMenu.classList.contains('open')) {
            e.preventDefault();
            e.stopPropagation();
            closeAllOnboardingPopovers();
        }
    }, { capture: true, signal: abortCtrl.signal });

    const handleViewportChange = () => {
        closeAllOnboardingPopovers();
        syncOnboardingDesktopState(header);
    };
    window.addEventListener('resize', handleViewportChange, { signal: abortCtrl.signal, passive: true });
    window.visualViewport?.addEventListener('resize', handleViewportChange, { signal: abortCtrl.signal, passive: true });
    if (typeof window.matchMedia === 'function') {
        const syncDesktopOnly = () => syncOnboardingDesktopState(header);
        window.matchMedia('(pointer: coarse)').addEventListener?.('change', syncDesktopOnly, { signal: abortCtrl.signal });
        window.matchMedia('(hover: none)').addEventListener?.('change', syncDesktopOnly, { signal: abortCtrl.signal });
    }

    // 2. 聊天背景模糊实时预览
    const blurCheck = document.getElementById(Constants.ID_ONBOARDING_BLUR_CHECK);
    blurCheck.addEventListener('change', (e) => {
        settings.enableBackdrop = e.target.checked;
        blurCheck.closest('.qr-ob-toggle-chip')?.classList.toggle('is-checked', settings.enableBackdrop);
        // 实时控制 backdrop 显隐
        const backdrop = sharedState.domElements.backdrop;
        if (backdrop) {
            if (settings.enableBackdrop) showBackdropImmediate(backdrop);
            else hideBackdropImmediate(backdrop);
        }
        syncAppearanceControls('onboarding');
        saveSettings();
    });

    // 2.5 折叠 / 展开按钮
    const btnCollapse = document.getElementById(Constants.ID_ONBOARDING_BTN_COLLAPSE);
    btnCollapse?.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextCollapsed = !header.classList.contains('is-collapsed');
        settings.onboardingHeaderCollapsed = nextCollapsed;
        if (nextCollapsed) {
            closeAllOnboardingPopovers();
            closeAllSettingsSelects();
        }
        applyOnboardingCollapsedState(header, nextCollapsed);
        saveSettings();
    });

    activeOnboardingCleanup = () => {
        abortCtrl.abort();
        closeAllOnboardingPopovers();
        closeAllSettingsSelects();
        destroySettingsSelects(header);
        iconMenu.remove();
        iconBuiltinMenu.remove();
        panelBgMenu.remove();
    };

    // 3. 完成按钮
    const btnDone = document.getElementById(Constants.ID_ONBOARDING_BTN_DONE);
    let doneClicked = false;
    btnDone.addEventListener('click', (e) => {
        e.stopPropagation();
        if (doneClicked) return;
        doneClicked = true;
        btnDone.disabled = true;

        // 标记为已完成，并同步关闭设置页中的「快速外观设置」开关
        settings.showQuickAppearanceHeader = false;
        settings.onboardingHeaderVersion = Constants.ONBOARDING_HEADER_VERSION;
        settings.firstTimeSetupPending = false;
        saveSettings(); // 保存最终结果
        syncAppearanceControls('onboarding');

        cleanupOnboardingResources();

        // 显示自定义完成设置弹窗（不再使用 toastr）
        showOnboardingCompleteModal();

        // 移除 Header 动画
        header.style.transition = 'opacity 0.2s';
        header.style.opacity = '0';
        setTimeout(() => {
            header.remove();
            // 重新计算一次布局高度位置，因为去掉了头部高度变了
            if (sharedState.menuVisible) {
                updateMenuVisibilityUI();
            }
        }, 200);
    });
}

/**
 * 执行自动分组、排序与平衡逻辑 (最终完美版)
 * 特性：
 * 1. 白名单预清洗：计算前剔除被隐藏的按钮，防止"幽灵高度"干扰。
 * 2. 智能填坑 (Best Fit)：计算高度差的一半，寻找最接近该大小的组进行搬运，精确处理 2 vs 3 的差异。
 * 3. 金字塔重排：搬运后再次全局排序，确保无论怎么移，永远保持"上小下大"。
 */
function performAutoGrouping(leftRaw, rightRaw) {
    // --- A. 准备工作：获取设置 ---
    const context = window.SillyTavern?.getContext();
    const settings = context?.extensionSettings?.["qr-assistant"] || {};
    const whitelist = Array.isArray(settings.whitelist) ? settings.whitelist : [];

    // ID 生成器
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

    const isVisible = (item) => {
        const id = generateId(item);
        if (id && whitelist.includes(id)) return false;
        return true;
    };

    // --- B. 分组 (同时执行过滤) ---
    const groupItems = (items) => {
        const map = new Map();
        if (Array.isArray(items)) {
            items.forEach(item => {
                if (!isVisible(item)) return;
                const key = item.setName || 'Unknown';
                if (!map.has(key)) {
                    map.set(key, { name: key, items: [], count: 0 });
                }
                const g = map.get(key);
                g.items.push(item);
                g.count++;
            });
        }
        return Array.from(map.values());
    };

    let leftGroups = groupItems(leftRaw);
    let rightGroups = groupItems(rightRaw);
    const flatten = (groups) => groups.flatMap(g => g.items);

    // ==========================================
    // 模式 1: 自定义排序 (双轨制 - 手动档)
    // ==========================================
    if (settings.enableCustomSort && settings.groupOrder) {
        // 1. 将当前存活组放入 Map 以便提取（用数组容留左右两栏同名分组，避免后写覆盖吞组）
        const activeGroupsMap = new Map();
        const pushActiveGroup = (group, isOriginallyLeft) => {
            if (!activeGroupsMap.has(group.name)) {
                activeGroupsMap.set(group.name, []);
            }
            activeGroupsMap.get(group.name).push({ group, isOriginallyLeft });
        };
        leftGroups.forEach(g => pushActiveGroup(g, true));
        rightGroups.forEach(g => pushActiveGroup(g, false));

        const takeActiveGroup = (name, preferLeft) => {
            const entries = activeGroupsMap.get(name);
            if (!entries || entries.length === 0) return null;
            let idx = entries.findIndex(e => e.isOriginallyLeft === preferLeft);
            if (idx === -1) idx = 0;
            const [picked] = entries.splice(idx, 1);
            if (entries.length === 0) activeGroupsMap.delete(name);
            return picked.group;
        };

        const finalLeftGroups = [];
        const finalRightGroups = [];

        // 2. 应对减少：依蓝图提取左侧（遇幽灵则跳过）
        (settings.groupOrder.left || []).forEach(name => {
            const group = takeActiveGroup(name, true);
            if (group) finalLeftGroups.push(group);
        });

        // 3. 应对减少：依蓝图提取右侧
        (settings.groupOrder.right || []).forEach(name => {
            const group = takeActiveGroup(name, false);
            if (group) finalRightGroups.push(group);
        });

        // 4. 应对增多：安置未在蓝图中的孤儿分组
        activeGroupsMap.forEach((entries) => {
            entries.forEach(({ group, isOriginallyLeft }) => {
                if (isOriginallyLeft) finalLeftGroups.push(group);
                else finalRightGroups.push(group);
            });
        });

        return {
            leftList: flatten(finalLeftGroups),
            rightList: flatten(finalRightGroups)
        };
    }

    // ==========================================
    // 模式 2: 自适应平衡与金字塔排序 (双轨制 - 自动档)
    // ==========================================
    const sorter = (a, b) => {
        if (a.count !== b.count) return a.count - b.count;
        return a.name.localeCompare(b.name, 'zh-CN');
    };

    leftGroups.sort(sorter);
    rightGroups.sort(sorter);

    const getHeight = (list) => list.reduce((sum, g) => sum + g.count, 0);
    let maxLoop = 20;

    while (maxLoop > 0) {
        maxLoop--;
        const lH = getHeight(leftGroups);
        const rH = getHeight(rightGroups);
        const diff = lH - rH;

        if (Math.abs(diff) <= 1) break;

        const targetMoveSize = Math.abs(diff) / 2;
        const sourceList = diff > 0 ? leftGroups : rightGroups;
        const targetList = diff > 0 ? rightGroups : leftGroups;

        let bestIndex = -1;
        let minDist = Infinity;

        sourceList.forEach((group, index) => {
            const dist = Math.abs(group.count - targetMoveSize);
            if (dist < minDist) {
                minDist = dist;
                bestIndex = index;
            }
        });

        if (bestIndex === -1) break;

        const candidateSize = sourceList[bestIndex].count;
        const currentImbalance = Math.abs(diff);
        const newImbalance = Math.abs((lH - (diff > 0 ? candidateSize : -candidateSize)) - (rH + (diff > 0 ? candidateSize : -candidateSize)));

        if (newImbalance >= currentImbalance) break;

        const groupToMove = sourceList.splice(bestIndex, 1)[0];
        targetList.push(groupToMove);
    }

    leftGroups.sort(sorter);
    rightGroups.sort(sorter);

    return {
        leftList: flatten(leftGroups),
        rightList: flatten(rightGroups)
    };
}
