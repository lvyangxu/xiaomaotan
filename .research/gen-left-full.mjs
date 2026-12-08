// 生成「尾巴在身体左侧」的整图，用于取左侧尾巴贴回底图
import { readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://127.0.0.1:4602/v1/image-agent'
const TOKEN = 'sat_8KkFDVwO0lNG5C5FSxEkkhlRqO2bNnmb8XiOqqqs'
const PROJECT_ID = 'bae4fa3b-7c17-47c0-b9b3-341633a4a738'
const CANVAS_ID = '0fdcf573-8b2c-44aa-aebd-90317b07c112'
const RELAY_ID = '00000000-0000-4000-8000-000000000204'
const MODEL_ID = '817ea3d8-78c4-4fcd-bdcb-9798e49e5106'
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
  for (let i = 0; i < 80; i++) {
    await new Promise(r => setTimeout(r, 2500))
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

const REF_A = '9fc91b23-c766-42db-9005-a0234ad746df'
const REF_B = '327f2eae-91ee-46af-bcdc-4c5990f7f519'
const STYLE_REF = '6cd37014-14c7-469f-92bf-9201003fb571'

const jobs = [
  {
    out: 'idle_tail_left_full.png',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫端坐着，尾巴从身体左侧伸出、贴着身体左侧向上翘起，画面里只有这一条尾巴，身体右侧没有尾巴；纯白色背景，不要文字、不要投影、不要其他道具，主体完整居中，边缘干净便于抠图。',
  },
  {
    out: 'working_tail_left_full.png',
    prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫端坐着、两只前爪自然放在身前、神情专注，尾巴从身体左侧伸出、贴着身体左侧向上翘起，画面里只有这一条尾巴，身体右侧没有尾巴；纯白色背景，不要笔记本电脑、不要道具、不要文字、不要投影，主体完整居中，边缘干净便于抠图。',
  },
]

mkdirSync(RAW, { recursive: true })

for (const item of jobs) {
  const outFile = join(RAW, item.out)
  if (existsSync(outFile)) { console.log('skip', item.out); continue }
  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: item.prompt,
      generation_params: { aspect_ratio: '1:1', quality: '2K' },
      count: 1,
      reference_asset_ids: [REF_A, REF_B, STYLE_REF],
      idempotency_key: 'xmt-left-full-' + Date.now(),
    }),
  })
  const jobId = job.jobs[0].id
  console.log(item.out, 'job', jobId)
  await waitJob(jobId)
  const record = await recordFor(jobId)
  copyFileSync(join(DATA_ROOT, record.result.object_key), outFile)
  console.log('saved', outFile)
}
