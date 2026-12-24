<script setup>
import { computed, ref, onUnmounted } from 'vue'
import Settings from './Settings.vue'
import Scenes from './Scenes.vue'

const tabs = {
  light: ['灯光', 'lightbulb-outline'],
  stair: ['合唱台', 'stairs'],
  camera: ['相机', 'webcam'],
  settings: ['设置', 'cog-outline'],
}
const page = ref('light'),
  online = ref(false),
  busy = ref(false),
  notice = ref(''),
  failed = ref(false)
const data = ref({ light: [], lightgroup: [], stair: [], camera: [] })
const lights = computed(() =>
  data.value.light
    .filter((l) => l.ready)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true })),
)
const groups = computed(() =>
  [...data.value.lightgroup, { id: null, name: '未分组' }]
    .map((g) => {
      const items = lights.value.filter((l) => l.lightgroup_id === g.id)
      const count = items.filter((l) => l.status === true).length
      const unknown = items.some((l) => l.status === null)
      return { ...g, items, count, unknown }
    })
    .filter((g) => g.items.length),
)
const devices = computed(() => data.value[page.value] || [])
const actions = computed(() =>
  page.value === 'camera' ? ['上升', '停止', '下降'] : ['展开', '停止', '收起'],
)
let timer
function toast(message, error = false) {
  clearTimeout(timer)
  notice.value = message
  failed.value = error
  timer = setTimeout(() => (notice.value = ''), error ? 8000 : 2800)
}
async function request(url, method, body) {
  if (!online.value) throw Error('服务未连接')
  const res = await fetch('/api/' + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Panel': '1' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  })
  if (!res.ok) {
    const message = await res.text()
    let error
    try { error=JSON.parse(message).error } catch {}
    throw Error(error || '请求失败（HTTP '+res.status+'），请核对页面地址与服务代理配置')
  }
}
async function control(items, action, type = page.value) {
  const light = type === 'light'
  if (light) busy.value = true
  try {
    await request('control', 'POST', { type, action, ids: items.map((i) => i.id) })
    if (action !== 'read')
      toast(
        data.value.simulate ? '模拟操作完成' : light ? '已读回灯光状态' : '指令已发送，请确认设备动作',
      )
  } catch (e) {
    toast(e.message, true)
  } finally {
    if (light) busy.value = false
  }
}
function refresh() {
  if (lights.value.length && !busy.value) control(lights.value, 'read', 'light')
}
let stream
function reconnect() {
  stream?.close()
  online.value = false
  const next = new EventSource('/api/events')
  stream = next
  next.onmessage = (e) => {
    if (stream !== next) return
    try {
      const incoming = JSON.parse(e.data)
      if (!Array.isArray(incoming.light)) throw Error('无效状态')
      const first = !online.value
      data.value = incoming
      online.value = true
      if (first) refresh()
    } catch {
      online.value = false
      toast('状态数据异常，请刷新页面或检查服务', true)
    }
  }
  next.onerror = () => {
    if (stream === next) online.value = false
  }
}
function reloadPage() {
  const url = new URL(window.location.href)
  url.searchParams.set('panel_refresh', Date.now().toString())
  window.location.replace(url.href)
}
reconnect()
onUnmounted(() => {
  stream?.close()
  clearTimeout(timer)
})
</script>
<template>
  <header>
    <div class="wrap bar connection-header">
      <strong><i class="mdi mdi-lightbulb-group-outline"></i> CECP <span>智能控制台</span></strong>
      <div class="flex">
        <small v-if="online" class="mode">{{ data.simulate ? '模拟模式' : '现场模式' }}</small>
        <span class="connection"
          ><b :class="{ connected: online }"></b
          >{{ online ? '已连接 · ' + data.total + ' 终端' : '正在重连' }}</span
        >
        <button class="connection-action" @click="reconnect">重连</button>
        <button class="connection-action" @click="reloadPage">刷新页面</button>
      </div>
    </div>
  </header>
  <nav>
    <div class="wrap">
      <button
        v-for="([name, icon], key) in tabs"
        :key="key"
        :class="{ selected: page === key }"
        @click="page = key"
      >
        <i :class="'mdi mdi-' + icon"></i>{{ name }}
      </button>
    </div>
  </nav>
  <main class="wrap">
    <div v-if="!online" class="warning offline-bar">
      <span>控制服务未连接，正在自动重试。显示的数据可能已过期。</span>
      <div class="flex"><button @click="reconnect">立即重连</button><button @click="reloadPage">刷新页面</button></div>
    </div>
    <template v-if="page === 'light'">
      <div class="bar hero">
        <div>
          <h1>
            灯光控制
            <button class="plain" :disabled="!online || busy || !lights.length" @click="refresh">
              <i class="mdi mdi-refresh"></i>{{ busy ? '同步中' : '刷新' }}
            </button>
          </h1>
          <p>
            {{ lights.length }} 盏灯　·　{{ lights.filter((l) => l.status === true).length }} 已开　·　{{
              lights.filter((l) => l.status === null).length
            }}
            未知
          </p>
        </div>
        <div class="flex">
          <button
            v-for="(label, index) in ['全场开启', '全场关闭']"
            :key="label"
            :disabled="!online || busy || !lights.length"
            :class="{ primary: !index }"
            @click="control(lights, index ? 'off' : 'on', 'light', label)"
          >
            <i :class="index ? 'mdi mdi-power' : 'mdi mdi-white-balance-sunny'"></i>{{ label }}
          </button>
        </div>
      </div>
      <Scenes :scenes="data.scenes || []" :disabled="!online || busy" :lights="lights" :request="request" @busy="busy=$event" @toast="toast"/>
      <section v-for="g in groups"  :key="g.id">
        <div class="bar group-heading">
          <h2>
            {{ g.name }} <small>{{ g.unknown ? '状态未知' : g.count + '/' + g.items.length + ' 已开' }}</small>
          </h2>
          <div class="flex">
            <button
              class="switch master"
              :class="{ lit: g.count && !g.unknown, partial: g.count && g.count < g.items.length }"
              role="switch"
              :aria-label="g.name + '总开关'"
              :aria-checked="g.count > 0"
              :disabled="!online || busy || g.unknown"
              @click="control(g.items, g.count ? 'off' : 'on', 'light', g.name + (g.count ? '全关' : '全开'))"
            >
              总开关<span></span>
            </button>
            <button
              v-for="(label, index) in ['全开', '全关']"
              :key="label"
              :disabled="!online || busy"
              @click="control(g.items, index ? 'off' : 'on', 'light', g.name + label)"
            >
              {{ label }}
            </button>
          </div>
        </div>
        <div class="grid">
          <article v-for="l in g.items" :key="l.id" :class="{ lit: l.status }">
            <div class="bar">
              <i class="mdi" :class="l.status ? 'mdi-lightbulb-on' : 'mdi-lightbulb-outline'"></i
              ><small :title="l.ip">CH {{ String(l.channel).padStart(2, '0') }}</small>
            </div>
            <h3>{{ l.name }}</h3>
            <div class="bar" v-if="l.status === null">
              <small>未知</small>
              <div class="flex">
                <button :disabled="busy || !online" @click="control([l], 'on')">开</button
                ><button :disabled="busy || !online" @click="control([l], 'off')">关</button>
              </div>
            </div>
            <button
              v-else
              class="switch"
              role="switch"
              :aria-checked="l.status"
              :aria-label="l.name"
              :disabled="!online || busy"
              @click="control([l], l.status ? 'off' : 'on')"
            >
              {{ l.status ? '已开启' : '已关闭' }}<span></span>
            </button>
          </article>
        </div>
      </section>
      <p v-if="!lights.length">暂无可用灯光，请在设置中绑定通道。</p>
      <button class="plain" v-if="data.light.length > lights.length" @click="page = 'settings'">
        {{ data.light.length - lights.length }} 条灯光记录待配置　→
      </button>
    </template>
    <Settings
      v-else-if="page === 'settings'"
      :data="data"
      :request="request"
      :online="online"
      @toast="toast"
      @reconnect="reconnect"
      @reload="reloadPage"
    />
    <template v-else>
      <h1>{{ tabs[page][0] }}控制</h1>
      <p v-if="!devices.length">暂无设备，请在设置中添加。</p>
      <div class="machines">
        <article
          v-for="d in [
            { id: 0, name: '全部已配置设备', ready: devices.some((r) => r.ready) },
            ...devices,
          ]"
          :key="d.id"
        >
          <i :class="'mdi mdi-' + tabs[page][1]"></i>
          <h2>{{ d.name }}</h2>
          <p>{{ d.ready ? d.ip || '统一控制' : '地址或指令待配置' }}</p>
          <div class="flex">
            <button
              v-for="(key, i) in ['cmdUp', 'cmdStop', 'cmdDown']"
              :key="key"
              :class="{ stop: i === 1 }"
              :disabled="!online || !d.ready"
              @click="
                control(
                  d.id ? [d] : devices.filter((r) => r.ready),
                  key,
                  page,
                  d.id ? '' : '全部' + actions[i],
                )
              "
            >
              {{ actions[i] }}
            </button>
          </div>
        </article>
      </div>
    </template>
  </main>
  <button v-if="notice" role="alert" class="toast" :class="{ error: failed }" @click="notice = ''">
    {{ notice }}　×
  </button>
</template>
