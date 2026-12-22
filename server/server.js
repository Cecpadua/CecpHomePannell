const express = require('express')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { controller, ready, exchange } = require('./device')

const tables = { lightgroup: 'lightgroup', light: 'lights', camera: 'cameras', stair: 'stairs' }
const movement = ['name', 'ip', 'cmdUp', 'cmdDown', 'cmdStop']
const fields = {
  lightgroup: ['name'],
  light: ['name', 'ip', 'channel', 'lightgroup_id'],
  camera: movement,
  stair: movement,
}

function createPanel({
  file = path.join(__dirname, 'database/database.db'),
  simulate = true,
  unit = 1,
} = {}) {
  const db = new DatabaseSync(file)
  db.exec(require('node:fs').readFileSync(path.join(__dirname, 'database/schema.sql'), 'utf8'))
  const relay = controller(unit, simulate)
  const app = express()
  const clients = new Set()
  const states = new Map()
  const busy = new Set()
  const moving = new Map()
  async function move(ip, group, action) {
    // Cancel unsent commands when Stop arrives during a connection attempt.
    if (moving.has(ip)) {
      if (action !== 'cmdStop') throw Error('设备忙，请稍后重试')
      moving.get(ip).abort()
    }
    const pending = new AbortController()
    moving.set(ip, pending)
    try {
      const failures = []
      for (const row of group) {
        pending.signal.throwIfAborted()
        try {
          await exchange(ip, Buffer.from(row[action], 'hex'), false, pending.signal)
        } catch (error) {
          failures.push(row.name + ' ' + error.message)
        }
      }
      if (failures.length) throw Error(failures.join('、'))
    } finally {
      if (moving.get(ip) === pending) moving.delete(ip)
    }
  }
  function rows(type) {
    return db
      .prepare('SELECT * FROM ' + tables[type] + ' ORDER BY id')
      .all()
      .map((row) => {
        for (const key of movement.slice(2))
          if (row[key]) row[key] = row[key].replace(/\s/g, '').toUpperCase()
        row.ready = ready(type, row)
        if (type === 'light')
          row.status = row.ready ? (states.get(row.ip)?.[row.channel - 1] ?? null) : null
        return row
      })
  }
  function broadcast() {
    const data = { simulate, unit, total: clients.size }
    for (const type of Object.keys(tables)) data[type] = rows(type)
    for (const client of clients) client.write('data: ' + JSON.stringify(data) + '\n\n')
  }
  app.use(express.json({ limit: '16kb' }))
  app.use('/api', (req, res, next) => {
    if (
      req.headers.origin &&
      (!URL.canParse(req.headers.origin) || new URL(req.headers.origin).host !== req.headers.host)
    )
      return res.sendStatus(403)
    if (req.method !== 'GET' && req.get('X-Panel') !== '1') return res.sendStatus(403)
    next()
  })
  app.get('/api/events', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    })
    clients.add(res)
    const timer = setInterval(() => res.write(': ping\n\n'), 15000)
    res.on('close', () => {
      clearInterval(timer)
      clients.delete(res)
      broadcast()
    })
    broadcast()
  })
  for (const [type, table] of Object.entries(tables)) {
    const route = '/api/' + type
    app.get(route, (req, res) => res.json({ data: rows(type) }))
    function save(req, res) {
      const id = Number(req.params.id || 0)
      const row = {
        ...req.body,
        name: String(req.body.name || '').trim(),
        ip: String(req.body.ip || '').trim(),
      }
      const fail = (error) => res.status(400).json({ error })
      if (req.params.id && !rows(type).some((r) => r.id === id)) return fail('记录不存在')
      if (!row.name || row.name.length > 60) return fail('请输入有效名称')
      if (type === 'light') {
        row.channel = Number(row.channel)
        row.lightgroup_id = Number(row.lightgroup_id) || null
        if (row.lightgroup_id && !rows('lightgroup').some((g) => g.id === row.lightgroup_id))
          return fail('分组不存在')
        if (rows(type).some((r) => r.id !== id && r.channel === row.channel && r.ip === row.ip))
          return fail('此设备的通道已占用')
      }
      for (const key of movement.slice(2))
        row[key] = String(row[key] || '')
          .replace(/\s/g, '')
          .toUpperCase()
      if (!ready(type, row)) return fail('请检查 IPv4 地址、端口、通道或三条不同的十六进制指令')
      const keys = fields[type],
        values = keys.map((k) => row[k])
      if (id)
        db.prepare(
          'UPDATE ' + table + ' SET ' + keys.map((k) => k + '=?').join(',') + ' WHERE id=?',
        ).run(...values, id)
      else
        db.prepare(
          'INSERT INTO ' +
            table +
            ' (' +
            keys.join(',') +
            ') VALUES (' +
            keys.map(() => '?').join(',') +
            ')',
        ).run(...values)
      broadcast()
      res.json({ ok: true })
    }
    app.post(route, save)
    app.put(route + '/:id', save)
    app.delete(route + '/:id', (req, res) => {
      if (type === 'lightgroup' && rows('light').some((l) => l.lightgroup_id === Number(req.params.id)))
        return res.status(409).json({ error: '请先移出分组内的灯光' })
      const result = db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(req.params.id)
      if (!result.changes) return res.status(404).json({ error: '记录不存在' })
      broadcast()
      res.json({ ok: true })
    })
  }
  app.post('/api/control', async (req, res, next) => {
    try {
      const { type, ids, action } = req.body
      const light = type === 'light'
      if (
        !['light', 'camera', 'stair'].includes(type) ||
        !Array.isArray(ids) ||
        !ids.length ||
        !(light ? ['on', 'off', 'read'] : ['cmdUp', 'cmdStop', 'cmdDown']).includes(action)
      )
        return res.status(400).json({ error: '无效操作' })
      const targets = rows(type).filter((r) => ids.includes(r.id) && r.ready)
      if (targets.length !== ids.length) return res.status(409).json({ error: '设备配置有误，请刷新' })
      const errors = []
      await Promise.all(
        [...new Set(targets.map((r) => r.ip))].map(async (ip) => {
          const group = targets.filter((r) => r.ip === ip)
          if (light && busy.has(ip)) return errors.push(ip + ' 正忙，请稍后刷新')
          if (light) busy.add(ip)
          try {
            if (light)
              states.set(
                ip,
                await relay(ip, action === 'read' ? [] : group.map((r) => r.channel), action === 'on'),
              )
            else if (!simulate) await move(ip, group, action)
          } catch (e) {
            if (light) states.delete(ip)
            errors.push(ip + ' ' + e.message)
          } finally {
            if (light) busy.delete(ip)
          }
        }),
      )
      broadcast()
      if (errors.length) return res.status(502).json({ error: errors.join('、') + '，请核实现场状态' })
      res.json({ ok: true })
    } catch (e) {
      next(e)
    }
  })
  app.use(express.static(path.resolve(__dirname, '../cliente/dist')))
  app.use((err, req, res, next) => {
    console.error(err.message)
    res.status(500).json({ error: '请求失败，请检查服务日志' })
  })
  return { app, db }
}
if (require.main === module) {
  const simulate = process.env.LIVE !== '1'
  const host = process.env.HOST || '127.0.0.1',
    port = Number(process.env.PORT || 3001)
  createPanel({
    simulate,
    unit: Number(process.env.MODBUS_UNIT || 1),
    file: process.env.DB_PATH,
  }).app.listen(port, host, () =>
    console.log(simulate ? '模拟模式' : '现场模式', 'http://' + host + ':' + port),
  )
}
module.exports = { createPanel }
