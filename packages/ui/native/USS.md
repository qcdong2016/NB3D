# USS

属性名不区分大小写。未列出的属性忽略。长度用 `strtof`：纯数字、`px`、`%` 有效，其余当 `0`。`color`、`font-size` 继承。文本节点不套选择器，只继承再叠行内样式。

## 属性

| 属性 | 取值 |
|---|---|
| `color` | `#RRGGBB`、`#RRGGBBAA`。空值 `#ebeff8` |
| `font-size` | 数字，限制 8–128。空值 `16` |
| `background-color` | `#RRGGBB`、`#RRGGBBAA` |
| `background-gradient` | 矩形背景渐变，方向 `horizontal`（向右）或 `vertical`（向下），后接至少两个等距色标，如 `horizontal #FFFFFF #FF0000`。支持八位颜色，圆角时回退到背景色。 |
| `background-graph` | 折线颜色、曲线下方填充颜色，接至少两对按 X 递增的归一化坐标。左下角为原点，例如 `#80D8FF #4080FF40 0 0 0.5 1 1 0`。 |
| `border-color` | `#RRGGBB`、`#RRGGBBAA` |
| `border-width` | 数字，四边相同，不小于 0 |
| `border-radius` | 单个非负长度，四角共用，上限为短边的一半 |
| `box-shadow` | `none` 或 `横向偏移 纵向偏移 模糊半径 颜色`，例如 `0px 5px 12px #000000a0`。模糊半径可为 0，长度使用逻辑像素 |
| `width` `height` | 数字、`%`、`auto`、空 |
| `max-width` `max-height` | 数字、`%`、`none`、空 |
| `min-height` | 数字、`%`、空 |
| `padding` `margin` `gap` | 数字，四边 / 全部间距 |
| `flex-grow` `flex-shrink` | 数字 |
| `flex-direction` | `row`、`column`（其余当 `column`） |
| `flex-wrap` | `nowrap`、`wrap`、`wrap-reverse`（默认 `nowrap`） |
| `align-items` | `flex-start` `flex-end` `center` `stretch` `baseline`（其余 `stretch`） |
| `align-self` | 同上（其余 `auto`） |
| `justify-content` | `flex-start` `flex-end` `center` `space-between` `space-around` `space-evenly`（其余 `flex-start`） |
| `display` | `flex`、`none`（其余 `flex`） |
| `position` | `static` `relative` `absolute`（其余 `static`） |
| `left` `top` | 数字、`%`、`auto`、空 |
| `pointer-events` | `auto`，其余关闭 |
| `overflow` | 简写，拆成 `overflow-x` / `overflow-y`。一个值两边相同 |
| `overflow-x` `overflow-y` | `visible` `hidden` `clip` `scroll` `auto`（其余 `visible`） |
| `scrollbar-color` | `auto` 或两个十六进制颜色，依次为滑块和轨道，可继承。 |
| `scrollbar-width` | `none`（0）、`thin`（5）、其余 9 |

颜色只认 `#` 加 6 或 8 位十六进制。圆角绘制背景和边框，子节点沿用 `overflow` 的矩形裁剪区域。阴影在布局之外绘制，并受祖先滚动区域裁剪。

## 选择器

```
选择器组  = 选择器 (',' 选择器)*
选择器    = 复合 ( 空白 | '>' ) 复合 ...
复合      = ['*' | 标签] ('#' 标识 | '.' 类 | ':' 状态)*
状态      = hover | focus | disabled
```

- 标签不区分大小写。`#id`、`.class`、伪类区分大小写。
- 名称：字母、数字、`_`、`-`、以及字节 ≥ 128。
- 一个复合最多一个标签，且必须写在 `#` `.` `:` 前面。`*` 只能出现在复合开头。
- 多个 id、类、伪类是与关系。
- 空白是后代，`>` 是直接子代。
- 不支持属性选择器、`:not`、`::`、`+`、`~`。
- 特异度 `(id 数, 类+伪类数, 标签数)`。`*` 不计。相同特异度后写的覆盖先写的。
- `/* */` 注释。引号字符串里的 `{` `}` `;` 不当分隔符。
