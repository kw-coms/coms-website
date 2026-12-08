// Parent side of the live judge's sandbox.
//
// Visitor-typed code must never run with the site's origin: a same-origin (or Blob) Worker could fetch the
// site's APIs with the visitor's cookies, which would make "paste this code" a self-XSS path. So the code runs
// in <iframe sandbox="allow-scripts" src="/judge-sandbox.html"> (no allow-same-origin: an opaque origin), and
// that page spawns the Workers. The frame is a static file instead of srcdoc because srcdoc frames inherit the
// site CSP (no inline script, no blob workers); /judge-sandbox.html is served with its own CSP, see nginx.frontend.conf.
//
// Wire protocol: after the frame loads, the parent posts one init message that carries a MessageChannel port.
// Everything after that travels over the port, which only the two ends hold, and every message carries the
// nonce chosen here. The parent keeps no window "message" listener at all, so nothing another window posts can
// reach it; a forged or stale message on the port is dropped by the nonce and request-id checks below.

export const SANDBOX_URL = '/judge-sandbox.html'
/** Attribute value of the frame. Never add allow-same-origin: tests/judgeZoneLive.test.mjs fails on it. */
export const SANDBOX_ATTRIBUTE = 'allow-scripts'

/** The sandbox itself failed (no answer, closed, nonsense reply), as opposed to the visitor's code failing. */
export class SandboxError extends Error {
  constructor(message = '격리 실행기가 응답하지 않습니다') { super(message); this.name = 'SandboxError' }
}

/** Longest output, error text and compile message the parent keeps from a reply, whatever the frame sent. */
export const OUT_LIMIT = 2_000_000
export const ERR_LIMIT = 300

export type CompileResult = { ok: true; ms: number } | { ok: false; message: string }
export type RunResult = { k: 'ok'; out: string; ms: number } | { k: 'tle' } | { k: 'ole' } | { k: 'ce'; err: string } | { k: 're'; err: string }

export type JudgeSandbox = {
  compile(code: string): Promise<CompileResult>
  /** Starts a fresh worker and resolves with how long it took to report ready. */
  prepare(): Promise<number>
  run(code: string, stdin: string, limitMs: number): Promise<RunResult>
  dispose(): void
}

type Request =
  | { t: 'compile'; code: string }
  | { t: 'prepare' }
  | { t: 'run'; code: string; stdin: string; limit: number }

type Reply = Record<string, unknown> & { nonce: string; t: string; id?: number }

const ms = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0 }
const text = (value: unknown, limit: number) => (typeof value === 'string' ? value : String(value ?? '')).slice(0, limit)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** True for a message on our port that carries our nonce. Anything else is ignored. */
export function isOwnReply(data: unknown, nonce: string): data is Reply {
  return isRecord(data) && data.nonce === nonce && typeof data.t === 'string'
}

export function newNonce(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('')
}

type Frame = { contentWindow: { postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]): void } | null }

/**
 * Hands the frame its port and waits for `ready`. `backupMs` is how long any one request may take beyond its own
 * limit before the sandbox counts as dead: the request fails with a SandboxError and the client closes. The caller
 * then drops this client and the page puts a fresh frame in for the next submission.
 */
export function connectSandbox(frame: Frame, options: { nonce?: string; readyTimeoutMs?: number; backupMs?: number } = {}): Promise<JudgeSandbox> {
  const nonce = options.nonce ?? newNonce()
  const readyTimeoutMs = options.readyTimeoutMs ?? 5000
  const backupMs = options.backupMs ?? 4000
  return new Promise((resolve, reject) => {
    const win = frame.contentWindow
    if (!win) { reject(new SandboxError('격리 실행기 화면이 없습니다')); return }
    const channel = new MessageChannel()
    const pending = new Map<number, { type: string; settle: (reply: Reply) => void; fail: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
    let nextId = 1
    let ready = false
    let dead = false
    const dispose = () => {
      dead = true
      channel.port1.close()
      pending.forEach((entry) => { clearTimeout(entry.timer); entry.fail(new SandboxError('격리 실행기가 닫혔습니다')) })
      pending.clear()
    }
    const startup = setTimeout(() => { if (!ready) { dispose(); reject(new SandboxError('격리 실행기가 응답하지 않습니다')) } }, readyTimeoutMs)

    channel.port1.onmessage = (event: MessageEvent) => {
      const data: unknown = event.data
      if (!isOwnReply(data, nonce)) return
      if (data.t === 'ready' && !ready) {
        ready = true
        clearTimeout(startup)
        resolve(client)
        return
      }
      if (typeof data.id !== 'number' || !Number.isSafeInteger(data.id)) return
      const entry = pending.get(data.id)
      // Only the reply type this request waits for, with fields of the right type, ends the wait. The timer stays
      // until then, so a malformed reply cannot cancel the time-out.
      if (!entry || data.t !== entry.type || !wellFormed(data)) return
      pending.delete(data.id)
      clearTimeout(entry.timer)
      entry.settle(data)
    }

    const ask = (request: Request, type: Reply['t'], waitMs: number): Promise<Reply> => new Promise<Reply>((settle, fail) => {
      if (dead) { fail(new SandboxError('격리 실행기가 닫혔습니다')); return }
      const id = nextId++
      // A request that runs out of time means the frame is gone or stuck: fail it and close the port and the other timers.
      const timer = setTimeout(() => { fail(new SandboxError()); dispose() }, waitMs)
      pending.set(id, { type, settle, fail, timer })
      channel.port1.postMessage({ ...request, nonce, id })
    })

    const client: JudgeSandbox = {
      async compile(code) {
        const r = await ask({ t: 'compile', code }, 'compiled', backupMs)
        return r.ok === true ? { ok: true, ms: ms(r.ms) } : { ok: false, message: text(r.message ?? '구문 오류', ERR_LIMIT) }
      },
      async prepare() {
        // A slow device may need the whole start-up time to get a worker going.
        const r = await ask({ t: 'prepare' }, 'prepared', Math.max(backupMs, readyTimeoutMs))
        if (r.ok !== true) throw new SandboxError('격리 실행기의 작업자를 시작하지 못했습니다')
        return ms(r.ms)
      },
      async run(code, stdin, limitMs) {
        const r = await ask({ t: 'run', code, stdin, limit: limitMs }, 'result', limitMs + backupMs)
        if (r.k === 'ok') return { k: 'ok', out: text(r.out, OUT_LIMIT), ms: ms(r.ms) }
        if (r.k === 'tle') return { k: 'tle' }
        if (r.k === 'ole') return { k: 'ole' }
        if (r.k === 'ce') return { k: 'ce', err: text(r.err ?? '구문 오류', ERR_LIMIT) }
        return { k: 're', err: text(r.err ?? '실행 오류', ERR_LIMIT) }
      },
      dispose,
    }

    // What a reply of each type must look like before the request accepts it.
    const time = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
    const short = (value: unknown, limit: number) => typeof value === 'string' && value.length <= limit
    const wellFormed = (data: Reply): boolean => {
      if (data.t === 'compiled') return data.ok === true ? time(data.ms) : data.ok === false && short(data.message, ERR_LIMIT)
      if (data.t === 'prepared') return data.ok === true ? time(data.ms) : data.ok === false
      if (data.t !== 'result') return false
      if (data.k === 'ok') return short(data.out, OUT_LIMIT) && time(data.ms)
      if (data.k === 'ce' || data.k === 're') return short(data.err, ERR_LIMIT)
      return data.k === 'tle' || data.k === 'ole'
    }

    win.postMessage({ t: 'coms-judge-init', nonce }, '*', [channel.port2])
  })
}
