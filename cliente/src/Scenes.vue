<script setup>
import {ref,computed} from 'vue'
const props=defineProps(['scenes','lights','disabled','request'])
const emit=defineEmits(['busy','toast'])
const dialog=ref(),name=ref(''),id=ref(null),selected=ref({}),saving=ref(false),error=ref('')
const entries=computed(()=>Object.entries(selected.value).filter(([,v])=>v!==null).map(([id,status])=>({id:Number(id),status})))
function edit(scene){
 id.value=scene?.id??null;name.value=scene?.name??'';error.value=''
 selected.value=Object.fromEntries(props.lights.map(l=>[l.id,scene?.lights.find(s=>s.id===l.id)?.status??null]))
 dialog.value.showModal()
}
async function run(path,method,body,message){
 saving.value=true;emit('busy',true);error.value=''
 try{await props.request(path,method,body);emit('toast',message);return true}
 catch(e){error.value=e.message;emit('toast',e.message,true);return false}
 finally{saving.value=false;emit('busy',false)}
}
async function save(){
 if(await run('scenes'+(id.value?'/'+id.value:''),id.value?'PUT':'POST',{name:name.value,lights:entries.value},'场景已保存'))dialog.value.close()
}
function apply(scene,action){
 const label={preset:'应用预设',on:'组内全开',off:'组内全关'}[action]
 if(confirm(label+'「'+scene.name+'」？仅操作场景中的 '+scene.lights.length+' 盏灯。'))
 run('control','POST',{sceneId:scene.id,action},'场景已执行')
}
function remove(scene){
 if(confirm('删除场景「'+scene.name+'」？'))run('scenes/'+scene.id,'DELETE',{},'场景已删除')
}
</script>
<template>
<section>
 <div class="bar"><h2>场景模式</h2><button class="primary" :disabled="disabled||saving||!lights.length" @click="edit()">＋ 新建场景</button></div>
 <p>选择场景里的灯，保存每盏灯的开关状态。</p>
 <div class="grid scene-grid">
  <article v-for="scene in scenes" :key="scene.id">
   <h3>{{scene.name}}</h3>
   <p>{{scene.lights.length}} 盏灯 · 预设开启 {{scene.lights.filter(l=>l.status).length}} 盏</p>
   <div class="scene-actions">
    <button class="primary scene-preset" :disabled="disabled||saving" @click="apply(scene,'preset')">应用预设</button>
    <button :disabled="disabled||saving" @click="apply(scene,'on')">组内全开</button>
    <button :disabled="disabled||saving" @click="apply(scene,'off')">组内全关</button>
   </div>
   <div class="scene-actions"><button :disabled="disabled||saving" @click="edit(scene)">编辑</button><button :disabled="disabled||saving" @click="remove(scene)">删除</button></div>
  </article>
 </div>
 <dialog ref="dialog" @cancel="saving && $event.preventDefault()">
  <form @submit.prevent="save">
   <h2>{{id?'编辑场景':'新建场景'}}</h2>
   <label>场景名称<input v-model.trim="name" aria-label="场景名称" maxlength="60" required placeholder="例如：礼拜、讲道、清洁"></label>
   <p>未加入的灯保持原状。保存配置不会操作灯光。</p>
   <div class="selection">
    <label v-for="l in lights" :key="l.id" class="scene-row">
     <span>{{l.name}} <small>CH {{l.channel}}</small></span>
     <select v-model="selected[l.id]" :aria-label="l.name+'预设'">
      <option :value="null">不加入</option><option :value="true">开启</option><option :value="false">关闭</option>
     </select>
    </label>
   </div>
   <p>{{entries.length}} 盏灯已加入</p><p v-if="error" role="alert" class="warning">{{error}}</p>
   <div class="flex"><button type="button" :disabled="saving" @click="dialog.close()">取消</button><button class="primary" :disabled="disabled||saving||!entries.length||!name">保存场景</button></div>
  </form>
 </dialog>
</section>
</template>
<style scoped>
.scene-grid{grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr))}
.scene-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
.scene-actions button{width:100%;min-width:0;min-height:44px;white-space:normal;overflow-wrap:anywhere;padding:10px 12px}
.scene-preset{grid-column:1/-1}
.selection{max-height:48vh;overflow:auto}
.scene-row{display:flex;align-items:center;gap:12px;justify-content:space-between}
.scene-row select{width:110px;flex-shrink:0}
dialog{max-height:90vh;overflow:auto;width:min(560px,95%)}
</style>
