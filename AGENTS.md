# 界面开发

- 遵循 [Tailwind 样式规范](docs/tailwind.md)。静态样式使用 Tailwind 和共享组件。内联样式只传运行时数据，禁止新增页面样式表、样式标签和脚本写入的静态 CSS。

- 遵循[连续圆角规范](docs/continuous-corners.md)。独立外框四角等大，嵌套边缘同心。优先复用共享组件和几何变量，禁止按页面覆盖圆角。
- 修改界面后运行 `pnpm lint` 和 `pnpm test:corners`，按实际窗口尺寸检查滚动末端、键盘焦点和显示缩放。规范变更需同步更新文档和检查。
