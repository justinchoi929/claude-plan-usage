# plan-usage

[中文](README.md)

Shows your subscription's **5-hour** and **weekly** usage above the prompt box in the Code tab of Claude Desktop.

![Illustration of the usage bar above the prompt box: a 5-hour usage bar, a weekly usage bar, a refresh button and a close button](assets/preview.svg)

*Illustration. The plugin's interface text is in Chinese.*

## Who it's for

Use it if the Code tab in your Claude Desktop shows only the current session's context usage and not your plan limits, which can happen when Desktop runs with third-party inference. If your Desktop already has its own plan usage ring, you don't need this.

The plugin does nothing in terminal sessions, where Claude Code has its own `/usage`.

## Install

You need macOS, the Claude Code CLI, and Claude Desktop using a **subscription** token (it starts with `sk-ant-oat`). API keys are billed by usage and have no plan limits to show.

```sh
claude plugin install plan-usage --marketplace justinchoi929/claude-plan-usage
```

Quit Claude Desktop completely (Cmd+Q), open it again and start a new Code session. Type `/plan-usage` once to load the first numbers.

## Use

| Action | Result |
| --- | --- |
| Type `/plan-usage` | Checks your usage, prints it in the chat, and shows the bar again if it was hidden |
| Click 刷新 (Refresh) | Checks your usage |
| Click ✕ | Hides the bar, in your other sessions and new ones too |

The bars turn yellow at 70% and red at 90%. Reset times use your computer's time zone and are left out in very narrow windows. Sessions on the same account share the same numbers, and each account has its own: refresh in one, and your other open sessions show the new numbers when you switch to them, without sending more requests. The plugin doesn't check again by itself: a new session first shows the last ones, and `/plan-usage` prints when they were checked.

## How it works

1. If Claude Code already has your rate-limit data, the plugin uses it and sends nothing.
2. If not, it runs `claude` with the account of the current Desktop session to send a very small Haiku request, then reads your usage from the rate-limit event that comes back.

It sends that request only when you click Refresh or type `/plan-usage`. One check measured about 490 input tokens and 4 output tokens, which count toward your plan.

The plugin reads the token Desktop gives the current session, only to send that request to Anthropic and to tell accounts apart. It never writes the token to a file or a command line, has no server of its own, and collects nothing. It keeps the last usage numbers, their reset and check times, part of a hash of the token, and whether the bar is hidden, all on your computer.

## Troubleshooting

- **No bar:** type `/plan-usage`. If the command doesn't exist, restart Desktop, start a new session, and check `claude plugin list`.
- **没取到最新用量 (Couldn't get the latest usage):** send a message in Desktop. If that fails, check your token and network. API keys have no plan limits to show.
- **Unexpected numbers:** the plugin checks the account of the current Desktop session, which may differ from the one your terminal `claude` uses.
- **Windows and Linux:** not tested.

## Update or uninstall

```sh
claude plugin marketplace update claude-plan-usage
claude plugin update plan-usage@claude-plan-usage

claude plugin uninstall plan-usage@claude-plan-usage
claude plugin marketplace remove claude-plan-usage
```

Restart Desktop after an update.

## License

[MIT](LICENSE). This is a personal project and isn't affiliated with Anthropic.
