const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { controller, frame, ready } = require('./device')
const { createPanel } = require('./server')

test('RTU read and write fixtures, address and bit boundaries', async () => {
  assert.equal(frame([1, 1, 0, 0, 0, 32]).toString('hex'), '0101000000203dd2')
  assert.equal(frame([1, 5, 0, 0, 255, 0]).toString('hex'), '01050000ff008c3a')
  const requests = []
  const relay = controller(1, false, async (ip, cmd) => {
    requests.push([...cmd.subarray(0, 6)])
    return frame([1, 1, 4, 1, 0, 0, 128])
  })
  const bits = await relay('test', [1, 32], true)
  assert.deepEqual(requests, [
    [1, 5, 0, 0, 255, 0],
    [1, 5, 0, 31, 255, 0],
    [1, 1, 0, 0, 0, 32],
  ])
  assert.equal(bits.filter(Boolean).length, 2)
  await assert.rejects(relay('test', [1], false), /不一致/)
})

test('loopback TCP handles fragmented frames, CRC and echo errors', async (t) => {
  let reply
  const mock = net.createServer((socket) =>
    socket.once('data', () => {
      socket.write(reply.subarray(0, 3))
      setTimeout(() => socket.end(reply.subarray(3)), 10)
    }),
  )
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  t.after(() => mock.close())
  const relay = controller(1, false),
    ip = '127.0.0.1:' + mock.address().port
  reply = frame([1, 1, 4, 0, 0, 0, 128])
  assert.equal((await relay(ip))[31], true)
  reply[8] ^= 1
  await assert.rejects(relay(ip), /校验/)
  reply = frame([1, 5, 0, 1, 255, 0])
  await assert.rejects(relay(ip, [1], true), /不匹配/)
})

test('configuration and simulated controls on isolated SQLite', async (t) => {
  const { app, db } = createPanel({ file: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => {
    server.close()
    db.close()
  })
  async function api(route, body, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
      method,
      headers: { 'X-Panel': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = await response.json()
    assert.equal(response.status, status, JSON.stringify(payload))
    return payload.data
  }
  await api('lightgroup', { name: '舞台' })
  const light = { name: 'L', ip: '192.168.1.1:23', channel: 32, lightgroup_id: 1 }
  await api('light', light)
  await api('light', light, 400)
  await api('light', { ...light, channel: 33 }, 400)
  await api('light', { ...light, ip: '192.168.1.2:23' })
  await api('lightgroup/1', {}, 409, 'DELETE')
  await api('control', { type: 'light', ids: [1, 2], action: 'on' })
  await api('control', { type: 'light', ids: [2], action: 'off' })
  assert.deepEqual(
    (await api('light')).map((l) => l.status),
    [true, false],
  )
  await api('scenes',{name:'讲道',lights:[{id:1,status:true}]})
  await api('control',{type:'light',ids:[1,2],action:'off'})
  await api('control',{sceneId:1})
  assert.deepEqual((await api('light')).map(l=>l.status),[true,false])
  await api('scenes/1',{name:'礼拜',lights:[{id:2,status:false}]},200,'PUT')
  await api('control',{sceneId:1,action:'on'})
  assert.deepEqual((await api('light')).map(l=>l.status),[true,true])
  await api('control',{sceneId:1,action:'off'})
  assert.deepEqual((await api('light')).map(l=>l.status),[true,false])
  await api('control',{sceneId:1,action:'invalid'},400)
  await api('scenes',{name:'重复',lights:[{id:1,status:true},{id:1,status:false}]},400)
  await api('scenes/1',{name:'讲道',lights:[{id:1,status:true}]},200,'PUT')
  await api('light/1',{...light,channel:31},200,'PUT')
  await api('control',{sceneId:1},409)
  await api('scenes/1',{},200,'DELETE')
  await api('control',{sceneId:1},404)
  await api('scenes',{name:''},400)
  await api('light',{name:'unknown',ip:'192.168.1.3:23',channel:1})
  await api('scenes',{name:'未知灯态',lights:[{id:3,status:false}]})
  const motor = { name: 'A', ip: light.ip, cmdUp: 'AA', cmdDown: 'BB', cmdStop: 'CC' }
  assert.equal(ready('stair', { ...motor, ip: 'localhost' }), false)
  for (const type of ['camera', 'stair']) {
    await api(type, { ...motor, cmdUp: 'CC' }, 400)
    await api(type, motor)
    await api(type + '/1', { ...motor, name: 'B' }, 200, 'PUT')
    assert.equal((await api(type))[0].name, 'B')
    for (const action of ['cmdUp', 'cmdDown', 'cmdStop'])
      await api('control', { type, ids: [1], action })
    await api(type + '/1', {}, 200, 'DELETE')
    assert.deepEqual(await api(type), [])
  }
})
