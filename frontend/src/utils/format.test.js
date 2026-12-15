import { formatDuration, startOfLocalDay, toLocalIso } from './format'

describe('toLocalIso', () => {
  it('writes local wall-clock time with the local UTC offset', () => {
    const d = new Date(2026, 11, 15, 0, 0, 0) // local midnight
    const iso = toLocalIso(d)
    expect(iso).toMatch(/^2026-12-15T00:00:00[+-]\d\d:\d\d$/)
    expect(new Date(iso).getTime()).toBe(d.getTime()) // same instant
  })
})

describe('startOfLocalDay', () => {
  it('returns local midnight, shifted by days', () => {
    const d = startOfLocalDay(new Date(2026, 11, 15, 17, 45), -1)
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 14, 0, 0])
  })
})

describe('formatDuration', () => {
  it.each([
    [45, '45 s'],
    [600, '10 min'],
    [3600, '1 h'],
    [3900, '1 h 5 min'],
    [90000, '1 d 1 h'],
    [172800, '2 d'],
  ])('%i s -> %s', (s, out) => expect(formatDuration(s)).toBe(out))
})
