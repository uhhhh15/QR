import { sharedState, setMenuVisible } from './state.js';
import { updateMenuVisibilityUI } from './ui.js';
import { triggerQuickReply, triggerJsRunnerScript, triggerLwbTask, triggerRawDom } from './api.js';
import * as Constants from './constants.js';
import { Logger, LogCategory } from './logger.js';

export function handleRocketButtonClick() {
    if (Logger.isDebugEnabled()) {
        Logger.debug(LogCategory.CORE, '用户点击菜单按钮 - DOM 快照:', {
            domStructure: Logger.getDomStructure('send_form')
        });
    }

    setMenuVisible(!sharedState.menuVisible);
    updateMenuVisibilityUI();
}

export function handleOutsideClick(event) {
    const { menu, rocketButton } = sharedState.domElements;
    // 点击挂载到 body/html 的下拉菜单或模态弹窗时不关闭主菜单
    if (event.target?.closest?.('.qr-ob-icon-menu, .qr-custom-select-menu, .qr-panel-bg-menu, .qr-panel-bg-modal-overlay, .qr-ob-done-modal-overlay, #qr-assistant-modal-overlay')) {
        return;
    }
    // 点击菜单外部关闭
    if (sharedState.menuVisible && menu && !menu.contains(event.target) && !rocketButton.contains(event.target)) {
        setMenuVisible(false);
        updateMenuVisibilityUI();
    }
}

export function handleQuickReplyClick(event) {
    const button = event.currentTarget;
    // 增加 domId 到解构列表
    const { label, isStandard, setName, source, isApiBased, buttonId, scriptId, taskId, domId } = button.dataset;

    // 关闭菜单
    setMenuVisible(false);
    updateMenuVisibilityUI();

    if (source === 'JSSlashRunner') {
        triggerJsRunnerScript({ isApiBased: isApiBased === 'true', buttonId, scriptId });
    } else if (source === 'LittleWhiteBox') {
        triggerLwbTask(taskId);
    } else if (source === 'RawDomElement') {
        // 触发原生 DOM 点击
        triggerRawDom(domId);
    } else {
        triggerQuickReply(setName, label);
    }
}

const DOUBLE_CTRL_WINDOW_MS = 380;
const MAX_SINGLE_CTRL_HOLD_MS = 300;
const NON_TEXT_INPUT_TYPES = new Set([
    'button',
    'submit',
    'reset',
    'checkbox',
    'radio',
    'file',
    'image',
    'color',
    'range',
]);

function getDeepActiveElement() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
        active = active.shadowRoot.activeElement;
    }
    return active;
}

function isVisibleElement(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}

function hasEditableInputFocus() {
    const active = getDeepActiveElement();
    if (!active || active === document.body || active === document.documentElement) {
        return false;
    }

    const tagName = active.tagName;
    if (tagName === 'TEXTAREA') return true;
    if (tagName === 'INPUT') {
        const type = (active.getAttribute('type') || 'text').toLowerCase();
        return !NON_TEXT_INPUT_TYPES.has(type);
    }
    if (active.isContentEditable) return true;
    if (active.closest?.('[contenteditable="true"], [contenteditable=""]')) return true;
    if (active.getAttribute?.('role') === 'textbox') return true;

    return false;
}

function isInChatPage() {
    const context = window.SillyTavern?.getContext?.();
    const settings = context?.extensionSettings?.[Constants.EXTENSION_NAME];
    if (settings?.enabled === false) return false;

    const rocketButton = sharedState.domElements.rocketButton || document.getElementById(Constants.ID_ROCKET_BUTTON);
    if (!isVisibleElement(rocketButton)) return false;

    const hasActiveChat = (context?.characterId !== undefined && context?.characterId !== null)
        || Boolean(context?.groupId)
        || Boolean(context?.getCurrentChatId?.());
    if (!hasActiveChat) return false;

    const chatEl = document.getElementById('chat');
    const sendFormEl = document.getElementById('send_form');
    if (!isVisibleElement(chatEl) || !isVisibleElement(sendFormEl)) return false;

    // 抽屉、系统弹窗或 QR助手自身弹窗处于遮挡打开状态时，不视为纯聊天页
    if (document.querySelector('.drawer-content.openDrawer:not(.pinnedOpen)')) return false;
    if (document.querySelector('dialog[open]')) return false;

    const shadowPopup = document.getElementById('shadow_popup');
    if (isVisibleElement(shadowPopup)) return false;

    const dialoguePopup = document.getElementById('dialogue_popup');
    if (isVisibleElement(dialoguePopup)) return false;

    const qrModalOverlay = document.getElementById(Constants.ID_MODAL_OVERLAY);
    if (qrModalOverlay?.classList.contains('visible')) return false;
    if (document.querySelector('.qr-panel-bg-modal-overlay.visible, .qr-ob-done-modal-overlay.visible')) return false;

    return true;
}

function setupDoubleCtrlShortcut() {
    let ctrlPressed = false;
    let ctrlDownTime = 0;
    let ctrlComboDirty = false;
    let lastPureCtrlTapTime = 0;

    const resetState = () => {
        if (ctrlPressed) ctrlComboDirty = true;
        lastPureCtrlTapTime = 0;
    };

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Control') {
            if (e.repeat) {
                ctrlComboDirty = true;
                return;
            }
            if (e.altKey || e.shiftKey || e.metaKey || e.isComposing) {
                ctrlComboDirty = true;
                lastPureCtrlTapTime = 0;
                return;
            }
            if (ctrlPressed) {
                // 左右 Ctrl 同时按下视为组合操作，不触发单击计数
                ctrlComboDirty = true;
                return;
            }
            ctrlPressed = true;
            ctrlDownTime = performance.now();
            ctrlComboDirty = false;
            return;
        }

        // 按下任何非 Ctrl 键（如 Ctrl+C / Ctrl+V / 普通打字）均立即取消本次双击窗口
        ctrlComboDirty = true;
        lastPureCtrlTapTime = 0;
    }, true);

    document.addEventListener('keyup', (e) => {
        if (e.key !== 'Control') return;

        const now = performance.now();
        const wasPureTap = ctrlPressed
            && !ctrlComboDirty
            && (now - ctrlDownTime <= MAX_SINGLE_CTRL_HOLD_MS)
            && !e.altKey
            && !e.shiftKey
            && !e.metaKey
            && !e.isComposing;

        ctrlPressed = false;
        ctrlComboDirty = false;

        if (!wasPureTap) {
            lastPureCtrlTapTime = 0;
            return;
        }

        if (hasEditableInputFocus() || !isInChatPage()) {
            lastPureCtrlTapTime = 0;
            return;
        }

        if (lastPureCtrlTapTime > 0 && (now - lastPureCtrlTapTime) <= DOUBLE_CTRL_WINDOW_MS) {
            lastPureCtrlTapTime = 0;
            setMenuVisible(!sharedState.menuVisible);
            updateMenuVisibilityUI();
        } else {
            lastPureCtrlTapTime = now;
        }
    }, true);

    document.addEventListener('pointerdown', resetState, true);
    document.addEventListener('wheel', resetState, { capture: true, passive: true });
    window.addEventListener('blur', () => {
        ctrlPressed = false;
        ctrlComboDirty = false;
        lastPureCtrlTapTime = 0;
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            ctrlPressed = false;
            ctrlComboDirty = false;
            lastPureCtrlTapTime = 0;
        }
    });
}

export function setupEventListeners() {
    const btn = sharedState.domElements.rocketButton;
    if (btn) btn.addEventListener('click', handleRocketButtonClick);
    document.addEventListener('click', handleOutsideClick, true);
    // ESC 键关闭菜单（若自定义图片弹窗、完成设置弹窗或下拉框处于打开态，优先交由其自身处理）
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !sharedState.menuVisible) return;
        if (document.querySelector('.qr-panel-bg-modal-overlay.visible, .qr-ob-done-modal-overlay.visible, .qr-custom-select-menu.is-open, .qr-panel-bg-menu.open, .qr-ob-icon-menu.open')) {
            return;
        }
        setMenuVisible(false);
        updateMenuVisibilityUI();
    });
    setupDoubleCtrlShortcut();
    // 设置面板监听在 settings.js 中处理
}
