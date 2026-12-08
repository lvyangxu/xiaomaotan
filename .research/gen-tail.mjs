// 生成「无笔记本」的 working 姿态，并用局部重绘生成尾巴左右摆动帧
// 运行：node .research/gen-tail.mjs
import { readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const BASE = 'http://127.0.0.1:4602/v1/image-agent'
const TOKEN = 'sat_8KkFDVwO0lNG5C5FSxEkkhlRqO2bNnmb8XiOqqqs'
const PROJECT_ID = 'bae4fa3b-7c17-47c0-b9b3-341633a4a738'
const CANVAS_ID = '0fdcf573-8b2c-44aa-aebd-90317b07c112'
const RELAY_ID = '00000000-0000-4000-8000-000000000204'
const MODEL_ID = '817ea3d8-78c4-4fcd-bdcb-9798e49e5106'
const DATA_ROOT = 'D:/git/ai-art-tool/ai-art-tool-server/cmd/ai-art-tool-server/data'
const RAW = 'D:/git/ai/xiaomaotan/pet-app/assets/raw'
const TMP = 'D:/git/ai/xiaomaotan/.research/work/tail'
const PY = 'C:/Users/admin/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe'

const headers = { Cookie: `iam_user_token=${TOKEN}`, 'Content-Type': 'application/json' }

async function api(path, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { ...headers, ...(options.headers || {}) } })
  const json = await res.json()
  if (json.code !== 0) throw new Error(`${path}: ${json.message}`)
  return json.data
}

async function upload(file, name, mime = 'image/png') {
  const form = new FormData()
  form.set('file', new Blob([readFileSync(file)], { type: mime }), name)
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

function download(record, out) {
  copyFileSync(join(DATA_ROOT, record.result.object_key), out)
}

function cropAndUpload(sourceFile) {
  const out = join(TMP, 'crop_' + Date.now() + '.png')
  execFileSync(PY, [join('D:/git/ai/xiaomaotan/.research', 'crop.py'), sourceFile, out])
  return out
}

mkdirSync(TMP, { recursive: true })

const STYLE_REF = '6cd37014-14c7-469f-92bf-9201003fb571'
const REF_A = '9fc91b23-c766-42db-9005-a0234ad746df'
const REF_B = '327f2eae-91ee-46af-bcdc-4c5990f7f519'

// 1) 无笔记本的 working 姿态
const workingClean = join(RAW, 'working_clean.png')
if (!existsSync(workingClean)) {
  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: '沿用参考图1的角色与画风（同一只灰白双色长毛猫、扁脸、粉鼻、绿色眼睛、Q版插画、白底）：这只猫端坐着，两只前爪自然放在身前，神情专注认真，像是在工作；画面里不要出现笔记本电脑、不要任何道具、不要文字、不要投影，纯白色背景，主体完整居中，边缘干净便于抠图。',
      generation_params: { aspect_ratio: '1:1', quality: '2K' },
      count: 1,
      reference_asset_ids: [REF_A, REF_B, STYLE_REF],
      idempotency_key: 'xmt-working-clean-' + Date.now(),
    }),
  })
  const jobId = job.jobs[0].id
  console.log('working_clean job', jobId)
  await waitJob(jobId)
  download(await recordFor(jobId), workingClean)
  console.log('saved working_clean.png')
}

// 2) 尾巴左右摆动帧
const TAIL_CROP = { x: 1280, y: 544, width: 768, height: 1024 }
const TAIL_REGION = { x: 1500, y: 920, width: 520, height: 640 }

const states = [
  {
    name: 'idle',
    file: join(RAW, 'idle.png'),
    assetId: '1b1345fc-7614-4889-a980-48fe875db3cf',
    objectKey: 'image-agent/175/generation/fff23cb8-d193-4298-8fdb-d3188f99d307/0.png',
  },
  {
    name: 'working',
    file: workingClean,
    assetId: null,
    objectKey: null,
  },
]

const variants = [
  { key: 'hl', text: '把画面里的猫尾巴改成向身体左侧（画面左）贴过去、尾尖朝左下方的姿态，尾巴根部与身体连接自然。' },
  { key: 'hr', text: '把画面里的猫尾巴改成向画面右侧外翘起、尾尖朝右上方伸展的姿态，尾巴根部与身体连接自然。' },
]

const INSTRUCTION = '第一张参考图是原图的一块局部裁切，不是一幅完整的独立画面：这里只裁了需要修改的区域以及它周围的一圈原图内容。需要修改的区域位于画面中部，宽约占这张裁切图的 68%、高约占 84%。请只重绘这块区域内的内容：该区域的具体改法按用户描述执行，用户没说明时按画面整体风格重绘并与周边自然连续。裁切图的其他部分仍是原图的真实内容，必须原样保留：主体轮廓、构图、透视、光影、色调、材质、文字与细节都不得改动，不要重新构图、不要更换机位、不要把画面补全或撑满成另一个场景、不要添加裁切框外才有的内容。输出画面的尺寸、比例与构图必须与第一张参考图完全一致。'

for (const state of states) {
  if (!state.assetId) {
    const asset = await upload(state.file, state.name + '_clean.png')
    state.assetId = asset.id
    state.objectKey = asset.object_key
  }
  const cropFile = cropAndUpload(state.file)
  const cropAsset = await upload(cropFile, state.name + '_crop.png')
  for (const variant of variants) {
    const outFile = join(RAW, `${state.name}_tail_${variant.key}.png`)
    if (existsSync(outFile)) { console.log('skip', outFile); continue }
    const job = await api('/jobs', {
      method: 'POST',
      body: JSON.stringify({
        canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
        kind: 'generate',
        supplement_prompt: variant.text,
        generation_params: { aspect_ratio: 'original', quality: '2K' },
        count: 1,
        reference_asset_ids: [cropAsset.id],
        idempotency_key: `xmt-tail-${state.name}-${variant.key}-${Date.now()}`,
        local_repaint: {
          source_asset_id: state.assetId,
          source_object_key: state.objectKey,
          crop_asset_id: cropAsset.id,
          source_width: 2048,
          source_height: 2048,
          crop: TAIL_CROP,
          region: TAIL_REGION,
          crop_width: TAIL_CROP.width,
          crop_height: TAIL_CROP.height,
          blend: 8,
          instruction: INSTRUCTION,
        },
      }),
    })
    const jobId = job.jobs[0].id
    console.log(state.name, variant.key, 'job', jobId)
    await waitJob(jobId)
    download(await recordFor(jobId), outFile)
    console.log('saved', outFile)
  }
}
console.log('all done')
