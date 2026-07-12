# Animation Converter

本项目是一个本地网页工具，用来把 Bedrock/GeckoLib 风格的 `.animation.json` 动作转换成当前 Blockbench `.bbmodel` 可用的动画。

## 桌面应用

启动桌面版：

```bash
npm start
```

生成 Windows 桌面应用包：

```bash
npm run dist
```

只生成免安装目录包：

```bash
npm run pack
```

桌面版会自动打开应用窗口，并提供系统文件选择器来选择 `.bbmodel`、`.animation.json` 和输出路径。

## 网页模式

如果只想运行原来的本地网页服务：

```bash
npm run web
```

启动后浏览器访问：

```text
http://127.0.0.1:3000
```

## UI 功能

- 输入当前模型 `.bbmodel` 路径
- 输入动作 `.animation.json` 路径
- 点击“自动匹配”后读取动作列表
- 显示动作里的变化骨骼名
- 显示当前模型骨骼名和 UUID
- 自动匹配骨骼
- 在表格里手动修改骨骼映射
- 一键转换写入模型
- 可选择移除默认动作
- 覆盖原模型时自动备份

默认会执行 Bedrock 到 Blockbench 的轴向修正：

```text
rotation.x/y 取反
position.x 取反
```

这是为了匹配 Blockbench 导入 Bedrock 动画时的内部转换逻辑。

## 界面字段

- `当前模型`：例如 `steve.bbmodel`
- `动作文件`：例如 `龙核动作.animation.json`
- `输出模型`：留空表示覆盖当前模型并自动备份；填写路径则另存为新模型
- `轴向修正`：默认开启
- `移除默认动作`：删除 `idle/walk/run/sword_*` 等内置默认动作
- `只写变化骨骼`：只写入动作文件里有关键帧的骨骼
- `只预览`：不写文件，只显示转换结果
- 循环模式固定按动作文件里的 `loop` 字段，不在界面配置

## 命令行模式

转换命令：

```bash
npm run convert -- --model "steve.bbmodel" --animation "龙核动作.animation.json" --animation-name "瞬斩" --yes
```

列出动作和骨骼：

```bash
npm run convert -- --model "steve.bbmodel" --animation "龙核动作.animation.json" --list
```
