<script setup>
import { ref, computed, onUnmounted } from 'vue'
import crc16modbus from 'crc/calculators/crc16modbus'
const props = defineProps(['data', 'request', 'online'])
const emit = defineEmits(['toast','reconnect','reload'])
const names = { light: '灯光', lightgroup: '分组', stair: '合唱台', camera: '相机', system: '本机' }
const type = ref('light'),
  form = ref({}),
  dialog = ref(),
  error = ref(''),
  saving = ref(false)
const hex = ref('01 01 00 00 00 20')
const output = computed(() => {
  const raw = hex.value.replace(/\s/g, '')
  if (!/^(?:[\da-f]{2}){1,254}$/i.test(raw)) return ''
  const bytes = raw.match(/../g).map((s) => parseInt(s, 16))
  const crc = crc16modbus(Uint8Array.from(bytes))
  return [...bytes, crc & 255, crc >> 8]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join(' ')
    .toUpperCase()
})
async function copy() {
  try {
    await navigator.clipboard.writeText(output.value)
    emit('toast', '已复制')
  } catch {
    emit('toast', '请长按结果手动复制', true)
  }
}
function edit(row) {
  form.value = row
    ? { ...row }
    : {
        ip: type.value === 'light' ? props.data.light.find((l) => l.ready)?.ip : '',
        lightgroup_id: null,
      }
  error.value = ''
  dialog.value.showModal()
}
async function change(row, remove = false) {
  saving.value = true
  try {
    await props.request(
      type.value + (row.id ? '/' + row.id : ''),
      remove ? 'DELETE' : row.id ? 'PUT' : 'POST',
      row,
    )
    dialog.value.close()
    emit('toast', remove ? '已删除' : '已保存')
  } catch (e) {
    if (remove) emit('toast', e.message, true)
    else error.value = e.message
  } finally {
    saving.value = false
  }
}
let eruda
onUnmounted(() => eruda?.destroy())
async function debug() {
  if (eruda) {
    eruda.destroy()
    eruda = null
  } else {
    eruda = (await import('eruda')).default
    eruda.init()
  }
}
</script>
<template>
  <h1>设置</h1>
  <div class="flex filters">
    <button
      v-for="(name, key) in names"
      :key="key"
      :class="{ primary: key === type }"
      @click="type = key"
    >
      {{ name }}
    </button>
  </div>
  <article v-if="type === 'system'">
    <h2>连接与页面</h2>
    <p>{{ online ? '控制服务已连接' : '控制服务未连接，正在自动重试' }}</p>
    <div class="flex filters"><button @click="emit('reconnect')">重连服务</button><button @click="emit('reload')">刷新页面</button></div>
    <h2>关于本机</h2>
    <p>CECP 智能控制台 · 1.2.4　/　Modbus 站号 {{ data.unit }}</p>
    <button @click="debug">切换调试工具</button>
    <h2>Modbus CRC 计算器</h2>
    <label>十六进制指令（不含 CRC）<input v-model="hex" /></label>
    <label
      >完整指令<input readonly :value="output || '请输入完整字节'" @focus="$event.target.select()"
    /></label>
    <button @click="copy" :disabled="!output">复制结果</button>
  </article>
  <template v-else>
    <div class="bar">
      <h2>{{ names[type] }}管理</h2>
      <button class="primary" :disabled="!online" @click="edit()">＋ 添加{{ names[type] }}</button>
    </div>
    <p v-if="data.simulate">模拟模式下，设置更改仍会保存到当前数据库。</p>
    <div class="bar row" v-for="r in data[type]" :key="r.id">
      <div>
        <strong>{{ r.name }}</strong> <small v-if="!r.ready" class="warning">待配置</small>
        <p v-if="type === 'light'">
          {{ data.lightgroup.find((g) => g.id === r.lightgroup_id)?.name || '未分组' }} · CH
          {{ r.channel || '—' }}
        </p>
        <small>{{ r.ip }}</small>
      </div>
      <div class="flex">
        <button :disabled="!online || saving" @click="edit(r)">编辑</button
        ><button class="danger" :disabled="!online || saving" @click="change(r, true)">删除</button>
      </div>
    </div>
    <dialog ref="dialog" @cancel="saving && $event.preventDefault()">
      <form @submit.prevent="change(form)">
        <h2>{{ form.id ? '编辑' : '添加' }}{{ names[type] }}</h2>
        <label>名称<input required maxlength="60" v-model.trim="form.name" /></label>
        <label v-if="type !== 'lightgroup'"
          >IPv4 地址和端口<input required placeholder="192.168.1.100:23" v-model.trim="form.ip"
        /></label>
        <template v-if="type === 'light'">
          <label
            >通道（1–32）<input type="number" min="1" max="32" required v-model.number="form.channel"
          /></label>
          <label
            >分组<select v-model="form.lightgroup_id">
              <option :value="null">未分组</option>
              <option v-for="g in data.lightgroup" :key="g.id" :value="g.id">{{ g.name }}</option>
            </select></label
          >
        </template>
        <template v-else-if="type !== 'lightgroup'">
          <label v-for="(key, i) in ['cmdUp', 'cmdStop', 'cmdDown']" :key="key"
            >{{
              (type === 'camera' ? ['上升', '停止', '下降'] : ['展开', '停止', '收起'])[i]
            }}指令（HEX）<input required v-model="form[key]"
          /></label>
        </template>
        <p role="alert" class="warning" v-if="error">{{ error }}</p>
        <div class="flex">
          <button type="button" :disabled="saving" @click="dialog.close()">取消</button
          ><button class="primary" :disabled="!online || saving">保存</button>
        </div>
      </form>
    </dialog>
  </template>
</template>
