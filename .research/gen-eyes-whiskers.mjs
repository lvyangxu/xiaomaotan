// 用局部重绘把猫眼睛改成琥珀橘色、把胡须做长做明显（参照用户提供的实拍照片）
// 运行：node .research/gen-eyes-whiskers.mjs
import { readFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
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
const TMP = 'D:/git/ai/xiaomaotan/.research/work/eyes'
const REF_PHOTO = join(TMP, 'reference-cat.jpg')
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

// 头部（含眼睛与胡须）的裁切框与重绘选区，原图坐标
const HEAD_CROP = { x: 560, y: 380, width: 960, height: 960 }
const HEAD_REGION = { x: 600, y: 420, width: 880, height: 880 }

const INSTRUCTION =
  '第一张参考图是原图的一块局部裁切，不是一幅完整的独立画面：这里只裁了需要修改的区域以及它周围的一圈原图内容。' +
  '需要修改的区域位于画面中部，宽约占这张裁切图的 92%、高约占 92%。' +
  '请只重绘这块区域内的内容：该区域的具体改法按用户描述执行，用户没说明时按画面整体风格重绘并与周边自然连续。' +
  '裁切图的其他部分仍是原图的真实内容，必须原样保留：主体轮廓、构图、透视、光影、色调、材质、文字与细节都不得改动，' +
  '不要重新构图、不要更换机位、不要把画面补全或撑满成另一个场景、不要添加裁切框外才有的内容。' +
  '输出画面的尺寸、比例与构图必须与第一张参考图完全一致。'

const TASKS = [
  {
    key: 'eyes-whiskers',
    text:
      '参考图2是这只猫的真实照片，请同时做两处改动：\n' +
      '1）眼睛颜色：把猫的两只眼睛从绿色改成照片里那种温暖明亮的琥珀橘色（橘黄金色），保留原有的高光、瞳孔形状、眼神方向和眼睛轮廓，眼睛大小与位置不变；\n' +
      '2）胡须：把猫的胡须改成照片里那种明显、细长、向左右两侧张开并略微下垂的白色长胡须，左右各一组，粗细与数量接近照片，根部自然连在脸颊上。\n' +
      '除了眼睛颜色和胡须之外，脸上的毛、鼻子、头型、耳朵和背景都保持原样，不要改变脸型，不要添加多余的胡须。',
  },
]

mkdirSync(TMP, { recursive: true })
if (!existsSync(REF_PHOTO)) {
  console.error('missing reference photo:', REF_PHOTO)
  process.exit(1)
}

const photoAsset = await upload(REF_PHOTO, 'reference-cat.jpg', 'image/jpeg')
console.log('photo asset', photoAsset.id)

const sources = ['idle', 'working_clean', 'waiting', 'done']

for (const source of sources) {
  const sourceFile = join(RAW, source + '.png')
  if (!existsSync(sourceFile)) {
    console.log('skip missing', source)
    continue
  }
  for (const task of TASKS) {
    const outFile = join(RAW, `${source}_${task.key}.png`)
    if (existsSync(outFile)) {
      console.log('skip existing', outFile)
      continue
    }
    const asset = await upload(sourceFile, `${source}_src.png`)
    const cropFile = join(TMP, `${source}_head_crop.png`)
    execFileSync(PY, [join('D:/git/ai/xiaomaotan/.research', 'crop_head.py'), sourceFile, cropFile])
    const cropAsset = await upload(cropFile, `${source}_head_crop.png`)

    const job = await api('/jobs', {
      method: 'POST',
      body: JSON.stringify({
        canvas_id: CANVAS_ID,
        project_id: PROJECT_ID,
        relay_id: RELAY_ID,
        model_id: MODEL_ID,
        kind: 'generate',
        supplement_prompt: task.text,
        generation_params: { size: '2048x2048' },
        count: 1,
        reference_asset_ids: [cropAsset.id, photoAsset.id],
        idempotency_key: `xmt-${source}-${task.key}-${Date.now()}`,
        local_repaint: {
          source_asset_id: asset.id,
          source_object_key: asset.object_key,
          crop_asset_id: cropAsset.id,
          source_width: 2048,
          source_height: 2048,
          crop: HEAD_CROP,
          region: HEAD_REGION,
          crop_width: HEAD_CROP.width,
          crop_height: HEAD_CROP.height,
          blend: 12,
          instruction: INSTRUCTION,
        },
      }),
    })
    const jobId = job.jobs[0].id
    console.log(source, task.key, 'job', jobId)
    await waitJob(jobId)
    const record = await recordFor(jobId)
    copyFileSync(join(DATA_ROOT, record.result.object_key), outFile)
    console.log('saved', outFile, record.result.width + 'x' + record.result.height)
  }
}
console.log('done')
