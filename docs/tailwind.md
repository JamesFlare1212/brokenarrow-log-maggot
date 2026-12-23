# Tailwind 样式规范

- 网页、开发工具和录制窗口共用 Tailwind。布局、间距、配色、交互状态、响应式规则和伪元素都写成完整的工具类。按条件用 `cn` 组合，复用样式放在共享组件或类名常量里。圆角遵循[连续圆角规范](continuous-corners.md)。
- 只有运行时才知道的值可以传给 `style`，例如表格实测尺寸、图表坐标、数据驱动的颜色和动态 CSS 变量。状态切换优先用属性变体或类名。需要在脚本中同步测量结果时只写 CSS 变量。
- [主题入口](../apps/web/src/styles/index.css) 管理依赖、主题、变体和文档默认值。`@apply` 仅限该入口的 `@layer base` 文档默认值。[全局样式](../apps/web/src/styles/layout.css) 仅保留共享变量、原生窗口、滚动条和无障碍规则。[录制入口](../apps/web/src/recorder.css) 仅为录制页面生成 Tailwind 样式。开发工具的 Shadow DOM 复用主入口编译结果。
- 不新增组件样式表，不在全局样式表中为单个页面定义变量，不通过 HTML、JSX 或脚本注入手写样式。新增平台例外时同时更新规范、[检查器](../scripts/check-ui-design.mjs)和[正反例测试](../tests/ui-design.test.ts)。
- `pnpm lint` 发现违规时以非零状态退出。分支推送直接执行该检查，主分支和拉取请求由 `pnpm check` 执行。
