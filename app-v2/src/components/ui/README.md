# Greenroom 共享 UI

这一层负责通用交互、语义和控件外观。机会、公司、简历、账号、请求与持久化由调用方负责。所有产品文案由 props 传入；不要在这里引入 store、Auth、AppProvider 或产品词典。

设计依据是 [docs/DESIGN.md](../../../../docs/DESIGN.md) 与 [tokens.css](../../styles/tokens.css)。开发样例在 [ui.html](../../../ui.html)，真实生产路径和验证入口见 [前端说明](../../../README.md)。

## 选择组件

| 组件                           | 适用目的                       | 必需信息与行为                                                                                |
| ------------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------- |
| `Button`                       | 执行一个动作                   | 可见动作名称；默认 `type="button"`，提交必须显式 `type="submit"`；支持原生 `form`、ref 与事件 |
| `IconButton`                   | 空间有限的辅助动作             | 必填 `label`；切换动作显式传 `aria-pressed`，`active` 只决定视觉                              |
| `Field` + `Input` / `Textarea` | 单一命名字段、提示与错误       | `label`、可选 `hint/error/required`；用 Field 的 id 关联标签、说明与错误                      |
| `Select`                       | 短列表选择                     | `ariaLabel`、options、value、onChange；禁用选项不会提交；长菜单文字换行                       |
| `SearchSelect`                 | 长词表或允许自定义的选择       | 同上及搜索、空结果文案；输入框提供完整 combobox 语义、中文输入法保护                          |
| `Segmented`                    | 少量互斥的设置、过滤或显示方式 | `ariaLabel` 说明选择目的；radio 语义，单一 Tab 入口，方向键、Home/End 跳过禁用项              |
| `DialogContent`                | 必须保护焦点的编辑或确认任务   | `title`、`closeLabel`；可选 description/footer；Root/Trigger 和 open state 属于调用方         |
| `EmptyState`                   | 当前缺少内容                   | title、sub、下一步 action；插画和图标仅作装饰                                                 |
| `ErrorNote`                    | 操作失败与恢复                 | text、retryLabel、可选 onRetry；alert 语义，重试永不提交外层表单                              |
| `Skeleton`                     | 内容占位                       | 跟随真实内容形状；装饰性骨架不向读屏重复播报。调用方给加载区域 `aria-busy` 和有意义的状态     |

`primitives.tsx` 保留兼容 re-export；新代码直接从具体 `ui/*` 文件导入。公司标记、阶段、匹配度等仍放在业务组件中。不要为一次使用抽象“万能卡片”“万能表格”或复制状态存储。

## 动作层级与状态

同一任务优先保留一个主要操作。`primary` 用于继续、保存或完成；`secondary` 为同级辅助；`ghost` 为取消或低强调动作；`subtle` 表示轻强调；`danger` 只用于明确的破坏性操作。

按钮 sm/md/lg 的最小高度保持 30/36/40px。它们不是固定裁切盒：长文本、文字放大时允许增高，图标不收缩。窄屏触摸环境的选择器、分段项和图标动作采用 44px 最小触控区域。不要依赖缩短英文、`overflow:hidden` 或缩小字体消除溢出。

```tsx
<Button variant="primary" type="submit" loading={saving}>
  {t("save")}
</Button>
```

`loading` 禁止重复激活并提供 `aria-busy`，保留动作名称；它不创建网络请求，也不自动判断成功。需要取消时提供独立可用的取消操作。只有真实结果成功后才显示成功状态。

## 字段、说明与校验

```tsx
<Field
  id="material-name"
  label={t("material_name")}
  required
  hint={t("material_name_hint")}
  error={nameError}
>
  <Input value={name} onChange={(event) => setName(event.target.value)} />
</Field>
```

Field 默认生成稳定唯一 id。Input/Textarea 自动继承 id、required、aria-invalid 和 aria-describedby；已有的描述 id 会合并，不会覆盖。显式传给 Input 的 id 应与 Field 相同，或不传。每个 Field 只包一个控件，不把多个输入塞入同一标签。

`required` 同时作用于原生表单校验；自定义校验由表单使用 `noValidate` 并负责规则、错误文案和首个错误字段的焦点。不要两套校验互相争夺焦点。错误需要解释如何修正；禁用字段与只读字段有不同语义，只读值仍可选择复制。

复合选择器使用显式 `<label htmlFor>` 与 `ariaLabel`，不要假设 Field 自动向任意第三方组件传属性。日期、金额、简历行编辑等专用字段保留其领域实现。

## 选择器与键盘

Select 复用 Radix 的菜单单选行为；它不把表单其余部分变成不可交互。Escape 或选择完成返回触发器；点击外部字段时尊重用户的新焦点。

SearchSelect 的触发器打开带名称的弹层，编辑输入框是 combobox，结果列表是 listbox。上下键移动活动项，Enter 选择，Escape 取消并返回触发器，Tab/Shift+Tab 退出到触发器相邻的可聚焦控件。选项不会成为数百个 Tab 停靠点。输入法确认期间的 Enter 不会选择结果或提交表单；`allowCustom` 将自定义值作为可键盘选择的选项。

Segmented 表示互斥选择，使用 radio/radiogroup，而非没有对应面板的伪 tabs。真正的页签必须同时具备 tablist、tab、tabpanel、名称与双向关联；路由导航使用链接，不用 Segmented 替代。所有调用必须传有意义的 `ariaLabel`，类型检查阻止漏填。

## 弹窗组合

```tsx
<Dialog.Root open={open} onOpenChange={setOpen}>
  <Dialog.Trigger asChild>
    <Button>{t("edit")}</Button>
  </Dialog.Trigger>
  <DialogContent
    title={t("edit_material")}
    closeLabel={t("cancel")}
    description={t("edit_material_hint")}
    footer={
      <Button type="submit" form="edit-material">
        {t("save")}
      </Button>
    }
  >
    <form id="edit-material" onSubmit={saveMaterial}>
      {/* fields */}
    </form>
  </DialogContent>
</Dialog.Root>
```

初始字段焦点使用 `initialFocusRef`：它在记录打开按钮之后聚焦目标字段。不要在 DialogContent 的子控件上使用原生 `autoFocus`，否则字段可能先拿到焦点，导致关闭时丢失打开入口。调用方也可通过 `onOpenAutoFocus` 自行管理初始焦点。受控业务按钮没有使用 Dialog.Trigger 时，应通过 `returnFocusRef` 指定打开入口，在点击回调中记录 `event.currentTarget`。不要依赖点击一定使按钮获得焦点，Safari 的指针激活可能不会改变焦点。测试必须比较同一个 DOM 元素，不能仅检查文字。

基础层提供标题、描述、关闭按钮、焦点圈定和受视口限制的滚动内容。操作按钮位于独立页脚；短屏保持页头和页脚可达，正文在自身区域滚动。弹窗内再开选择器时，沿用现有 portalContainer 归属，不在 body 上叠加新的滚动锁。复杂工作流仍由业务弹窗管理；不要为了统一而把整段工作流移入组件库。

## 视觉与 CSS 职责

- 字体、字号、间距、表面、状态色与动效来自 token；冷暖纸色和浅深主题共享同一个语义接口。
- `primitives.css` 加载 `ui.css`：基础字段与弹窗不再依赖 AppShell 才有外观。既有菜单视觉仍由 `shell.css` 提供，空态布局仍由 `screens.css` 提供；示例必须加载这些真实依赖。
- 控件只在自己的稳定类名中定义外观。业务页面负责排列、宽度和信息密度；示例页只负责展示布局，不覆盖控件伪造通过结果。
- 键盘焦点用可见轮廓，强制颜色模式保留边界和选中信号；输入光标、占位文字、禁用、只读与错误均有明确规则。
- 减少动效偏好优先于交互动效；加载状态在动画停止后仍有文字或结构信息。

聚焦任务的页面（如模拟面试候场与答题）由路由决定是否展示通用助手，布局、入口和快捷键共用同一判据。暂时隐藏面板不能改写用户保存的开关偏好，离开任务后恢复正常展示。候场安排使用当前场次配置，不能把已有预测题的数量当成真实面试题量。

## 验证与变更

完整可搜索目录包含基础 token、通用控件、业务组合与源码索引，维护方法见 [目录说明](../../dev/catalog/README.md)。每项示例直接复用生产视图；账号容器不在此页启动。

完整命令在 [scripts/README.md](../../../../scripts/README.md)。改共享组件时至少运行原组件回归、跨浏览器无障碍回归、构建和受影响业务路径；只改文档不运行无关业务测试。

`check:ui:a11y` 在 Chromium、Firefox、WebKit 上扫描中英文、浅深主题、冷暖纸色和 1280/390/320px；额外验证字段错误关联、键盘、IME、自定义值、短屏弹窗、200% 文字和 Chromium 强制颜色。axe 的扫描不能证明所有无障碍要求，更不能冒充 VoiceOver/NVDA 人工读屏验收。浏览器内核通过也不等同于每台实体手机和 Safari 系统版本均通过。

新增组件需提交：用途与不适用情形、类型 API、真实调用、可操作的状态示例、能够阻止具体回归的测试。改 API 保留兼容入口或同时迁移全部调用。删除旧实现，避免两套真相。合并、部署、线上验收各自记录版本和证据。

模拟面试首屏复用实时助手的岗位卡、材料检查、左右分栏、插画说明与底部启动条，设置使用 Segmented；一次开始直接进入会话。助手与面试共用 `ConversationLayout`、`ConversationMessage`、`ComposerView`，业务宿主保留各自状态。Composer 可注入 leadingAction、minRows、inputLabel、sendLabel 和 sendDisabled；语音听写复用 live/listen.ts，结束听写后可编辑再发送。
