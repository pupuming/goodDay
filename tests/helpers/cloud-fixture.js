const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')

function setup(security = { msgSecCheck: async () => ({ errCode: 0, result: { suggest: 'pass' } }), imgSecCheck: async () => ({ errCode: 0 }) }, env = {}) {
  const tables = new Map()
  let transactions = Promise.resolve()
  const db = {
    serverDate: () => Date.now(),
    command: {
      set: value => ({ replaceValue: value }),
      in: ids => new Set(ids),
      lte: value => actual => actual <= value,
      exists: expected => actual => (actual !== undefined) === expected,
      all: ids => ({ all: new Set(ids) })
    },
    collection(name) {
      if (!tables.has(name)) tables.set(name, new Map())
      const table = tables.get(name)
      return {
        doc(id) {
          return {
            get: async () => ({ data: structuredClone(table.get(id)) }),
            set: async ({ data }) => table.set(id, { ...data, _id: id }),
            update: async ({ data }) => {
              if (!table.has(id)) return { stats: { updated: 0 } }
              const fields = { ...data }
              for (const [key, value] of Object.entries(fields)) {
                if (value && Object.hasOwn(value, 'replaceValue')) fields[key] = value.replaceValue
                else if (key === 'customCoverCrop' && table.get(id)[key] === null && value) {
                  throw Error('Cannot update nested fields of a null crop')
                }
              }
              table.set(id, { ...table.get(id), ...fields })
              return { stats: { updated: 1 } }
            },
            remove: async () => table.delete(id)
          }
        },
        where(filter) {
          const values = [...table.values()].filter(row => Object.entries(filter).every(([k, v]) =>
            v instanceof Set ? v.has(row[k]) : v?.all instanceof Set ? [...v.all].every(value => row[k]?.includes(value)) : typeof v === 'function' ? v(row[k]) : row[k] === v))
          return {
            field: fields => ({ limit: size => ({ get: async () => ({ data: values.slice(0, size).map(row =>
              Object.fromEntries(Object.keys(fields).map(k => [k, row[k]]))) }) }) }),
            orderBy: () => ({ skip: offset => ({ limit: size => ({
              get: async () => ({ data: structuredClone(values.slice(offset, offset + size)) })
            }) }) })
          }
        }
      }
    },
    async createCollection(name) {
      if (tables.has(name)) throw new Error('collection already exists')
      tables.set(name, new Map())
      return { errMsg: 'createCollection:ok' }
    },
    // Simulate committed transactions in order, including competition for the last seat.
    runTransaction(fn) {
      const next = transactions.then(() => fn(db))
      transactions = next.catch(() => {})
      return next
    }
  }
  const api = {}
  const identity = new (require('node:async_hooks').AsyncLocalStorage)()
  let now = Date.now()
  class TestDate extends Date {
    static now() { return now }
  }
  const sdk = {
    init() {}, openapi: { security, wxacode: { getUnlimited: async () => ({ buffer: Buffer.from('png') }) } },
    database: () => db,
    getWXContext: () => ({ APPID: 'wx3010a5fbe5e2a213', OPENID: identity.getStore() })
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../../cloudfunctions/shiguangData'), 'utf8'), {
    exports: api, require: name => name === 'crypto' ? crypto : name.startsWith('./') ? require('../../cloudfunctions/shiguangData/' + name.slice(2)) : sdk, console, Buffer, Date: TestDate, process: { env }, setTimeout
  })
  const call = async (user, action, ...args) => {
    const id = crypto.createHash('sha256').update('wx3010a5fbe5e2a213:' + user).digest('hex')
    if (user && !tables.get('users')?.has(id)) await db.collection('users').doc(id).set({ data: {} })
    return identity.run(user, () => api.main({ action, args }))
  }
  call.advance = ms => { now += ms }
  call.tables = tables
  call.cleanup = async () => {
    return api.main({ Type: 'Timer', TriggerName: 'shiguangCleanup' })
  }
  return call
}

module.exports = { setup }
