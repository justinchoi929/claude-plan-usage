import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import type { Limit, Snapshot } from '../types'

const NAMES: Record<string, string> = { five_hour: '5 小时', seven_day: '每周' }

const snapshot = atom({ plugin: 'plan-usage', key: 'snapshot' } as const, null, {
  shape: 'snapshot-1',
})
const isLoading = atom({ plugin: 'plan-usage', key: 'isLoading' } as const, false)
const hasFailed = atom({ plugin: 'plan-usage', key: 'hasFailed' } as const, false)
const isHidden = atom({ plugin: 'plan-usage', key: 'isHidden' } as const, false)

const fromEngine = (list: readonly SessionRateLimit[]): Limit[] =>
  list
    .filter(one => one.kind in NAMES && one.resetsAt !== undefined)
    .map(one => ({
      kind: one.kind,
      percent: one.percentUsed,
      resetsAt: Date.parse(one.resetsAt ?? ''),
    }))

const fromProbe = (stdout: string): Limit[] => {
  for (const line of stdout.split('\n').reverse()) {
    try {
      const windows = JSON.parse(line).rate_limit_info?.unifiedWindows ?? {}
      const limits = Object.keys(NAMES)
        .filter(kind => typeof windows[kind]?.utilization === 'number')
        .map(kind => ({
          kind,
          percent: Math.round(windows[kind].utilization * 1000) / 10,
          resetsAt: windows[kind].resetsAt * 1000,
        }))
      if (limits.length > 0) return limits
    } catch {
      // 不是 JSON 的行跳过
    }
  }
  return []
}

/** Desktop 交给当前会话的凭据。不看 CLAUDE_CODE_OAUTH_TOKEN：它可能来自命令行的配置，是另一个账号。 */
const hostToken = ($: EngineInterface) => $.env.get('ANTHROPIC_AUTH_TOKEN')

/**
 * 当前账号在 store 里的键。Desktop 可以换账号，数字要分开存，免得串。
 * 只用 token 的哈希前几位区分，不存 token 本身。
 */
const storeKey = async ($: EngineInterface) => {
  const token = await hostToken($)
  if (!token) return 'latest'
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  const hex = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `latest-${hex.slice(0, 12)}`
}

const save = async ($: EngineInterface, limits: Limit[]) => {
  const key = await storeKey($)
  const next: Snapshot = { key, at: await $.clock.now(), limits }
  await $.store.set(key, next)
  await update($, snapshot, () => next)
  await update($, hasFailed, () => false)
}

/** 只在终端里的会话（CLI）：那里有自带的 /usage，插件什么都不做。 */
const isCli = async ($: EngineInterface) => {
  const surfaces = await $.session.surfaces()
  return surfaces.length > 0 && surfaces.every(one => one === 'terminal')
}

/** 隐藏或恢复用量条；记在 store 里，新会话也照此显示。 */
const setHidden = async ($: EngineInterface, value: boolean) => {
  await $.store.set('isHidden', value)
  await update($, isHidden, () => value)
}

/**
 * 从所有会话共用的 store 同步：别的会话刷新、隐藏或恢复过，切到这里时就跟着变。
 * 只读本机文件，不发请求；没有变化就不写状态，免得白白重画。
 */
const sync = async ($: EngineInterface) => {
  const hidden = (await $.store.get('isHidden')) === true
  if (hidden !== (await read($, isHidden))) await update($, isHidden, () => hidden)

  const key = await storeKey($)
  const latest = (await $.store.get(key)) as Snapshot | undefined
  const held = await read($, snapshot)
  // 换了账号，手上的数字就作废
  const mine = held?.key === key ? held : null
  if (mine !== held || (latest !== undefined && (mine === null || latest.at > mine.at))) {
    await update($, snapshot, () => latest ?? null)
    await update($, hasFailed, () => false)
  }
}

/** 取最新用量，只由 /plan-usage 和“刷新”按钮调用。引擎有数据就直接用，没有才发探测请求。 */
const refresh = async ($: EngineInterface) => {
  if ((await $.env.get('PLAN_USAGE_PROBE')) !== undefined) return
  if (await isCli($)) return
  const own = fromEngine((await $.session.usage()).rateLimits)
  if (own.length > 0) return save($, own)

  // 不是订阅 token（比如 API key）就没有套餐用量可查，也不退回命令行的账号
  const token = await hostToken($)
  if (!token?.startsWith('sk-ant-oat')) {
    await update($, hasFailed, () => true)
    return
  }

  // 正在查的时候再点，不重复发
  if (await read($, isLoading)) return
  await update($, isLoading, () => true)
  try {
    const env = await $.process.hookEnv()
    const { stdout } = await $.process.run([`${env.CLAUDE_PLUGIN_ROOT}/bin/probe.sh`], {
      stdin: `${token}\n`,
      timeoutMs: 45_000,
    })
    const limits = fromProbe(stdout)
    if (limits.length > 0) await save($, limits)
    else await update($, hasFailed, () => true)
  } catch {
    await update($, hasFailed, () => true)
  } finally {
    await update($, isLoading, () => false)
  }
}

const two = (n: number) => String(n).padStart(2, '0')
const clockText = (ms: number, now: number) => {
  const d = new Date(ms)
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`
  return d.toDateString() === new Date(now).toDateString()
    ? time
    : `${two(d.getMonth() + 1)}-${two(d.getDate())} ${time}`
}
const describe = (limit: Limit, now: number) =>
  limit.resetsAt <= now
    ? { percent: 0, reset: '已重置' }
    : { percent: limit.percent, reset: `${clockText(limit.resetsAt, now)} 重置` }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    if (e.surface === 'terminal' || (await isCli($))) return started
    await $.command.register({ name: 'plan-usage', description: '刷新套餐的 5 小时和每周用量，并恢复显示用量条' })
    await sync($)
    return started
  })

  // Desktop 切走会话时发 detach，切回来时发 attach：趁这时读一下别的会话留下的数字
  on('session.attach', async ($, e, next) => {
    if (e.surface === 'desktop') await sync($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    const limits = fromEngine(e.rateLimits)
    if (limits.length > 0 && !(await isCli($))) await save($, limits)
    return next(e)
  })

  on('command.run', { command: 'plan-usage' }, async $ => {
    await setHidden($, false)
    await refresh($)
    const held = await read($, snapshot)
    if (held === null) return { text: '没取到套餐用量。' }
    const now = await $.clock.now()
    const lines = held.limits.map(one => {
      const { percent, reset } = describe(one, now)
      return `${NAMES[one.kind]}：${Math.round(percent)}% · ${reset}`
    })
    return { text: [...lines, `更新于 ${clockText(held.at, now)}`].join('\n') }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.hasSurvey) return next(e)
    if (await read($, isHidden)) return next(e)
    const held = await read($, snapshot)
    const loading = await read($, isLoading)
    const failed = await read($, hasFailed)
    if (held === null && !loading && !failed) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    // 保证只占一行：窗口变窄时长条先缩短，再窄就省掉重置时间
    const hasRoom = e.props.bodyColumns >= 64

    return (
      <Box width="100%" gap="md" alignItems="center" justifyContent="space-between">
        <Box gap="md" alignItems="center" flexShrink={1} minWidth={0}>
          {(held?.limits ?? []).map(one => {
            const { percent, reset } = describe(one, now)
            const fill = Math.min(100, Math.max(0, Math.round(percent)))
            const color = percent >= 90 ? 'error' : percent >= 70 ? 'warning' : 'success'
            return (
              <Box gap="sm" alignItems="center" flexShrink={1} minWidth={0}>
                <Box flexShrink={0}>
                  <Text>{NAMES[one.kind]}</Text>
                </Box>
                <Box width={12} minWidth={3} height={0.3} flexShrink={1} backgroundColor="promptBorder">
                  <Box width={`${fill}%`} height={0.3} backgroundColor={color} />
                </Box>
                <Box flexShrink={0}>
                  <Text dimColor>{hasRoom ? `${Math.round(percent)}% · ${reset}` : `${Math.round(percent)}%`}</Text>
                </Box>
              </Box>
            )
          })}
          {failed && <Text color="warning">没取到最新用量</Text>}
        </Box>
        {/* ✕ 不用 role="dismiss"：Desktop 会把它单独贴到最右边，和“刷新”之间留出空档 */}
        <Box gap="xs" alignItems="center" flexShrink={0}>
          <Button key="refresh" label={loading ? '刷新中' : '刷新'} onPress={() => refresh($)} />
          <Button key="hide" label="✕" onPress={() => setHidden($, true)} />
        </Box>
      </Box>
    )
  })
}
