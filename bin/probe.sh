#!/bin/sh
# 用 Desktop 当前会话的订阅 token 发一条极小的 Haiku 请求，输出其中的限额事件。
# token 从标准输入读：Claude Code 启动子进程时会从环境变量里去掉它。
IFS= read -r token
[ -n "$token" ] || { echo "没有收到 token" >&2; exit 1; }

bin=
for c in "$CLAUDE_CODE_EXECPATH" "$(command -v claude 2>/dev/null)"; do
  if [ -n "$c" ] && [ -x "$c" ]; then bin=$c; break; fi
done
if [ -z "$bin" ]; then
  for d in "$HOME/Library/Application Support/Claude-3p/claude-code" "$HOME/Library/Application Support/Claude/claude-code"; do
    v=$(/bin/ls -t "$d" 2>/dev/null | head -1)
    [ -n "$v" ] || continue
    for c in "$d/$v"/*/claude.app/Contents/MacOS/claude "$d/$v"/claude.app/Contents/MacOS/claude; do
      if [ -x "$c" ]; then bin=$c; break 2; fi
    done
  done
fi
[ -n "$bin" ] || { echo "找不到 claude 程序" >&2; exit 127; }

# 只留需要的变量，再把 token 作为订阅 token 交给 claude。
# 用 export 而不写进命令行，免得在进程列表里露出来。
for n in $(env | sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p'); do
  case $n in
    HOME|USER|PATH|TMPDIR|CLAUDE_CONFIG_DIR|NODE_EXTRA_CA_CERTS) ;;
    HTTPS_PROXY|HTTP_PROXY|ALL_PROXY|NO_PROXY|https_proxy|http_proxy|all_proxy|no_proxy) ;;
    UID|EUID|PPID|SHELLOPTS|BASHOPTS) ;; # 只读，unset 会让脚本退出
    *) unset "$n" ;;
  esac
done
export CLAUDE_CODE_OAUTH_TOKEN="$token" PLAN_USAGE_PROBE=1 CLAUDE_CODE_DISABLE_CLAUDE_MDS=1

cd "${TMPDIR:-/tmp}" || exit 1
# --setting-sources ""：settings.json 里的 token 会盖过环境变量，所以不读它
"$bin" -p ok --model claude-haiku-5-5 --effort low \
  --system-prompt "Reply with: ok" --tools "" --strict-mcp-config \
  --setting-sources "" --settings '{"disableAllHooks":true}' --no-session-persistence \
  --output-format stream-json --verbose </dev/null 2>/dev/null | grep '"type":"rate_limit_event"'
