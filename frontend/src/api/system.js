import axios from 'axios'

// Probes live at the backend root, outside /api/v1, so they use plain axios.
export async function fetchReadiness() {
  const res = await axios.get('/ready', { timeout: 5000, validateStatus: () => true })
  return { httpStatus: res.status, ...res.data }
}
