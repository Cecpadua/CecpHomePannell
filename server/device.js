const net = require('node:net')

function endpoint(ip) {
  const [host, port, ...rest] = String(ip).split(':')
  return !rest.length && net.isIPv4(host) && /^\d{1,5}$/.test(port) && +port > 0 && +port <= 65535
}

function frame(bytes) {
  let crc = 65535
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xa001 : 0)
  }
  return Buffer.from([...bytes, crc & 255, crc >>> 8])
}

// RTU over a transparent TCP bridge. A TCP chunk may contain only part of a frame.
function exchange(ip, command, relay = true, signal) {
  return new Promise((resolve, reject) => {
    const [host, port] = ip.split(':')
    const socket = net.createConnection({ host, port: +port, signal })
    let data = Buffer.alloc(0)
    const timer = setTimeout(() => finish('设备超时'), 2500)
    function finish(error) {
      clearTimeout(timer)
      socket.destroy()
      if (error) reject(new Error(error))
      else resolve(data)
    }
    socket.on('error', (err) => finish(err.code || '连接失败'))
    socket.on('close', () => finish('设备未完整响应'))
    socket.on('connect', () =>
      socket.write(command, (err) => {
        if (err) finish('发送失败')
        else if (!relay) finish()
      }),
    )
    if (!relay) return
    socket.on('data', (chunk) => {
      data = Buffer.concat([data, chunk])
      const length = data[1] & 128 ? 5 : command[1] === 1 ? 9 : 8
      if (data.length < length) return
      if (data.length !== length || !frame(data.subarray(0, -2)).equals(data))
        return finish('帧校验失败')
      if (data[0] !== command[0] || data[1] !== command[1]) return finish('设备地址或功能码异常')
      if (command[1] === 1 ? data[2] !== 4 : !command.equals(data)) return finish('设备回执不匹配')
      finish()
    })
  })
}

function controller(unit, simulate, send = exchange) {
  if (!Number.isInteger(unit) || unit < 1 || unit > 247) throw Error('MODBUS_UNIT 应为 1–247')
  const memory = new Map()
  async function operate(ip, channels, on) {
    let bits = memory.get(ip) || 0
    for (const channel of channels) {
      const index = channel - 1
      if (simulate) bits = on ? bits | (1 << index) : bits & ~(1 << index)
      else await send(ip, frame([unit, 5, 0, index, on ? 255 : 0, 0]))
    }
    if (simulate) memory.set(ip, bits)
    else bits = (await send(ip, frame([unit, 1, 0, 0, 0, 32]))).readUInt32LE(3)
    const state = Array.from({ length: 32 }, (_, i) => Boolean(bits & (1 << i)))
    if (channels.some((c) => state[c - 1] !== on)) throw Error('读回状态不一致')
    return state
  }
  return (ip, channels = [], on) => operate(ip, channels, on)
}

function ready(type, row) {
  if (type === 'lightgroup') return true
  if (!endpoint(row.ip)) return false
  if (type === 'light') return Number.isInteger(row.channel) && row.channel >= 1 && row.channel <= 32
  const commands = [row.cmdUp, row.cmdDown, row.cmdStop]
  return (
    new Set(commands).size === 3 && commands.every((cmd) => /^(?:[0-9A-F]{2}){1,256}$/i.test(cmd || ''))
  )
}

module.exports = { controller, frame, exchange, ready }
