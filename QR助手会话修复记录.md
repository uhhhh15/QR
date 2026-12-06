# QR助手会话修复记录

- 日期：2026-12-06
- 项目：SillyTavern `third-party/QR` 扩展（QR助手 v6.1.3）
- 范围：设置面板闪烁、双马尾插件 v5.3.0 的收纳与菜单显示问题、设置面板自定义下拉框与代码审查修复
- 原则：最小改动、特例兼容、可恢复；不修改第三方脚本

---

## 一、设置面板持续闪烁

### 1. 问题现象

打开酒馆的扩展设置后，QR助手设置面板会不停闪烁。

### 2. 排查过程

实际页面中观察到：

- `#qr_container` 被菜单精简器反复移除并重新插入。
- 快速回复设置项 `#qr--settings` 与 QR助手设置项 `#qr-assistant-settings` 共用同一个宿主 `#qr_container`。
- 菜单精简器把二者当成两条独立设置项，但栏位配置不同：
  - `#qr--settings`：左栏
  - `#qr-assistant-settings`：右栏
- 每次 `applyAll()` 都会先把整个 `#qr_container` 搬到左栏，再搬到右栏，形成循环闪烁。

### 3. 最终方案

1. 为 QR助手创建独立宿主容器 `#qr-assistant-container`，不再把设置面板放进 `#qr_container`。
2. 注入时优先放在快速回复容器附近；若旧版面板已存在，则自动迁移到新宿主，避免重复注入。
3. 同步菜单精简器的扩展设置排序：
   - QR助手与快速回复使用同一栏位；
   - QR助手顺序紧跟在快速回复之后；
   - 使用版本化字段 `settingsPanelPlacementVersion` 做一次性迁移，之后尊重用户手动拖动。

### 4. 涉及文件

- `index.js`
  - 独立设置宿主注入与旧面板迁移。
  - `ensureSettingsPanelOrderInMenuCleaner()` 相邻排序迁移。
- `constants.js`
  - 新增 `ID_SETTINGS_HOST`。

### 5. 验证结果

- 连续观察 5 秒：容器移动 0 次，快速回复保存 0 次。
- 手动执行菜单精简器 `applyAll()` 3 次：QR助手宿主移动 0 次。
- 快速回复面板底边与 QR助手面板顶边完全重合，保持相邻。
- 白名单、按钮图标等页签正常。

---

## 二、双马尾插件 v5.3.0 的兼容问题

### 1. 问题现象

双马尾脚本启用后：

1. 在 QR助手收纳列表中的“双马尾插件 v5.3.0”没有隐藏实际输入栏按钮。
2. QR助手菜单显示的是 `⚙ 双马尾插件`，不是输入栏实际按钮 `🛡 双马尾 5.3.0`。

### 2. 关键发现

双马尾实际存在两套入口：

| 名称 | 来源 | 用途 |
|---|---|---|
| `双马尾插件 v5.3.0` | JSR 脚本名称 | QR助手收纳列表显示 |
| `⚙ 双马尾插件` | JSR 注册按钮 | 位于 `script_container_<scriptId>` 内 |
| `🛡 双马尾 5.3.0` | 脚本额外注入的 DOM 按钮 | 实际显示在 `#qr--bar`，ID 为 `tt-qr-bar-btn` |

QR助手原来的 JSR 逻辑只认识第一套 JSR 容器按钮：

- 收纳列表按 `JSR::<scriptId>` 管理。
- 隐藏逻辑只匹配 `script_container_*` 容器。
- 菜单名称取自 JSR API 的 `button_name`。
- 菜单点击触发 JSR 的 `buttonId` 事件。

而 `tt-qr-bar-btn` 是双马尾直接注入到 `.qr--buttons` 中的独立 DOM 按钮：

- 它不在 `script_container_*` 内，因此不会被脚本级隐藏逻辑覆盖。
- 它不在 JSR `getAllEnabledScriptButtons()` 的返回结果中，因此 QR助手无法通过 JSR API 获取其名称。
- 它带有内联 `display: inline-flex !important`，会压过 QR助手普通的 `display: none !important` 样式规则。

### 4. 最终方案

只识别双马尾的已知 DOM 按钮 `tt-qr-bar-btn`，并将其绑定到名称以“双马尾插件”开头的 JSR 脚本项。

#### 菜单名称与点击

- 菜单标签优先使用 `tt-qr-bar-btn.textContent`，即 `🛡 双马尾 5.3.0`。
- 使用内部 `dom:` 令牌作为 `buttonId`，例如：
  - `dom:tt-qr-bar-btn`
- `triggerJsRunnerScript()` 识别 `dom:` 令牌后直接点击对应 DOM 元素。
- 普通 JSR 按钮仍走原来的事件触发逻辑，UI 与事件层不需要知道双马尾特例。

#### 收纳隐藏与恢复

- 根据双马尾 JSR 容器对应的 `JSR::<scriptId>` 白名单状态，同步控制 `tt-qr-bar-btn`。
- 隐藏前用 `WeakMap` 保存按钮原始 `display` 值及优先级。
- 隐藏时设置内联 `display: none !important`，覆盖双马尾自己的内联样式。
- 移回白名单或禁用 QR助手时恢复原始样式。

### 5. 涉及文件

双马尾兼容最终只保留 2 个文件：

- `api.js`
  - 双马尾兼容常量。
  - 绑定 `tt-qr-bar-btn` 到 JSR 菜单项。
  - 修正菜单名称。
  - `dom:` 点击令牌解析。
- `whitelist.js`
  - 双马尾按钮的定向隐藏与恢复。
  - 按所属 JSR 脚本的白名单状态应用显隐。

### 6. 验证结果

- 收纳状态下：
  - `script_container_<scriptId>` 隐藏；
  - `tt-qr-bar-btn` 计算样式为 `display: none`。
- 移入白名单：
  - `tt-qr-bar-btn` 恢复为 `inline-flex !important`；
  - 菜单中不再显示该脚本项。
- 点击 QR助手菜单项：
  - 成功触发 `tt-qr-bar-btn`；
  - 双马尾控制台正常打开。
- 禁用 QR助手：
  - 双马尾按钮恢复原始 `inline-flex !important`，不会被继续隐藏。
- 测试后已恢复原设置：双马尾仍在收纳列表中。

---

## 三、设置面板自定义下拉框与代码审查修复（任务三）

### 1. 问题现象

QR助手设置面板中的下拉框原本直接使用酒馆原生 `<select>`：

- 关闭状态下能看到浏览器默认的 🔻 箭头。
- 展开后的选项列表由浏览器/操作系统绘制，无法可靠地跟随 SillyTavern 主题。
- 不同浏览器对 `option`、滚动条和下拉面板的样式支持不一致，无法只靠 CSS 完全定制。
- 直接替换原生控件容易破坏插件现有的 `value` 读取、`change` 事件和动态图标选项逻辑。

### 2. 任务目标

1. 设置面板内所有下拉框改为自定义列表，不使用浏览器默认外观。
2. 背景、文字、边框、悬停、选中和滚动条样式跟随 SillyTavern 主题变量。
3. 隐藏原生下拉箭头。
4. 保留原生 `<select>` 的数据与事件逻辑，避免影响已有设置保存。
5. 兼容鼠标、触摸、键盘、动态选项和无障碍访问。
6. 对修改进行代码审查，修复审查中发现的边界问题。

### 3. 最终方案

采用“原生控件保留 + 自定义可见层”的方案：

- 原生 `<select>` 继续保留在 DOM 中，只设为不可见、不可点击、不进入 Tab 顺序。
- 在原生控件外增加 `.qr-custom-select` 包裹器。
- 使用按钮作为可见触发器，ARIA 角色为 `combobox`。
- 使用自定义 `listbox` 显示选项，并挂载到 `document.body`，避免被设置面板滚动容器裁切。
- 自定义列表通过 `selectedIndex` 回写原生控件，仅在真正变化时派发 `input/change`。
- 使用 `MutationObserver` 监听原生选项、文本和禁用状态变化，自动同步自定义列表。
- 使用酒馆主题变量绘制触发器和列表，不绘制任何箭头图标。
- 增加键盘、焦点、事件隔离、可见性和抽屉动画结束后的防御逻辑。

### 4. 详细改动与关键代码

#### 4.1 新增 `custom-select.js`

新增完整的自定义下拉组件，主要函数包括：

| 函数 | 作用 |
|---|---|
| `createInstance()` | 为单个原生 `select` 创建包裹器、触发器、列表和事件绑定 |
| `syncInstance()` | 同步选中值、禁用状态、选项文本和 ARIA 状态 |
| `openMenu()` / `closeInstance()` | 管理下拉列表展开、关闭和焦点恢复 |
| `positionMenu()` | 计算固定定位、宽度、最大高度和上下翻转 |
| `setActiveOption()` | 管理键盘/鼠标激活项和 `aria-activedescendant` |
| `startMenuDomObserver()` | 监听抽屉等容器 class/style/hidden 变化 |
| `scheduleMenuVisibilityCheck()` | 在抽屉关闭动画期间持续复查触发器可见性 |
| `enhanceSettingsSelects()` | 增强设置面板中的所有 `select` |
| `syncSettingsSelects()` | 统一同步所有实例 |

##### 原生控件与自定义层结构

```js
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

const value = document.createElement('span');
value.className = 'qr-custom-select-value';
trigger.appendChild(value);

const menu = document.createElement('div');
menu.id = listId;
menu.className = 'qr-custom-select-menu';
menu.setAttribute('role', 'listbox');
menu.hidden = true;

select.classList.add('qr-custom-select-native');
select.setAttribute('aria-hidden', 'true');
select.tabIndex = -1;
select.dataset.qrCustomSelectReady = 'true';

select.parentNode.insertBefore(wrapper, select);
wrapper.append(select, trigger);
document.body.appendChild(menu);
```

##### 稳定无障碍名称

优先使用原生 `aria-label` / `aria-labelledby`，其次使用相邻标签，最后使用选项名称作为兜底。

```js
const explicitLabel = select.getAttribute('aria-label');
const labelledBy = select.getAttribute('aria-labelledby');
let labelElement = select.labels?.[0] || null;

if (!labelElement && select.previousElementSibling?.tagName === 'LABEL') {
    labelElement = select.previousElementSibling;
}
if (!labelElement) {
    labelElement = select.parentElement?.querySelector('label') || null;
}
if (!labelElement) {
    labelElement = select.closest('.qr-setting-card')?.querySelector('h3') || null;
}

if (explicitLabel) {
    trigger.setAttribute('aria-label', explicitLabel);
} else if (labelledBy) {
    trigger.setAttribute('aria-labelledby', labelledBy);
} else if (labelElement) {
    if (!labelElement.id) labelElement.id = `qr-custom-select-label-${++nextId}`;
    trigger.setAttribute('aria-labelledby', labelElement.id);
} else {
    const optionNames = Array.from(select.options)
        .map(getOptionLabel)
        .filter(Boolean)
        .join(' / ');
    if (optionNames) trigger.setAttribute('aria-label', optionNames);
}
```

##### 重复选择当前项不触发业务事件

审查发现：如果无条件派发 `change`，旧配置 `iconType=rocket` 且没有 `_builtinIconType` 时，重新点击当前“内置图标”会被业务逻辑重置为 `star`。

```js
const previousIndex = instance.select.selectedIndex;
if (previousIndex !== index) {
    instance.select.selectedIndex = index;
    instance.select.dispatchEvent(new Event('input', { bubbles: true }));
    instance.select.dispatchEvent(new Event('change', { bubbles: true }));
}
closeInstance(instance, true);
```

##### 动态选项与禁用状态同步

```js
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
```

选项点击和鼠标移动时实时读取禁用状态，避免动态禁用后仍使用旧闭包状态：

```js
const isDisabled = () => instance.select.disabled
    || option.disabled
    || !!option.parentElement?.disabled;
```

##### 菜单事件隔离

自定义列表挂载在 `document.body`，不属于 `.openDrawer`。酒馆全局 `mousedown` / `touchstart` 处理器会关闭目标不在抽屉内的面板，因此必须在菜单层阻断冒泡，但不能阻止滚动条和触摸默认行为。

```js
menu.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    if (event.pointerType !== 'mouse' || event.target !== menu) return;

    const rect = menu.getBoundingClientRect();
    const scrollbarWidth = menu.offsetWidth - menu.clientWidth;
    const overScrollbar = scrollbarWidth > 0
        && event.clientX >= rect.right - scrollbarWidth;

    if (overScrollbar) {
        setTimeout(() => {
            if (openInstance === instance) {
                instance.trigger.focus({ preventScroll: true });
            }
        }, 0);
    } else {
        event.preventDefault();
    }
});

menu.addEventListener('mousedown', (event) => event.stopPropagation());
menu.addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true });
menu.addEventListener('click', (event) => event.stopPropagation());
```

##### 焦点与 Escape 兜底

```js
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !openInstance) return;
    event.preventDefault();
    event.stopPropagation();
    closeInstance(openInstance, true);
}, true);
```

即使焦点意外落到 `body`，Escape 也只关闭下拉列表，不关闭整个酒馆设置抽屉。

##### 可见性与抽屉动画

```js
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
```

抽屉 class/style/hidden 变化时立即检查，并在动画期间持续复查；动画结束后再检查一次：

```js
document.addEventListener('transitionend', (event) => {
    if (!openInstance || openInstance.menu.contains(event.target)) return;
    positionMenu(openInstance);
}, true);
```

##### 键盘支持

- `ArrowDown` / `ArrowUp`：展开或移动激活项。
- `Enter` / `Space`：展开或确认当前激活项。
- `Escape`：只关闭下拉列表。
- `Home` / `End`：跳到第一个或最后一个可用选项。
- `Tab`：关闭列表并继续正常焦点导航。
- 字母键：首字母快速定位。

#### 4.2 `style.css` 新增 8.1 节

核心样式使用 SillyTavern 主题变量：

```css
#qr-assistant-settings .qr-custom-select-native {
    position: absolute !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    opacity: 0 !important;
    pointer-events: none !important;
    appearance: none !important;
    -webkit-appearance: none !important;
    -moz-appearance: none !important;
    background: none !important;
    background-image: none !important;
    border: 0 !important;
    z-index: 0 !important;
}

#qr-assistant-settings .qr-custom-select-trigger {
    display: flex;
    box-sizing: border-box;
    align-items: center;
    width: 100%;
    min-width: 0;
    min-height: 28px;
    padding: 4px 9px;
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
    border: 1px solid var(--SmartThemeBorderColor);
    border-radius: 6px;
    background-color: var(--black30a);
    color: var(--SmartThemeBodyColor);
    font-family: var(--mainFontFamily, inherit);
    font-size: calc(var(--mainFontSize, 14px) * 0.95);
    text-align: left;
    cursor: pointer;
}

body .qr-custom-select-menu {
    position: fixed;
    z-index: 100010;
    box-sizing: border-box;
    max-height: 280px;
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--SmartThemeBorderColor);
    border-radius: 8px;
    background-color: var(--SmartThemeBlurTintColor, var(--black70a));
    color: var(--SmartThemeBodyColor);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
}
```

悬停、选中、激活、禁用和滚动条也分别使用 `--SmartThemeQuoteColor`、`--SmartThemeBodyColor` 等主题变量。

#### 4.3 `index.js` 接入

```js
import { enhanceSettingsSelects, syncSettingsSelects } from './custom-select.js';
```

设置面板注入后增强原生下拉框：

```js
const existingPanel = document.getElementById(Constants.ID_SETTINGS_CONTAINER);
if (!existingPanel) {
    settingsHost.insertAdjacentHTML('beforeend', createSettingsHtml());
} else if (existingPanel.parentElement !== settingsHost) {
    settingsHost.appendChild(existingPanel);
}

enhanceSettingsSelects(settingsHost);
```

设置加载后同步显示，打开设置面板时再次同步：

```js
loadAndApplySettings();
syncSettingsSelects();
setupEventListeners();
```

```js
settingsDrawer.addEventListener('click', () => {
    syncSettingsSelects();
    // 原有白名单、滑块和图标预览刷新逻辑保持不变
});
```

#### 4.4 `ui.js` 首次设置栏同步

首次设置栏切换主题时，同步设置面板下拉框显示，但不额外触发业务 `change`：

```js
const settingDd = document.getElementById(Constants.ID_UI_THEME_DROPDOWN);
if (settingDd) {
    settingDd.value = settings.uiTheme;
    settingDd.dispatchEvent(new Event('qr:sync'));
}
```

### 5. 代码审查发现与修复

| 严重级别 | 问题 | 修复 |
|---|---|---|
| 高 | 菜单挂在 body，滚动条和触摸事件冒泡到酒馆全局处理器，导致整个设置抽屉关闭 | 在菜单层隔离 `pointerdown`、`mousedown`、`touchstart`、`click`，保留默认滚动和触摸行为 |
| 中 | 重复选择当前项仍派发 `input/change`，可能重置旧图标配置 | 比较 `selectedIndex`，仅在真正变化时派发事件 |
| 中 | 点击列表空白或滚动条丢失焦点，可能留下孤儿下拉列表 | 保持/恢复 trigger 焦点，增加文档级 Escape 兜底和可见性复查 |
| 中 | combobox 名称为当前值，缺少稳定的字段标签 | 使用 `aria-labelledby` / `aria-label`，标签点击聚焦 trigger |
| 低 | 动态禁用、Home/End、隐藏触发器、`qr:sync`、不冒泡 `change` 等边界行为需要统一处理 | 增加实时禁用检查、键盘处理、同步队列和防御性关闭逻辑 |

### 6. 验证结果

- `node --check custom-select.js`、`index.js`、`ui.js` 通过。
- `git diff --check` 通过。
- 浏览器实测通过：
  - 主题跟随与原生箭头隐藏；
  - 重复选择当前项不重置图标；
  - 动态禁用选项和动态禁用下拉框；
  - 动态新增/删除自定义图标选项；
  - `qr:sync` 与不冒泡 `change` 的关联同步；
  - 鼠标、滚动条、触摸选项和键盘操作；
  - 列表空白点击后焦点保持在 trigger；
  - Escape 只关闭下拉列表；
  - 滚动条和触摸事件不会关闭酒馆设置抽屉；
  - 触发器隐藏后列表自动关闭；
  - 所有下拉框具有稳定无障碍名称。
- 测试后已恢复：UI 主题为“日系信笺”，图标来源为“内置图标”，图标为默认星月，无临时选项，无未关闭列表。
- 控制台未发现本次修改引入的错误。

---

## 四、文件修改分开说明

### 任务一：设置面板闪烁

| 文件 | 修改内容 | 作用 |
|---|---|---|
| `index.js` | 创建独立设置宿主 `#qr-assistant-container`，迁移旧面板，并同步菜单精简器的栏位与相邻顺序 | 避免快速回复与 QR助手设置项共用容器导致反复搬运 |
| `constants.js` | 新增 `ID_SETTINGS_HOST` | 统一管理独立设置宿主 ID |

### 任务二：双马尾插件兼容

| 文件 | 修改内容 | 作用 |
|---|---|---|
| `api.js` | 绑定 `tt-qr-bar-btn` 到双马尾 JSR 项，修正菜单名称，并增加 `dom:` 点击令牌解析 | 让菜单显示实际按钮名称并触发正确入口 |
| `whitelist.js` | 保存并恢复 `tt-qr-bar-btn` 的原始 `display`，按白名单状态定向隐藏或显示 | 兼容其内联 `display: inline-flex !important` |

### 任务三：设置面板自定义下拉框与审查修复

| 文件 | 修改内容 | 作用 |
|---|---|---|
| `custom-select.js` | 新增自定义下拉组件，保留原生 select 数据/事件逻辑，增加主题列表、键盘/触摸、无障碍、动态同步、焦点与可见性处理 | 完全替代浏览器默认下拉外观并兼容已有设置逻辑 |
| `style.css` | 新增 8.1 节，使用酒馆主题变量绘制触发器、列表、选项和滚动条，隐藏原生箭头 | 跟随 SillyTavern 明暗主题并统一视觉风格 |
| `index.js` | 导入自定义组件，在面板注入后增强，在设置加载后和面板打开时同步 | 保证初始化与运行时显示一致 |
| `ui.js` | 首次设置栏切换主题时派发 `qr:sync` | 同步设置面板主题下拉框显示，不触发额外业务事件 |

---

## 五、后续维护建议

1. 双马尾特例集中在 `api.js` 与 `whitelist.js`，后续升级时优先检查：
   - `tt-qr-bar-btn` 是否仍存在；
   - 按钮文本是否变化；
   - JSR 脚本名称前缀是否仍为“双马尾插件”。
2. 若双马尾未来改为通过 QR助手第三方接口注册，可移除对应特例。
3. 设置面板新增 `<select>` 时会被 `enhanceSettingsSelects()` 自动增强；应继续保留原生控件 ID 和 `change` 事件逻辑。
4. 自定义列表挂载在 `document.body`，不要移除菜单层的事件隔离，否则滚动条和触摸操作可能触发酒馆关闭设置抽屉。
5. 修改下拉定位或挂载方式后，至少复测：滚动条、触摸选项、Escape、抽屉关闭动画、动态选项和无障碍名称。
