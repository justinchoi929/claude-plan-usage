import { expect, mock, test } from 'claude-code/testing'

const NOW = Date.UTC(2026, 11, 23, 6, 0, 0)
const BAND = {
  plugin: 'plan-usage',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
const EVENT = JSON.stringify({
  type: 'rate_limit_event',
  rate_limit_info: {
    unifiedWindows: {
      five_hour: { utilization: 0.18, resetsAt: NOW / 1000 + 3600 },
      seven_day: { utilization: 0.93, resetsAt: NOW / 1000 + 400000 },
    },
  },
})

const TOKEN = 'sk-ant-oat-test'

const world = (on: any, options: { native?: any[]; stdout?: string; env?: Record<string, string>; surface?: string; store?: Record<string, any> }) => {
  const seen = { runs: 0, stdin: '', stored: { ...options.store } as Record<string, any>, clock: mock.clock(on, { now: NOW }) }
  on('store.get', (_: any, e: any) => ({ value: seen.stored[e.key] }))
  on('store.set', (_: any, e: any) => {
    seen.stored[e.key] = e.value
    return { value: undefined }
  })
  mock.env(on, { ANTHROPIC_AUTH_TOKEN: TOKEN, ...options.env })
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: options.native ?? [] } }))
  on('session.surfaces', () => ({ value: [options.surface ?? 'desktop'] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/mod' } }))
  on('process.run', (_: any, e: any) => {
    seen.runs += 1
    seen.stdin = e.init?.stdin ?? e.stdin ?? ''
    return { value: { exitCode: 0, stdout: options.stdout ?? '', stderr: '' } }
  })
  on('command.run', () => ({}))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return seen
}
const run = ($: any) => $.command.run({ command: 'plan-usage', args: '' })

test('引擎有限额时直接用，不发探测', async ($, on) => {
  const seen = world(on, { native: [{ kind: 'five_hour', percentUsed: 42, resetsAt: new Date(NOW + 3600_000).toISOString() }] })
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /42%/ })).toBeDefined()
  expect(seen.runs).toBe(0)
  await ui.unmount()
})

test('引擎没有限额时，每次 /plan-usage 或点刷新各探测一次', async ($, on) => {
  const seen = world(on, { stdout: EVENT })
  await run($)
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /93%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /更新于/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /重置/ })).toBeDefined()
  expect(seen.runs).toBe(2)
  await ui.press({ key: 'refresh' })
  expect(seen.runs).toBe(3)
  await ui.unmount()
})

test('探测进程自己不会再探测', async ($, on) => {
  const seen = world(on, { stdout: EVENT, env: { PLAN_USAGE_PROBE: '1' } })
  await run($)
  expect(seen.runs).toBe(0)
})

test('探测失败时说明没取到', async ($, on) => {
  world(on, { stdout: '' })
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /没取到/ })).toBeDefined()
  await ui.unmount()
})

test('终端里不画', async ($, on) => {
  world(on, { stdout: EVENT })
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('按 ✕ 隐藏，输入 /plan-usage 恢复', async ($, on) => {
  world(on, { stdout: EVENT })
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'hide' })
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeUndefined()
  await run($)
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeDefined()
  await ui.unmount()
})

test('隐藏会带到新会话', async ($, on) => {
  world(on, { stdout: EVENT })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'plan-usage' } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await run($)
  await ui.press({ key: 'hide' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeUndefined()
  await ui.unmount()
})

for (const [surface, commands] of [['terminal', 0], ['desktop', 1]] as const) {
  test(`${surface}：开会话、发消息、隔很久再发，都不发请求；注册 ${commands} 个命令`, async ($, on) => {
    const seen = world(on, { stdout: EVENT, surface })
    let registered = 0
    on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
    on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
    on('command.register', () => {
      registered += 1
      return { value: { command: 'plan-usage' } }
    })
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await $.prompt.submit({ text: 'hi' } as any)
    await seen.clock.advance(3600_000)
    await $.prompt.submit({ text: 'hi' } as any)
    await seen.clock.advance(1000)
    expect(registered).toBe(commands)
    expect(seen.runs).toBe(0)
  })
}

test('新会话直接显示上次的数字，不发请求', async ($, on) => {
  const latest = { key: 'latest', at: NOW, limits: [{ kind: 'five_hour', percent: 33, resetsAt: NOW + 3600_000 }] }
  const seen = world(on, { env: { ANTHROPIC_AUTH_TOKEN: '' }, store: { latest } })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'plan-usage' } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /33%/ })).toBeDefined()
  expect(seen.runs).toBe(0)
  await ui.unmount()
})

test('窄窗口只留长条和百分比', async ($, on) => {
  world(on, { stdout: EVENT })
  await run($)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 50 }, surface: 'desktop' } as any)
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /重置/ })).toBeUndefined()
  await ui.unmount()
})

test('切回会话时跟上别的会话的刷新、隐藏和恢复，不发请求', async ($, on) => {
  const other = (percent: number, at: number) => ({ key: 'latest', at, limits: [{ kind: 'five_hour', percent, resetsAt: NOW + 3600_000 }] })
  const seen = world(on, { env: { ANTHROPIC_AUTH_TOKEN: '' }, store: { latest: other(33, NOW) } })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.attach', (_: any, e: any) => ({ clientId: e.clientId }))
  on('command.register', () => ({ value: { command: 'plan-usage' } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  const switchBack = () => $.session.attach({ surface: 'desktop', clientId: 'desktop:1' })
  expect(await shows(/33%/)).toBe(true)

  // 别的会话写进共用的 store
  seen.stored.latest = other(55, NOW + 1000)
  expect(await shows(/33%/)).toBe(true)
  await switchBack()
  expect(await shows(/55%/)).toBe(true)

  seen.stored.isHidden = true
  await switchBack()
  expect(await shows(/55%/)).toBe(false)

  seen.stored.isHidden = false
  await switchBack()
  expect(await shows(/55%/)).toBe(true)
  expect(seen.runs).toBe(0)
  await ui.unmount()
})

test('不同账号的数字分开存，不串，也不把 token 写进 store', async ($, on) => {
  const old = { key: 'latest', at: NOW, limits: [{ kind: 'five_hour', percent: 77, resetsAt: NOW + 3600_000 }] }
  const seen = world(on, { stdout: EVENT, store: { latest: old, 'latest-other': { ...old, key: 'latest-other' } } })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'plan-usage' } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /77%/ })).toBeUndefined()
  await run($)
  expect(await ui.find({ type: 'Text', text: /18%/ })).toBeDefined()
  expect(seen.stdin.trim()).toBe(TOKEN)
  expect(seen.stored.latest).toEqual(old)
  expect(Object.keys(seen.stored).filter(key => /^latest-[0-9a-f]{12}$/.test(key)).length).toBe(1)
  expect(JSON.stringify(seen.stored).includes(TOKEN)).toBe(false)
  await ui.unmount()
})

test('Desktop 用的不是订阅 token 时不发请求，也不退回命令行的账号', async ($, on) => {
  const seen = world(on, { stdout: EVENT, env: { ANTHROPIC_AUTH_TOKEN: 'sk-ant-api-test', CLAUDE_CODE_OAUTH_TOKEN: TOKEN } })
  await run($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /没取到/ })).toBeDefined()
  expect(seen.runs).toBe(0)
  await ui.unmount()
})
