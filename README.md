# plan-usage

[English](README.en.md)

在 Claude Desktop 的 Code 标签页里，把订阅套餐的 **5 小时用量**和**每周用量**显示在输入框上方。

![用量条示意图：输入框上方一行，依次是 5 小时用量条、每周用量条、刷新按钮和关闭按钮](assets/preview.svg)

*示意图，实际样式以你的 Desktop 为准。*

## 适合谁

- 你在 Claude Desktop 里用 Code，但界面上看不到套餐用量，只能看到本次会话的上下文占用。用第三方推理模式运行 Desktop 时就可能这样。
- 你不想为了看一眼额度，专门切到终端或打开网页。

如果你的 Desktop 已经有自带的用量环，就不需要这个插件。终端里的 Claude Code 有自带的 `/usage`，所以插件在终端会话里不做任何事。

## 安装

需要先满足两点：

- macOS，并已安装 Claude Desktop 和 Claude Code 命令行。
- Desktop 用的是**订阅账号**的 token（`sk-ant-oat` 开头）。API key 按量计费，没有套餐用量可查。

在终端里运行：

```sh
claude plugin install plan-usage --marketplace justinchoi929/claude-plan-usage
```

也可以在终端版 Claude Code 的输入框里输入：

```
/plugin install plan-usage --marketplace justinchoi929/claude-plan-usage
```

装好后完全退出 Claude Desktop（Cmd+Q）再打开，新开一个 Code 会话。

第一次使用时还没有数据，输入 `/plan-usage` 查一次，用量条就会出现。

## 使用

| 操作 | 效果 |
| --- | --- |
| 输入 `/plan-usage` | 查询最新用量，并在对话里列出来；如果用量条被隐藏，会重新显示 |
| 点“刷新” | 查询最新用量 |
| 点 ✕ | 隐藏用量条，切到其他会话或新开会话时也不显示 |

- 用量条平时是绿色，到 70% 变黄，到 90% 变红。
- 重置时间按电脑的系统时区显示。
- 窗口较窄时用量条会变短，再窄就不显示重置时间。
- 同一账号的所有会话共用一份数字，不同账号分开存：在一个会话里刷新后，切到其他打开的会话时也会显示新数字，不会多发请求。
- 数字不会自动重新查询，新会话会先显示上次查到的数字。输入 `/plan-usage` 查询时，结果里会写明更新时间。

## 工作原理

插件按下面的顺序取数：

1. **Claude Code 已有的限额数据。** 有就直接用，不发请求。
2. **一条很小的探测请求。** 没有现成数据时，用 Desktop 当前会话的账号，通过 `claude` 程序向 Haiku 发一条“ok”，再从返回的限额事件里读出用量。

只有点“刷新”或输入 `/plan-usage` 才会发探测请求。开会话、发消息、等待回复时都不会发。

### 花费

一次探测实测约 490 个输入 token、4 个输出 token，计入你的套餐。

### 隐私

- 插件会读取 Desktop 传给当前会话的 token，只用来发探测请求和区分账号。token 不会写进文件或命令行参数。
- 探测请求由 `claude` 程序直接发给 Anthropic。插件没有自己的服务器，也不收集数据。
- 保存在本机的只有：最近一次的用量百分比、重置时间、查询时间、用来区分账号的 token 哈希片段，以及用量条是否隐藏。

## 常见问题

**没看到用量条**

先输入 `/plan-usage`。如果提示没有这个命令，说明插件还没加载：完全退出 Desktop 再打开，并新开会话。用 `claude plugin list` 可以确认插件是否已启用。

**显示“没取到最新用量”**

先在 Desktop 里发一条消息，看能不能正常回复。不能的话，通常是 token 过期或网络问题。能正常回复但仍取不到，可能是 Desktop 用的是 API key，或者 Claude Code 更新后改了限额事件的格式，欢迎提 issue。

**数字和我预期的不一样**

插件查的是 Desktop 当前会话的账号。终端里的 `claude` 如果用的是另一个账号，那边 `/usage` 的数字就会不同。

**支持 Windows 或 Linux 吗**

没有测试过。探测脚本是 Shell 脚本，查找 Desktop 自带程序的路径也只写了 macOS 的。

## 更新和卸载

```sh
# 更新
claude plugin marketplace update claude-plan-usage
claude plugin update plan-usage@claude-plan-usage

# 临时关闭 / 重新启用
claude plugin disable plan-usage@claude-plan-usage
claude plugin enable plan-usage@claude-plan-usage

# 卸载
claude plugin uninstall plan-usage@claude-plan-usage
claude plugin marketplace remove claude-plan-usage
```

更新后要重启 Desktop 才会生效。

## 开发

```sh
git clone https://github.com/justinchoi929/claude-plan-usage.git
cd claude-plan-usage
claude plugin validate .
claude plugin test .
```

| 文件 | 内容 |
| --- | --- |
| `hooks/register.tsx` | 插件主体：界面、命令、取数逻辑 |
| `hooks/register.test.tsx` | 测试 |
| `bin/probe.sh` | 探测请求 |
| `types/index.d.ts` | 数据类型 |

不需要编译，也没有第三方依赖。改完代码要发布时，记得提高 `.claude-plugin/plugin.json` 里的版本号，否则已安装的人收不到更新。

测试过的 Claude Code 版本：2.1.355（Desktop 自带）和 2.1.357（命令行）。

## 许可证

[MIT](LICENSE)。这是个人项目，与 Anthropic 没有关联。
