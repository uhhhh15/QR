# QR 助手 ×「橘子海 · 明信片」主题兼容性问题记录

- 记录日期：2026-12-06
- 测试地址：<http://127.0.0.1:8000/>
- 插件：QR 助手 6.1.3
- 当前酒馆主题：橘子海 · 明信片 · 1.0.0
- 文档状态：问题一已按方案 A 修复并实机验证；问题二经评估暂不改动插件代码，交由主题侧处理

## 结论摘要

当前主题存在两类 QR 助手兼容性问题：

1. **“当前角色卡”模式下，头像由圆形变成椭圆。**
2. **“内置图标 / 自定义图标”模式下，图标不可见，表现为透明或空白。**

两类问题来自同一个根源：当前主题对发送栏按钮的样式覆盖较激进，而 QR 助手直接继承/同步了原生发送按钮的尺寸、颜色和字号，没有识别该主题使用“背景图替代原生图标”的特殊情况。

---

## 问题一：当前角色卡图标变为椭圆

### 1. 现象

选择“当前角色卡”作为 QR 助手按钮图标后，头像仍然显示，但不再是正圆，而是纵向略长的椭圆。

### 2. 复现条件

- 主题：橘子海 · 明信片 · 1.0.0
- QR 助手图标来源：当前角色卡
- 角色存在有效头像

### 3. 浏览器实测数据

| 元素 | 实际宽度 | 实际高度 | 圆角 | 其他关键样式 |
|---|---:|---:|---:|---|
| QR 助手按钮 `#quick-reply-rocket-button` | 36px | 44px | 12px | `overflow: hidden` |
| 角色头像 `.qr-character-avatar` | 36px | 44px | 50% | `object-fit: cover` |
| 原生发送按钮 `#send_but` | 52px | 52px | 50% | 使用背景图显示橘子图标 |

临时将 QR 助手按钮改为 `44 × 44px` 后，头像立即恢复为正圆；测试后已恢复原状。

### 4. 插件原始设计

插件按钮基础样式见 [style.css:112–127](<style.css#L112-L127>)：

```css
#quick-reply-rocket-button {
    width: 32px;
    height: var(--buttons-bar-height);
    overflow: hidden;
}
```

角色头像样式见 [style.css:129–138](<style.css#L129-L138>)：

```css
#quick-reply-rocket-button .qr-character-avatar {
    border-radius: 50%;
    width: 100%;
    height: 100%;
    object-fit: cover;
}
```

按插件自身设计，头像会跟随按钮尺寸；如果按钮为正方形，`border-radius: 50%` 就会显示为正圆。

### 5. 当前主题的覆盖规则

当前主题注入了以下通用规则：

```css
#leftSendForm > div,
#rightSendForm > div:not(.mes_stop) {
    width: 36px;
    height: 44px;
    border-radius: 12px;
}
```

QR 助手按钮是 `#rightSendForm` 的直接子 `div`，因此命中该规则，被强制设为 `36 × 44px`。

### 6. 为什么主题规则会覆盖插件规则

两者选择器优先级不同：

- 插件：`#quick-reply-rocket-button`，优先级为 `1-0-0`
- 主题：`#rightSendForm > div:not(.mes_stop)`，优先级为 `1-1-1`

主题选择器优先级更高，所以主题的 `36 × 44px` 覆盖了插件的尺寸设置。

### 7. 为什么最终显示为椭圆

头像跟随父容器变成 `36 × 44px`，同时继续使用 `border-radius: 50%`：

- 水平半径：`36 / 2 = 18px`
- 垂直半径：`44 / 2 = 22px`

两个方向的半径不同，因此形成椭圆。

`object-fit: cover` 只负责裁剪图片内容，不是椭圆变形的根本原因。

### 8. 为什么原生发送按钮仍然是圆形

当前主题对原生发送按钮有额外的高优先级规则：

```css
#send_form #send_but,
#send_form #mes_stop {
    width: 46px;
    height: 46px;
    border-radius: 50%;
}

@media (min-width: 1001px) {
    #send_form #send_but,
    #send_form #mes_stop {
        width: 52px;
        height: 52px;
    }
}
```

该规则将发送按钮明确设置为正方形，并应用 `50%` 圆角，所以橘子图标仍然是圆形。

换句话说，主题考虑了原生发送按钮，但没有为 QR 助手按钮提供同样的正方形修正。

---

## 问题二：内置图标 / 自定义图标模式下图标不可见

### 1. 现象

切换到以下模式后，QR 助手按钮区域变成空白或透明：

- 内置图标
- 自定义图标
- 自定义 FontAwesome 图标（如使用相同同步逻辑）

“当前角色卡”模式不受此问题影响，因为头像使用百分比尺寸，不依赖字号和文字颜色。

### 2. 复现条件

- 主题：橘子海 · 明信片 · 1.0.0
- QR 助手图标来源：内置图标、自定义图标或 FontAwesome
- 使用默认的“与发送按钮保持一致大小”模式

### 3. 浏览器实测数据

当前主题的原生发送按钮计算样式为：

```text
color: rgba(0, 0, 0, 0)
font-size: 0px
background-image: url("data:image/webp;base64,...")
```

QR 助手按钮则被插件同步为：

```html
style="color: rgba(0, 0, 0, 0); font-size: 0px;"
```

### 4. 根因：插件直接同步了发送按钮的透明颜色和零字号

插件在 [settings.js:149–158](<settings.js#L149-L158>) 中有以下逻辑：

```js
button.style.color = sendBtnComputed.color;
button.style.cursor = sendBtnComputed.cursor;
button.style.fontSize = sendBtnComputed.fontSize;
```

当前主题为了让原生发送按钮只显示橘子背景图，特意设置了：

```css
#send_form #send_but,
#send_form #mes_stop {
    background: var(--pc-a-seal) center / contain no-repeat;
    color: transparent;
    font-size: 0px;
}

#send_form #send_but::before {
    content: none;
}
```

这些样式对原生发送按钮是合理的，因为原生图标已经被背景图替代。但 QR 助手仍然需要使用 FontAwesome 或自定义图片显示自己的图标，因此继承 `transparent` 和 `0px` 后就会不可见。

### 5. 内置图标为什么消失

内置图标使用 FontAwesome 的 `<i>` 元素，相关代码见 [settings.js:132–145](<settings.js#L132-L145>)：

```js
button.innerHTML = `<i class="fa-solid ${iconClass}" style="font-size: ${finalFontSize};"></i>`;
```

默认“与发送按钮保持一致”时：

```js
finalFontSize = 'inherit';
```

因此图标会继承按钮的：

- `color: transparent` → 文字/图标透明
- `font-size: 0px` → 图标尺寸为 0

最终结果就是完全不可见。

### 6. 自定义图片为什么消失

自定义图片使用 `em` 设置高度，相关代码见 [settings.js:90–106](<settings.js#L90-L106>)：

```js
img.style.height = iconSize + 'em';
img.style.width = 'auto';
```

例如默认图标大小为 `1.2`，代码会生成：

```css
height: 1.2em;
```

但按钮字号已经被同步为 `0px`，所以：

```text
1.2em = 1.2 × 0px = 0px
```

图片高度变为 0，表现为空白或透明。

### 7. 为什么现有保护逻辑没有生效

插件尝试从发送按钮内部的 `<i>` 元素同步字号，见 [settings.js:160–172](<settings.js#L160-L172>)：

```js
const innerIcon = sendBtn.querySelector('i');
const sourceElement = innerIcon || sendBtn;
const sourceComputed = window.getComputedStyle(sourceElement);

if (sizeMode === 'match' && sourceComputed.fontSize !== sendBtnComputed.fontSize) {
    myIconElement.style.fontSize = sourceComputed.fontSize;
    button.style.fontSize = 'inherit';
}
```

但当前主题的发送按钮内部没有 `<i>`，它使用背景图显示图标，因此：

```text
sourceElement = sendBtn
sourceComputed.fontSize = 0px
sendBtnComputed.fontSize = 0px
```

两边都是 `0px`，条件 `0px !== 0px` 为 false，保护逻辑不会触发。

### 8. 为什么角色卡头像仍然可见

角色头像使用百分比尺寸，不依赖按钮字号：

```css
width: 100%;
height: 100%;
```

图片内容也不依赖 `currentColor`，所以透明颜色和零字号不会让它消失。它只会受到问题一影响，显示为椭圆。

---

## 两个问题的共同根源

1. **主题覆盖范围过大**：`#rightSendForm > div:not(.mes_stop)` 会命中所有第三方插件插入的按钮。
2. **插件过度同步原生发送按钮样式**：颜色和字号被直接复制，没有判断原生按钮是否使用背景图替代图标。
3. **插件按钮缺少独立的正方形约束**：头像虽然是圆形裁剪，但父容器可能被主题拉成长方形。
4. **主题没有为第三方插件按钮提供兼容性处理**：原生发送按钮有专门规则，QR 助手按钮没有。

---

## 评审结论与实际处置方案

### 1. 问题一：已实施修复（方案 A —— 内部头像自适应内接正圆）

经方案评审，未采用“提高外层 `#quick-reply-rocket-button` 选择器优先级强改按钮为 `44 × 44px`”的方案（避免压过主题对 `#quick-reply-rocket-button` 的官方自定义接口、避免激活 `style.css` 历史遗留声明、并避免在移动端挤占 `#send_textarea` 宽度），改为**方案 A**：

- **外层按钮尺寸保持由主题控制**（橘子海下维持 `36 × 44px`，与同排按钮保持一致热区与间距）。
- **保持 `<img class="qr-character-avatar">` 为直接子元素**（兼容 `Claude黑夜` 等使用 `#quick-reply-rocket-button > img { display: none !important; }` 的主题）。
- **[style.css](<style.css#L129-L143>)**：为 `.qr-character-avatar` 增加 `box-sizing: border-box`、`aspect-ratio: 1 / 1`、`flex-shrink: 0`、`display: block`，并将宽高改为 `var(--qr-avatar-size, 100%)`。
- **[settings.js](<settings.js#L57-L246>)**：
  - 新增 `ResizeObserver` 监听（仅在角色卡头像 `<img>` 挂载时启用，切换模式或 `onerror` 回退时立即 `disconnect()`）：当按钮内容区宽高差 `<= 1px`（正方形容器）时移除 `--qr-avatar-size` 走 `100%`；当宽高差 `> 1px`（非正方形容器，如 `36 × 44px`）时按 `Math.floor(Math.min(width, height))` 写入 `--qr-avatar-size`（如 `36px`），使用布局盒尺寸不受 `:active` 缩放或旋转动画干扰。
  - 在第 4 步样式同步中，针对 `.qr-character-avatar` 跳过从 `#send_but` 同步 `paddingTop`、`paddingBottom`、`marginTop`，避免橘子海桌面端 `#send_but` 的 `margin-top: -6px`（移动端 `-2px`）把正圆头像向上顶偏或裁切。

### 2. 问题二：经评审暂不修改插件代码（留交主题作者处理）

- 原插件同步 `#send_but` 的 `color` 与 `fontSize` 是为了在传统美化主题中让内置图标与自定义图标尽可能与发送按钮样式保持一致；改动该同步策略的跨主题回归风险较难穷尽评估。
- 因此本次**保持 `settings.js` 中内置图标/自定义图标与 `#send_but` 的颜色、字号同步逻辑原样不动**，问题二留待相关主题侧做兼容处理。

---

## 实机验证结果（2026-12-06）

测试地址：<http://127.0.0.1:8000/>，语法校验 `node --check settings.js` 通过。

| 检查项 | 实测结果 | 状态 |
|---|---|---|
| 橘子海 · 明信片（桌面 `1280×800`） | 按钮 `36 × 44px`；头像 `36 × 36px`（`--qr-avatar-size: 36px`），上下偏移各 `4px` 精确居中，视觉正圆无裁切 | 通过 |
| 橘子海 · 明信片（移动 `390×844`） | 按钮 `36 × 44px`；头像 `36 × 36px`（`--qr-avatar-size: 36px`），上下偏移各 `4px` 居中，未挤压输入框 | 通过 |
| 切换至 `阅读优先 双端`（无刷新） | 按钮 `44 × 44px`；头像 `44 × 44px`，`--qr-avatar-size` 自动清除 | 通过 |
| 切换至 `Cappuccino`（无刷新） | 按钮 `34.5 × 34.5px`；头像 `34.5 × 34.5px`，`--qr-avatar-size` 自动清除 | 通过 |
| 切换至 `Claude`（无刷新） | 按钮 `20 × 20px`；头像 `20 × 20px`，`--qr-avatar-size` 自动清除 | 通过 |
| 切回 `橘子海 · 明信片`（无刷新） | 立即恢复 `36 × 36px` 居中正圆（`--qr-avatar-size: 36px`） | 通过 |
| 图标来源切换（角色卡 → 内置 → 角色卡） | 监听正常断开与重建，恢复 `36 × 36px` 正圆，QR 插件零控制台报错 | 通过 |
| 原生发送按钮与其他按钮 | 保持主题原有样式，不受影响 | 通过 |

---

## 当前状态

- **问题一**：已修改 `style.css` 与 `settings.js`，完成桌面端、移动端及多主题切换实机验证，并已恢复页面为 `橘子海 · 明信片` + `当前角色卡`。
- **问题二**：保持现状，暂不修改插件侧代码。
