// 用 XGAPI（gpt）/ gpt-image-2.5 做「尾巴换到左侧」的局部重绘
// 运行：node .research/gen-left-gpt.mjs [idle|working]
import { readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const BASE = 'http://127.0.0.1:4602/v1/image-agent'
const TOKEN = 'sat_8KkFDVwO0lNG5C5FSxEkkhlRqO2bNnmb8XiOqqqs'
const PROJECT_ID = 'bae4fa3b-7c17-47c0-b9b3-341633a4a738'
const CANVAS_ID = '0fdcf573-8b2c-44aa-aebd-90317b07c112'
const RELAY_ID = '6454fe2e-5bcf-4a59-a17e-eb81b7807347'
const MODEL_ID = 'caa4ee10-47e3-4a59-9488-491499c757fb'
const DATA_ROOT = 'D:/git/ai-art-tool/ai-art-tool-server/cmd/ai-art-tool-server/data'
const RAW = 'D:/git/ai/xiaomaotan/pet-app/assets/raw'
const TMP = 'D:/git/ai/xiaomaotan/.research/work/gpt'
const PY = 'C:/Users/admin/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe'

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

const CROP = { x: 1000, y: 512, width: 1024, height: 1536 }
const REGION = { x: 1040, y: 830, width: 960, height: 820 }

const source = process.argv[2] === 'working'
  ? { name: 'working', file: join(RAW, 'working_clean.png'), assetId: null }
  : { name: 'idle', file: join(RAW, 'idle.png'), assetId: '1b1345fc-7614-4889-a980-48fe875db3cf', objectKey: 'image-agent/175/generation/fff23cb8-d193-4298-8fdb-d3188f99d307/0.png' }

const INSTRUCTION = '第一张参考图是原图的一块局部裁切，不是一幅完整的独立画面：这里只裁了需要修改的区域以及它周围的一圈原图内容。需要修改的区域位于画面中部偏下，宽约占这张裁切图的 94%、高约占 53%。请只重绘这块区域内的内容：该区域的具体改法按用户描述执行，用户没说明时按画面整体风格重绘并与周边自然连续。裁切图的其他部分仍是原图的真实内容，必须原样保留：主体轮廓、构图、透视、光影、色调、材质、文字与细节都不得改动，不要重新构图、不要更换机位、不要把画面补全或撑满成另一个场景、不要添加裁切框外才有的内容。输出画面的尺寸、比例与构图必须与第一张参考图完全一致。'

const TEXT = '把猫的尾巴换到身体左侧：让尾巴从身体左下侧伸出、贴着身体左边向上翘起，尾巴根部与身体自然连接；原来身体右侧的尾巴必须完全去掉，右侧恢复成干净的白色背景，不要留任何尾巴残影。除此之外猫的头、脸、身体、爪子、毛色与光照都保持原样。'

mkdirSync(TMP, { recursive: true })

const outFile = join(RAW, `${source.name}_tail_left_gpt.png`)
if (existsSync(outFile)) { console.log('skip', outFile); process.exit(0) }

if (!source.assetId) {
  const asset = await upload(source.file, source.name + '_clean.png')
  source.assetId = asset.id
  source.objectKey = asset.object_key
}
const cropFile = join(TMP, source.name + '_crop.png')
execFileSync(PY, [join('D:/git/ai/xiaomaotan/.research', 'crop_gpt.py'), source.file, cropFile])
const cropAsset = await upload(cropFile, source.name + '_crop.png')

const job = await api('/jobs', {
  method: 'POST',
  body: JSON.stringify({
    canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
    kind: 'generate',
    supplement_prompt: TEXT,
    generation_params: { size: '1024x1536' },
    count: 1,
    reference_asset_ids: [cropAsset.id],
    idempotency_key: `xmt-left-gpt-${source.name}-${Date.now()}`,
    local_repaint: {
      source_asset_id: source.assetId,
      source_object_key: source.objectKey,
      crop_asset_id: cropAsset.id,
      source_width: 2048,
      source_height: 2048,
      crop: CROP,
      region: REGION,
      crop_width: CROP.width,
      crop_height: CROP.height,
      blend: 10,
      instruction: INSTRUCTION,
    },
  }),
})
const jobId = job.jobs[0].id
console.log(source.name, 'job', jobId)
await waitJob(jobId)
const record = await recordFor(jobId)
copyFileSync(join(DATA_ROOT, record.result.object_key), outFile)
console.log('saved', outFile, record.result.width + 'x' + record.result.height)
