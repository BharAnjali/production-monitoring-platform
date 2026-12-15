import axios from 'axios'
import { attachSessionRefresh } from './client'

/** An axios instance whose "server" is a function we control. */
function makeClient(handler) {
  const instance = axios.create({ adapter: async (config) => handler(config) })
  const refresh = vi.fn()
  const onExpired = vi.fn()
  attachSessionRefresh(instance, { refresh, onExpired })
  return { instance, refresh, onExpired }
}
const ok = (config, data = 'ok') => ({ data, status: 200, statusText: 'OK', headers: {}, config })
const unauthorized = (config) => {
  const err = new axios.AxiosError('401', 'ERR_BAD_REQUEST', config, null, {
    status: 401, data: {}, headers: {}, config, statusText: 'Unauthorized',
  })
  return Promise.reject(err)
}

describe('attachSessionRefresh', () => {
  it('refreshes once on 401 and replays the request', async () => {
    let calls = 0
    const { instance, refresh } = makeClient((c) => (calls++ === 0 ? unauthorized(c) : ok(c)))
    refresh.mockResolvedValue({})
    await expect(instance.get('/services')).resolves.toMatchObject({ data: 'ok' })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('shares one refresh between concurrent 401s', async () => {
    const seen = new Set()
    const { instance, refresh } = makeClient((c) => {
      if (!seen.has(c.url)) {
        seen.add(c.url)
        return unauthorized(c)
      }
      return ok(c)
    })
    let release
    refresh.mockReturnValue(new Promise((r) => (release = r)))
    const pending = Promise.all([instance.get('/a'), instance.get('/b'), instance.get('/c')])
    await new Promise((r) => setTimeout(r, 0))
    release({})
    await pending
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('signals session expiry when the replay is still unauthorized', async () => {
    const { instance, refresh, onExpired } = makeClient((c) => unauthorized(c))
    refresh.mockRejectedValue(new Error('refresh failed'))
    await expect(instance.get('/x')).rejects.toBeTruthy()
    expect(onExpired).toHaveBeenCalledTimes(1)
  })

  it('never tries to refresh for auth endpoints (no loops)', async () => {
    const { instance, refresh } = makeClient((c) => unauthorized(c))
    await expect(instance.post('/auth/login', {})).rejects.toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('passes non-401 errors straight through', async () => {
    const { instance, refresh } = makeClient((c) =>
      Promise.reject(new axios.AxiosError('500', 'ERR', c, null, { status: 500, data: {}, headers: {}, config: c })),
    )
    await expect(instance.get('/x')).rejects.toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })
})
