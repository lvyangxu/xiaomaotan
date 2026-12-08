// 用 ai-art-tool 本地服务批量生成桌宠状态图（固定 Google Vertex AI / gemini-3.1-flash-image）
// 运行：node .research/gen-assets.mjs
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://127.0.0.1:4602/v1/image-agent'
// 开发态服务账号令牌（与 ai-art-tool-page/vite.config.ts 的 DEV_IAM_SAT 相同）
const TOKEN = 'sat_8KkFDVwO0lNG5C5FSxEkkhlRqO2bNnmb8XiOqqqs'
const PROJECT_ID = 'bae4fa3b-7c17-47c0-b9b3-341633a4a738'
const CANVAS_ID = '0fdcf573-8b2c-44aa-aebd-90317b07c112'
const RELAY_ID = '00000000-0000-4000-8000-000000000204'
const MODEL_ID = '817ea3d8-78c4-4fcd-bdcb-9798e49e5106'
const DATA_ROOT = 'D:/git/ai-art-tool/ai-art-tool-server/cmd/ai-art-tool-server/data'
const OUT = 'D:/git/ai/xiaomaotan/pet-app/assets/raw'

const headers = { Cookie: `iam_user_token=${TOKEN}`, 'Content-Type': 'application/json' }

async function api(path, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { ...headers, ...(options.headers || {}) } })
  const json = await res.json()
  if (json.code !== 0) throw new Error(`${path}: ${json.message}`)
  return json.data
}

async function upload(file, name) {
  const form = new FormData()
  form.set('file', new Blob([readFileSync(file)], { type: 'image/png' }), name)
  form.set('project_id', PROJECT_ID)
  const res = await fetch(`${BASE}/assets`, {
    method: 'POST',
    headers: { Cookie: `iam_user_token=${TOKEN}` },
    body: form,
  })
  const json = await res.json()
  if (json.code !== 0) throw new Error(`upload ${name}: ${json.message}`)
  return json.data.id
}

const states = [
  {
    name: 'working',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫端坐着，两只前爪搭在一台打开的小笔记本电脑键盘上，认真盯着屏幕工作，屏幕有一点微弱的光；纯白色背景，不要文字、不要投影、不要其他物体，主体完整居中，边缘干净便于抠图。',
  },
  {
    name: 'waiting',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫端坐着抬起头，歪着脑袋看向前方，眼神期待，像是在等人回应；纯白色背景，不要文字、不要气泡、不要投影，主体完整居中，边缘干净便于抠图。',
  },
  {
    name: 'done',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫开心地眯起眼睛笑，一只前爪抬起来像在打招呼庆祝；纯白色背景，不要文字、不要投影，主体完整居中，边缘干净便于抠图。',
  },
  {
    name: 'sleep',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、Q版插画、白底）：这只猫趴着蜷成一团在睡觉，闭着眼睛，表情放松；纯白色背景，不要文字、不要投影、不要床和被子，主体完整居中，边缘干净便于抠图。',
  },
]

mkdirSync(OUT, { recursive: true })

// 把已生成的 base 图作为画风参考一起上传
const styleRef = await upload('D:/git/ai/xiaomaotan/.research/work/gen1.png', 'style.png')
console.log('style ref', styleRef)

const results = []
for (const state of states) {
  const outFile = join(OUT, `${state.name}.png`)
  if (existsSync(outFile)) { console.log('skip existing', state.name); continue }
  const key = `xmt-${state.name}-${Date.now()}`
  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID,
      project_id: PROJECT_ID,
      relay_id: RELAY_ID,
      model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: state.prompt,
      generation_params: { aspect_ratio: '1:1', quality: '2K' },
      count: 1,
      reference_asset_ids: ['9fc91b23-c766-42db-9005-a0234ad746df', '327f2eae-91ee-46af-bcdc-4c5990f7f519', styleRef],
      idempotency_key: key,
    }),
  })
  const jobId = job.jobs[0].id
  console.log(state.name, 'job', jobId)
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 3000))
    const current = await api(`/jobs/${jobId}`)
    if (current.status === 'succeeded') {
      const records = await api(`/records?canvas_id=${CANVAS_ID}&page=1&size=10`)
      const record = records.items.find(item => item.job_id === jobId)
      if (!record) throw new Error('record missing for ' + jobId)
      const src = join(DATA_ROOT, record.result.object_key)
      copyFileSync(src, outFile)
      console.log('saved', outFile, record.result.width + 'x' + record.result.height)
      results.push({ state: state.name, file: outFile })
      break
    }
    if (current.status === 'failed') throw new Error(`${state.name} failed: ${current.error}`)
    if (i === 59) throw new Error(`${state.name} timeout`)
  }
}

writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(results, null, 2))
console.log('done', results.length)
