// 生成「尾巴下垂」的右侧/左侧整图，用于补充动画帧
import { readFileSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://127.0.0.1:4602/v1/image-agent'
const TOKEN = 'sat_8KkFDVwO0lNG5C5FSxEkkhlRqO2bNnmb8XiOqqqs'
const PROJECT_ID = 'bae4fa3b-7c17-47c0-b9b3-341633a4a738'
const CANVAS_ID = '0fdcf573-8b2c-44aa-aebd-90317b07c112'
const RELAY_ID = '6454fe2e-5bcf-4a59-a17e-eb81b7807347'
const MODEL_ID = 'caa4ee10-47e3-4a59-9488-491499c757fb'
const DATA_ROOT = 'D:/git/ai-art-tool/ai-art-tool-server/cmd/ai-art-tool-server/data'
const RAW = 'D:/git/ai/xiaomaotan/pet-app/assets/raw'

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
  const res = await fetch(`${BASE}/assets`, { method: 'POST', headers: { Cookie: `iam_user_token=${TOKEN}` }, body: form })
  const json = await res.json()
  if (json.code !== 0) throw new Error(`upload ${name}: ${json.message}`)
  return json.data
}

async function waitJob(jobId) {
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 3000))
    const job = await api(`/jobs/${jobId}`)
    if (job.status === 'succeeded') return job
    if (job.status === 'failed') throw new Error('job failed: ' + job.error)
  }
  throw new Error('job timeout ' + jobId)
}

async function recordFor(jobId) {
  const records = await api(`/records?canvas_id=${CANVAS_ID}&page=1&size=10`)
  return records.items.find(item => item.job_id === jobId)
}

const base = join(RAW, 'idle.png')
const styleRef = '6cd37014-14c7-469f-92bf-9201003fb571'

const jobs = [
  {
    out: 'idle_tail_right_down.png',
    text: '以参考图1为唯一编辑底图：猫的姿态、脸、身体、毛色、光影、构图和白色背景都保持完全一致。只做一处改动：把尾巴改到身体右下方——尾巴贴着身体右侧自然下垂，尾尖朝下、略微偏右，尾巴根部与身体连接自然；身体上方和右上方不要有翘起的尾巴。画面里只能有一条尾巴。',
  },
  {
    out: 'idle_tail_left_down.png',
    text: '以参考图1为唯一编辑底图：猫的姿态、脸、身体、毛色、光影、构图和白色背景都保持完全一致。只做一处改动：把尾巴改到身体左下方——尾巴贴着身体左侧自然下垂，尾尖朝下、略微偏左，尾巴根部与身体连接自然；身体右侧和左上方不要有尾巴。画面里只能有一条尾巴。',
  },
]

const ref = await upload(base, 'base_for_tail.png')

for (const item of jobs) {
  const outFile = join(RAW, item.out)
  if (existsSync(outFile)) { console.log('skip', item.out); continue }
  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: item.text,
      generation_params: { size: '1024x1024' },
      count: 1,
      reference_asset_ids: [ref.id, styleRef],
      idempotency_key: 'xmt-taildown-' + Date.now(),
    }),
  })
  const jobId = job.jobs[0].id
  console.log(item.out, 'job', jobId)
  await waitJob(jobId)
  const record = await recordFor(jobId)
  copyFileSync(join(DATA_ROOT, record.result.object_key), outFile)
  console.log('saved', outFile)
}
