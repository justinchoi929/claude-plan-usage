#!/bin/sh
# 发一条极小的 Haiku 请求，输出其中的限额事件。
# 用干净的环境启动：Desktop 注入的 API 凭据会盖过 settings.json 里的订阅 token。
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

set -- "$bin" -p ok --model claude-haiku-5-5 --effort low \
  --system-prompt "Reply with: ok" --tools "" --strict-mcp-config \
  --settings '{"disableAllHooks":true}' --no-session-persistence \
  --output-format stream-json --verbose
for n in HTTPS_PROXY HTTP_PROXY ALL_PROXY NO_PROXY https_proxy http_proxy all_proxy no_proxy NODE_EXTRA_CA_CERTS CLAUDE_CONFIG_DIR; do
  eval "v=\${$n-}"
  [ -z "$v" ] || set -- "$n=$v" "$@"
done
cd "${TMPDIR:-/tmp}" || exit 1
env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" \
  PLAN_USAGE_PROBE=1 CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 "$@" </dev/null 2>/dev/null | grep '"type":"rate_limit_event"'
