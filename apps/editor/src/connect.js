import { invoke, isTauri } from '@tauri-apps/api/core'
let session
export async function api(op, args = {}) {
  if (!session)
    session = isTauri()
      ? JSON.parse(await invoke('studio_session'))
      : ['localhost', '127.0.0.1'].includes(location.hostname) && JSON.parse(sessionStorage.harbor)
  let response
  try {
    response = await fetch('http://127.0.0.1:' + session.port + '/api', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...args, op }),
    })
  } catch {
    session = null
    throw Error('Cannot reach the local studio. Reopen Harbor Studio to reconnect.')
  }
  const result = await response.json()
  if (!result.ok) {
    if (response.status === 401) session = null
    throw Object.assign(Error(result.message || result.code), result)
  }
  return result
}
