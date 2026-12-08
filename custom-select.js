// custom-select.js - 设置面板自定义下拉框组件（保留原生 select 数据与事件逻辑）

const instances = new Map();
const enhancedRoots = new WeakSet();

let openInstance = null;
let activeDomObserver = null;
let globalListenersBound = false;
let nextId = 0;

function getOptionLabel(option) {
    return (option?.label || option?.textContent || '').replace(/\s+/g, ' ').trim();
}

function isOptionDisabled(select, option) {
    return Boolean(
        !option
        || select.disabled
        || option.disabled
        || option.parentElement?.disabled
    );
}

function isPointerOverScrollbar(menu, event) {
    if (event.target !== menu) return false;
    const rect = menu.getBoundingClientRect();
    const scrollbarWidth = menu.offsetWidth - menu.clientWidth;
    return scrollbarWidth > 0 && event.clientX >= rect.right - scrollbarWidth;
}

function isTriggerVisible(instance) {
    const { select, trigger } = instance;
    if (!select.isConnected || !trigger.isConnected) return false;
    if (trigger.closest('[hidden]')) return false;
    if (trigger.closest('.drawer-content.closedDrawer')) return false;

    const triggerStyle = window.getComputedStyle(trigger);
    if (triggerStyle.display === 'none'
        || triggerStyle.visibility === 'hidden'
        || triggerStyle.visibility === 'collapse') {
        return false;
    }

    const rect = trigger.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    if (rect.bottom <= 0 || rect.top >= viewportHeight || rect.right <= 0 || rect.left >= viewportWidth) {
        return false;
    }

    let parent = trigger.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
        const parentStyle = window.getComputedStyle(parent);
        if (parentStyle.display === 'none'
            || parentStyle.visibility === 'hidden'
            || parentStyle.visibility === 'collapse') {
            return false;
        }
        if (parentStyle.overflowY === 'hidden'
            || parentStyle.overflowY === 'clip'
            || parentStyle.overflowY === 'auto'
            || parentStyle.overflowY === 'scroll') {
            const parentRect = parent.getBoundingClientRect();
            if (parentRect.height <= 0 || rect.bottom <= parentRect.top || rect.top >= parentRect.bottom) {
                return false;
            }
        }
        parent = parent.parentElement;
    }

    return true;
}

function stopMenuDomObserver() {
    if (activeDomObserver) {
        activeDomObserver.disconnect();
        activeDomObserver = null;
    }
}

function startMenuDomObserver(instance) {
    stopMenuDomObserver();

    const observer = new MutationObserver(() => {
        if (openInstance !== instance) return;
        positionMenu(instance);
        if (openInstance === instance) {
            scheduleMenuVisibilityCheck(instance);
        }
    });

    let node = instance.wrapper;
    while (node && node !== document.body && node !== document.documentElement) {
        observer.observe(node, {
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden'],
        });
        node = node.parentElement;
    }

    activeDomObserver = observer;
}

function scheduleMenuVisibilityCheck(instance, attempts = 20) {
    clearTimeout(instance.visibilityTimer);
    const check = () => {
        if (openInstance !== instance) return;
        positionMenu(instance);
        if (openInstance === instance && attempts > 0) {
            attempts -= 1;
            instance.visibilityTimer = setTimeout(check, 100);
        }
    };
    instance.visibilityTimer = setTimeout(check, 100);
}

function findFirstEnabledIndex(instance) {
    const options = instance.select.options;
    for (let i = 0; i < options.length; i += 1) {
        if (!isOptionDisabled(instance.select, options[i])) return i;
    }
    return -1;
}

function findLastEnabledIndex(instance) {
    const options = instance.select.options;
    for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!isOptionDisabled(instance.select, options[i])) return i;
    }
    return -1;
}

function findNextEnabledIndex(instance, startIndex, step) {
    const options = instance.select.options;
    if (!options.length) return -1;

    let idx = startIndex + step;
    while (idx >= 0 && idx < options.length) {
        if (!isOptionDisabled(instance.select, options[idx])) return idx;
        idx += step;
    }
    return startIndex >= 0 && startIndex < options.length && !isOptionDisabled(instance.select, options[startIndex])
        ? startIndex
        : findFirstEnabledIndex(instance);
}

function findInitialActiveIndex(instance) {
    const selectedIndex = instance.select.selectedIndex;
    if (selectedIndex >= 0 && selectedIndex < instance.select.options.length) {
        const selectedOption = instance.select.options[selectedIndex];
        if (selectedOption && !isOptionDisabled(instance.select, selectedOption)) {
            return selectedIndex;
        }
    }
    return findFirstEnabledIndex(instance);
}

function setActiveOption(instance, index, { scroll = true } = {}) {
    const { select, trigger, optionElements } = instance;
    let targetIndex = -1;

    if (index >= 0 && index < optionElements.length) {
        const opt = select.options[index];
        if (opt && !isOptionDisabled(select, opt)) {
            targetIndex = index;
        }
    }

    instance.activeIndex = targetIndex;

    optionElements.forEach((el, i) => {
        el.classList.toggle('is-active', i === targetIndex);
    });

    if (targetIndex >= 0) {
        const activeEl = optionElements[targetIndex];
        trigger.setAttribute('aria-activedescendant', activeEl.id);
        if (scroll) {
            activeEl.scrollIntoView({ block: 'nearest' });
        }
    } else {
        trigger.removeAttribute('aria-activedescendant');
    }
}

function positionMenu(instance) {
    if (openInstance !== instance) return;

    if (!isTriggerVisible(instance) || instance.select.disabled) {
        closeInstance(instance, false);
        return;
    }

    const { trigger, menu } = instance;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const viewportPadding = 8;
    const gap = 4;
    const maxMenuHeight = 280;

    const maxWidth = Math.max(120, viewportWidth - viewportPadding * 2);
    const width = Math.min(Math.max(rect.width, 120), maxWidth);

    let left = rect.left;
    if (left + width > viewportWidth - viewportPadding) {
        left = viewportWidth - viewportPadding - width;
    }
    left = Math.max(viewportPadding, left);

    const spaceBelow = viewportHeight - rect.bottom - gap - viewportPadding;
    const spaceAbove = rect.top - gap - viewportPadding;

    menu.style.width = `${width}px`;
    menu.style.left = `${left}px`;
    menu.style.maxHeight = `${maxMenuHeight}px`;

    const naturalHeight = Math.min(menu.scrollHeight || maxMenuHeight, maxMenuHeight);
    const openUpward = spaceBelow < Math.min(naturalHeight, 160) && spaceAbove > spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const availableHeight = Math.max(80, Math.min(maxMenuHeight, availableSpace));
    menu.style.maxHeight = `${availableHeight}px`;

    const renderedHeight = Math.min(menu.scrollHeight || availableHeight, availableHeight);
    let top;
    if (openUpward) {
        top = Math.max(viewportPadding, rect.top - gap - renderedHeight);
        menu.dataset.placement = 'top';
    } else {
        top = Math.min(viewportHeight - viewportPadding - renderedHeight, rect.bottom + gap);
        top = Math.max(viewportPadding, top);
        menu.dataset.placement = 'bottom';
    }

    menu.style.top = `${top}px`;
}

function closeInstance(instance, restoreFocus = false) {
    if (!instance) return;

    clearTimeout(instance.visibilityTimer);
    instance.visibilityTimer = null;

    if (openInstance === instance) {
        openInstance = null;
        stopMenuDomObserver();
    }

    instance.menu.hidden = true;
    instance.menu.classList.remove('is-open');
    instance.wrapper.classList.remove('is-open');
    instance.trigger.setAttribute('aria-expanded', 'false');
    instance.trigger.removeAttribute('aria-activedescendant');
    instance.activeIndex = -1;
    instance.optionElements.forEach((el) => el.classList.remove('is-active'));

    if (restoreFocus && instance.trigger.isConnected && !instance.trigger.disabled && isTriggerVisible(instance)) {
        instance.trigger.focus({ preventScroll: true });
    }
}

function openMenu(instance) {
    if (!instance || instance.select.disabled || !isTriggerVisible(instance)) return;

    if (openInstance && openInstance !== instance) {
        closeInstance(openInstance, false);
    }

    syncInstance(instance, false);
    if (instance.select.disabled) return;

    openInstance = instance;
    document.dispatchEvent(new CustomEvent('qr:custom-select-open', { detail: { select: instance.select } }));
    instance.menu.hidden = false;
    instance.menu.classList.add('is-open');
    instance.wrapper.classList.add('is-open');
    instance.trigger.setAttribute('aria-expanded', 'true');

    positionMenu(instance);
    if (openInstance !== instance) return;

    const initialIndex = findInitialActiveIndex(instance);
    setActiveOption(instance, initialIndex, { scroll: true });

    startMenuDomObserver(instance);
    scheduleMenuVisibilityCheck(instance);
}

function selectOption(instance, index) {
    const option = instance.select.options[index];
    if (!option || isOptionDisabled(instance.select, option)) return;

    const wasOpen = openInstance === instance;
    const previousIndex = instance.select.selectedIndex;
    if (previousIndex !== index) {
        instance.select.selectedIndex = index;
    }

    // 先同步显示文本并关闭下拉浮层，再派发 change，
    // 避免主题切换使用 View Transitions 时将未收起的下拉框拍进旧快照形成残影。
    syncInstance(instance, false);
    if (wasOpen) {
        closeInstance(instance, true);
    }

    if (previousIndex !== index) {
        instance.select.dispatchEvent(new Event('input', { bubbles: true }));
        instance.select.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

function createOptionElement(instance, option, index) {
    const optionEl = document.createElement('div');
    optionEl.id = `${instance.listId}-option-${index}`;
    optionEl.className = 'qr-custom-select-option';
    optionEl.setAttribute('role', 'option');
    optionEl.dataset.index = String(index);

    const visualEl = document.createElement('span');
    visualEl.className = 'qr-custom-select-visual';
    visualEl.setAttribute('aria-hidden', 'true');
    visualEl.hidden = true;

    const labelEl = document.createElement('span');
    labelEl.className = 'qr-custom-select-option-label';
    labelEl.textContent = getOptionLabel(option);

    optionEl.append(visualEl, labelEl);
    optionEl._visualEl = visualEl;
    optionEl._labelEl = labelEl;
    optionEl._nativeOption = option;

    const isDisabled = () => isOptionDisabled(instance.select, option);

    optionEl.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse') {
            event.preventDefault();
        }
    });

    optionEl.addEventListener('mousedown', (event) => {
        event.preventDefault();
    });

    optionEl.addEventListener('mousemove', () => {
        if (openInstance !== instance || isDisabled()) return;
        if (instance.activeIndex !== index) {
            setActiveOption(instance, index, { scroll: false });
        }
    });

    optionEl.addEventListener('click', (event) => {
        event.stopPropagation();
        if (isDisabled()) return;
        selectOption(instance, index);
    });

    return optionEl;
}

function buildOptions(instance) {
    const { select, menu } = instance;
    menu.textContent = '';
    const optionElements = [];
    let flatIndex = 0;

    const appendOption = (option) => {
        const idx = flatIndex;
        flatIndex += 1;
        const optionEl = createOptionElement(instance, option, idx);
        optionElements.push(optionEl);
        menu.appendChild(optionEl);
    };

    Array.from(select.children).forEach((child) => {
        if (child.tagName === 'OPTGROUP') {
            const groupLabel = child.getAttribute('label');
            if (groupLabel) {
                const labelEl = document.createElement('div');
                labelEl.className = 'qr-custom-select-group-label';
                labelEl.setAttribute('role', 'presentation');
                labelEl.textContent = groupLabel;
                menu.appendChild(labelEl);
            }
            Array.from(child.children).forEach((opt) => {
                if (opt.tagName === 'OPTION') appendOption(opt);
            });
        } else if (child.tagName === 'OPTION') {
            appendOption(child);
        }
    });

    instance.optionElements = optionElements;
}

function destroyInstance(instance) {
    if (!instance) return;
    if (openInstance === instance) {
        closeInstance(instance, false);
    }
    clearTimeout(instance.visibilityTimer);
    clearTimeout(instance.typeaheadTimer);
    instance.observer?.disconnect();
    instance.menu?.remove();
    instances.delete(instance.select);
}

function applyOptionVisual(renderer, visualEl, option, isTrigger) {
    if (!visualEl) return;
    if (typeof renderer !== 'function' || !option) {
        visualEl.hidden = true;
        if (visualEl.childNodes.length) visualEl.textContent = '';
        return;
    }
    const rendered = renderer(visualEl, option, { isTrigger });
    visualEl.hidden = !rendered;
    if (!rendered && visualEl.childNodes.length) {
        visualEl.textContent = '';
    }
}

function syncInstance(instance, rebuild = false) {
    if (!instance) return;
    const { select, wrapper, trigger, triggerVisualEl, valueEl } = instance;
    if (!select.isConnected) {
        destroyInstance(instance);
        return;
    }

    const options = Array.from(select.options);
    const optionsChanged = instance.optionElements.length !== options.length
        || options.some((opt, index) => instance.optionElements[index]?._nativeOption !== opt);
    if (rebuild || optionsChanged) {
        buildOptions(instance);
    }

    const selectedIndex = select.selectedIndex;
    const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;
    const labelText = selectedOption ? getOptionLabel(selectedOption) : '';
    const visualRenderer = typeof select._qrVisualRenderer === 'function' ? select._qrVisualRenderer : null;

    applyOptionVisual(visualRenderer, triggerVisualEl, selectedOption, true);
    valueEl.textContent = labelText;
    trigger.title = labelText;

    const isSelectDisabled = Boolean(select.disabled);
    trigger.disabled = isSelectDisabled;
    trigger.setAttribute('aria-disabled', String(isSelectDisabled));
    wrapper.classList.toggle('is-disabled', isSelectDisabled);

    if (instance.usesOptionNamesFallback) {
        const optionNames = options
            .map(getOptionLabel)
            .filter(Boolean)
            .join(' / ');
        if (optionNames) {
            trigger.setAttribute('aria-label', optionNames);
        }
    }

    instance.optionElements.forEach((optionEl, index) => {
        const opt = options[index];
        if (!opt) return;

        const optLabel = getOptionLabel(opt);
        if (optionEl._labelEl) {
            if (optionEl._labelEl.textContent !== optLabel) {
                optionEl._labelEl.textContent = optLabel;
            }
        } else if (optionEl.textContent !== optLabel) {
            optionEl.textContent = optLabel;
        }
        applyOptionVisual(visualRenderer, optionEl._visualEl, opt, false);

        const disabled = isOptionDisabled(select, opt);
        const selected = index === selectedIndex;
        optionEl.classList.toggle('is-selected', selected);
        optionEl.classList.toggle('is-disabled', disabled);
        optionEl.setAttribute('aria-selected', String(selected));
        optionEl.setAttribute('aria-disabled', String(disabled));
    });

    if (openInstance === instance) {
        if (isSelectDisabled) {
            closeInstance(instance, false);
            return;
        }
        if (instance.activeIndex >= 0) {
            const activeOpt = options[instance.activeIndex];
            if (!activeOpt || isOptionDisabled(select, activeOpt)) {
                setActiveOption(instance, findInitialActiveIndex(instance), { scroll: false });
            }
        }
    }
}

function handleTypeahead(instance, key) {
    const options = Array.from(instance.select.options);
    if (!options.length) return false;

    const lowerKey = key.toLowerCase();
    clearTimeout(instance.typeaheadTimer);

    const repeatedSingleChar = instance.typeaheadBuffer.length === 1 && instance.typeaheadBuffer === lowerKey;
    const query = repeatedSingleChar ? lowerKey : `${instance.typeaheadBuffer}${lowerKey}`;
    instance.typeaheadBuffer = repeatedSingleChar ? lowerKey : query;
    instance.typeaheadTimer = setTimeout(() => {
        instance.typeaheadBuffer = '';
    }, 600);

    const currentIdx = openInstance === instance
        ? instance.activeIndex
        : instance.select.selectedIndex;
    const startOffset = repeatedSingleChar || query.length === 1 ? currentIdx + 1 : Math.max(0, currentIdx);

    const findMatch = (searchText, offset) => {
        for (let i = 0; i < options.length; i += 1) {
            const idx = (offset + i + options.length) % options.length;
            const opt = options[idx];
            if (isOptionDisabled(instance.select, opt)) continue;
            if (getOptionLabel(opt).toLowerCase().startsWith(searchText)) {
                return idx;
            }
        }
        return -1;
    };

    let matchIndex = findMatch(query, startOffset);
    if (matchIndex === -1 && query.length > 1) {
        instance.typeaheadBuffer = lowerKey;
        matchIndex = findMatch(lowerKey, currentIdx + 1);
    }

    if (matchIndex === -1) return false;

    if (openInstance === instance) {
        setActiveOption(instance, matchIndex, { scroll: true });
    } else {
        selectOption(instance, matchIndex);
    }
    return true;
}

function bindTriggerKeyboard(instance) {
    instance.trigger.addEventListener('keydown', (event) => {
        if (instance.select.disabled) return;

        const isOpen = openInstance === instance;

        switch (event.key) {
            case 'ArrowDown': {
                event.preventDefault();
                if (!isOpen) {
                    openMenu(instance);
                } else {
                    const start = instance.activeIndex >= 0 ? instance.activeIndex : -1;
                    setActiveOption(instance, findNextEnabledIndex(instance, start, 1), { scroll: true });
                }
                return;
            }
            case 'ArrowUp': {
                event.preventDefault();
                if (!isOpen) {
                    openMenu(instance);
                } else {
                    const start = instance.activeIndex >= 0 ? instance.activeIndex : instance.select.options.length;
                    setActiveOption(instance, findNextEnabledIndex(instance, start, -1), { scroll: true });
                }
                return;
            }
            case 'Home': {
                if (!isOpen) return;
                event.preventDefault();
                setActiveOption(instance, findFirstEnabledIndex(instance), { scroll: true });
                return;
            }
            case 'End': {
                if (!isOpen) return;
                event.preventDefault();
                setActiveOption(instance, findLastEnabledIndex(instance), { scroll: true });
                return;
            }
            case 'Enter':
            case ' ': {
                event.preventDefault();
                if (!isOpen) {
                    openMenu(instance);
                } else if (instance.activeIndex >= 0) {
                    selectOption(instance, instance.activeIndex);
                } else {
                    closeInstance(instance, true);
                }
                return;
            }
            case 'Escape': {
                if (!isOpen) return;
                event.preventDefault();
                event.stopPropagation();
                closeInstance(instance, true);
                return;
            }
            case 'Tab': {
                if (isOpen) {
                    closeInstance(instance, false);
                }
                return;
            }
            default: {
                if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
                    if (handleTypeahead(instance, event.key)) {
                        event.preventDefault();
                    }
                }
            }
        }
    });
}

function bindMenuIsolation(instance) {
    const { menu } = instance;

    menu.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        if (event.pointerType !== 'mouse' || event.target !== menu) return;

        if (isPointerOverScrollbar(menu, event)) {
            setTimeout(() => {
                if (openInstance === instance) {
                    instance.trigger.focus({ preventScroll: true });
                }
            }, 0);
        } else {
            event.preventDefault();
        }
    });

    menu.addEventListener('mousedown', (event) => {
        event.stopPropagation();
        if (event.target === menu && !isPointerOverScrollbar(menu, event)) {
            event.preventDefault();
        }
    });

    menu.addEventListener('touchstart', (event) => {
        event.stopPropagation();
    }, { passive: true });

    menu.addEventListener('click', (event) => {
        event.stopPropagation();
    });
}

function applyAccessibleName(select, trigger, instance) {
    const explicitLabel = select.getAttribute('aria-label');
    const labelledBy = select.getAttribute('aria-labelledby');
    let labelElement = select.labels?.[0] || null;

    if (!labelElement && select.previousElementSibling?.tagName === 'LABEL') {
        labelElement = select.previousElementSibling;
    }
    if (!labelElement) {
        const candidateLabel = select.parentElement?.querySelector('label:not(.qr-toggle)') || null;
        if (candidateLabel && !candidateLabel.querySelector('input')) {
            labelElement = candidateLabel;
        }
    }
    if (!labelElement) {
        labelElement = select.closest('.qr-setting-card')?.querySelector('h3') || null;
    }

    if (explicitLabel) {
        trigger.setAttribute('aria-label', explicitLabel);
    } else if (labelledBy) {
        trigger.setAttribute('aria-labelledby', labelledBy);
    } else if (labelElement) {
        if (!labelElement.id) {
            labelElement.id = `qr-custom-select-label-${++nextId}`;
        }
        trigger.setAttribute('aria-labelledby', labelElement.id);
    } else {
        instance.usesOptionNamesFallback = true;
        const optionNames = Array.from(select.options)
            .map(getOptionLabel)
            .filter(Boolean)
            .join(' / ');
        if (optionNames) {
            trigger.setAttribute('aria-label', optionNames);
        }
    }

    const clickableLabels = new Set();
    if (select.labels?.length) {
        Array.from(select.labels).forEach((lbl) => clickableLabels.add(lbl));
    }
    if (labelElement?.tagName === 'LABEL') {
        clickableLabels.add(labelElement);
    }

    clickableLabels.forEach((lbl) => {
        lbl.addEventListener('click', (event) => {
            if (instance.select.disabled) return;
            event.preventDefault();
            instance.trigger.focus({ preventScroll: true });
        });
    });
}

function ensureGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;

    document.addEventListener('pointerdown', (event) => {
        if (!openInstance) return;
        const target = event.target;
        if (target instanceof Node
            && (openInstance.wrapper.contains(target) || openInstance.menu.contains(target))) {
            return;
        }
        closeInstance(openInstance, false);
    }, true);

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !openInstance) return;
        event.preventDefault();
        event.stopPropagation();
        closeInstance(openInstance, true);
    }, true);

    document.addEventListener('focusin', (event) => {
        if (!openInstance) return;
        const target = event.target;
        if (target instanceof Node
            && (openInstance.wrapper.contains(target) || openInstance.menu.contains(target))) {
            return;
        }
        closeInstance(openInstance, false);
    }, true);

    document.addEventListener('scroll', (event) => {
        if (!openInstance) return;
        if (event.target instanceof Node && openInstance.menu.contains(event.target)) return;
        positionMenu(openInstance);
    }, true);

    document.addEventListener('transitionend', (event) => {
        if (!openInstance) return;
        if (event.target instanceof Node && openInstance.menu.contains(event.target)) return;
        positionMenu(openInstance);
    }, true);

    document.addEventListener('animationend', (event) => {
        if (!openInstance) return;
        if (event.target instanceof Node && openInstance.menu.contains(event.target)) return;
        positionMenu(openInstance);
    }, true);

    document.addEventListener('visibilitychange', () => {
        if (document.hidden && openInstance) {
            closeInstance(openInstance, false);
        }
    });

    window.addEventListener('resize', () => {
        if (openInstance) positionMenu(openInstance);
    }, { passive: true });

    window.visualViewport?.addEventListener('resize', () => {
        if (openInstance) positionMenu(openInstance);
    }, { passive: true });
}

function createInstance(select) {
    if (!select || !select.parentNode) return null;
    if (instances.has(select)) return instances.get(select);
    if (select.dataset.qrCustomSelectReady === 'true') return null;

    const listId = `qr-custom-select-list-${++nextId}`;

    const wrapper = document.createElement('div');
    wrapper.className = 'qr-custom-select';

    // 原来的 flex/width 行内样式转移到包裹器，保持设置面板布局不变。
    const inlineStyle = select.getAttribute('style');
    if (inlineStyle) wrapper.setAttribute('style', inlineStyle);
    select.removeAttribute('style');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'qr-custom-select-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', listId);
    trigger.setAttribute('aria-autocomplete', 'none');

    const triggerVisualEl = document.createElement('span');
    triggerVisualEl.className = 'qr-custom-select-visual';
    triggerVisualEl.setAttribute('aria-hidden', 'true');
    triggerVisualEl.hidden = true;

    const valueEl = document.createElement('span');
    valueEl.className = 'qr-custom-select-value';
    trigger.append(triggerVisualEl, valueEl);

    const menu = document.createElement('div');
    menu.id = listId;
    menu.className = 'qr-custom-select-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;

    const instance = {
        listId,
        select,
        wrapper,
        trigger,
        triggerVisualEl,
        valueEl,
        menu,
        optionElements: [],
        activeIndex: -1,
        visibilityTimer: null,
        typeaheadBuffer: '',
        typeaheadTimer: null,
        usesOptionNamesFallback: false,
        observer: null,
    };

    // 在移动 select 进入 wrapper 前解析相邻 label，确保找到原始字段标签。
    applyAccessibleName(select, trigger, instance);

    select.classList.add('qr-custom-select-native');
    select.setAttribute('aria-hidden', 'true');
    select.tabIndex = -1;
    select.dataset.qrCustomSelectReady = 'true';

    select.parentNode.insertBefore(wrapper, select);
    wrapper.append(select, trigger);
    document.body.appendChild(menu);

    trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        if (instance.select.disabled) return;
        trigger.focus({ preventScroll: true });
        if (openInstance === instance) {
            closeInstance(instance, true);
        } else {
            openMenu(instance);
        }
    });

    bindTriggerKeyboard(instance);
    bindMenuIsolation(instance);

    select.addEventListener('input', () => syncInstance(instance));
    select.addEventListener('change', () => {
        syncInstance(instance);
        queueMicrotask(syncSettingsSelects);
    });
    select.addEventListener('qr:sync', () => syncInstance(instance));

    const observer = new MutationObserver((records) => {
        const rebuild = records.some((record) =>
            record.type === 'childList'
            || record.type === 'characterData'
            || (record.type === 'attributes' && record.attributeName === 'label'));
        syncInstance(instance, rebuild);
        if (openInstance === instance) positionMenu(instance);
    });

    observer.observe(select, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['disabled', 'selected', 'label'],
    });
    instance.observer = observer;

    instances.set(select, instance);
    syncInstance(instance, true);

    return instance;
}

export function enhanceSettingsSelects(root) {
    const container = root || document.getElementById('qr-assistant-settings');
    if (!container) return;

    ensureGlobalListeners();

    if (!enhancedRoots.has(container)) {
        enhancedRoots.add(container);
        container.addEventListener('change', () => {
            queueMicrotask(syncSettingsSelects);
        });
    }

    const selects = container.querySelectorAll('select');
    selects.forEach((select) => {
        if (!instances.has(select) && select.dataset.qrCustomSelectReady !== 'true') {
            createInstance(select);
        } else if (instances.has(select)) {
            syncInstance(instances.get(select), false);
        }
    });
}

export function syncSettingsSelects() {
    Array.from(instances.values()).forEach((instance) => {
        syncInstance(instance, false);
    });
}

export function closeAllSettingsSelects() {
    if (openInstance) {
        closeInstance(openInstance, false);
    }
}

export function destroySettingsSelects(root) {
    if (!root) return;
    const selects = root.querySelectorAll?.('select') || [];
    selects.forEach((select) => {
        const instance = instances.get(select);
        if (instance) destroyInstance(instance);
    });
}

export function setSelectVisualRenderer(select, renderer) {
    if (!select) return;
    if (typeof renderer === 'function') {
        select._qrVisualRenderer = renderer;
    } else {
        delete select._qrVisualRenderer;
    }
    const instance = instances.get(select);
    if (instance) {
        syncInstance(instance, false);
    }
}
