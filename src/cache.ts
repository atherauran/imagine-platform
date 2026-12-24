import type { Item } from './model'
type Snapshot = { cursor: string; rows: Item[] }
// One account per database key. Only read after a successful membership check.
let connection: Promise<IDBDatabase> | undefined
function openCache() {
  return (connection ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('imagine-v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('snapshots')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
export async function cached(key: string): Promise<Snapshot | undefined> {
  try {
    const db = await openCache()
    return await new Promise<Snapshot | undefined>((resolve, reject) => {
      const req = db.transaction('snapshots').objectStore('snapshots').get(key)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return undefined
  }
}
export async function cache(key: string, value?: Snapshot) {
  try {
    const db = await openCache()
    const store = db.transaction('snapshots', 'readwrite').objectStore('snapshots')
    if (value) store.put(value, key)
    else store.delete(key)
  } catch {
    /* Cache is optional in private browsing. */
  }
}
