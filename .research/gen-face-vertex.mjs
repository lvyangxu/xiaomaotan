// 用 Google Vertex / gemini-3.1-flash-image 重做「橘色眼睛 + 长胡须」，并加大融合，
// 消除上一版在脸颊留下的拼接边。
import { readFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs'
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
const TMP = 'D:/git/ai/xiaomaotan/.research/work/vertexface'
const PHOTO = 'D:/git/ai/xiaomaotan/.research/work/eyes/reference-cat.jpg'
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

// 头部：包含眼睛与两侧胡须；blend 调大让边缘融进毛里
const CROP = { x: 520, y: 360, width: 1024, height: 1024 }
const REGION = { x: 540, y: 380, width: 990, height: 990 }
const BLEND = 70

const INSTRUCTION =
  '第一张参考图是原图的一块局部裁切，不是一幅完整的独立画面：这里只裁了需要修改的区域以及它周围的一圈原图内容。' +
  '需要修改的区域位于画面中部，宽约占这张裁切图的 97%、高约占 97%。' +
  '请只重绘这块区域内的内容：该区域的具体改法按用户描述执行，用户没说明时按画面整体风格重绘并与周边自然连续。' +
  '裁切图的其他部分仍是原图的真实内容，必须原样保留：主体轮廓、构图、透视、光影、色调、材质、文字与细节都不得改动，' +
  '不要重新构图、不要更换机位、不要把画面补全或撑满成另一个场景、不要添加裁切框外才有的内容。' +
  '输出画面的尺寸、比例与构图必须与第一张参考图完全一致。'

const TEXT =
  '参考图2是这只猫的真实照片，请做两处改动：\n' +
  '1）眼睛：把两只眼睛从绿色改成照片里那种温暖明亮的琥珀橘色（橘黄金色），保留原有高光、瞳孔形状、眼神方向和眼睛轮廓，大小位置不变；\n' +
  '2）胡须：把胡须改成照片里那种细长、根根分明、向左右两侧张开并略微下垂的白色长胡须，左右各五六根，长度明显超出脸颊轮廓；胡须根部自然连进脸颊的毛里。\n' +
  '除了眼睛颜色和胡须之外，脸型、毛色、鼻子、耳朵和背景都保持原样。注意边缘要与原图的毛发自然融合，不要出现矩形接缝。'

const sources = ['idle', 'working_clean', 'waiting', 'done']

mkdirSync(TMP, { recursive: true })
const photoAsset = await upload(PHOTO, 'reference-cat.jpg', 'image/jpeg')

for (const name of sources) {
  const sourceFile = join(RAW, name + '.png')
  if (!existsSync(sourceFile)) { console.log('skip', name); continue }
  const outFile = join(RAW, `${name}_amber2.png`)
  if (existsSync(outFile)) { console.log('skip existing', outFile); continue }

  const asset = await upload(sourceFile, `${name}_src.png`)
  const cropFile = join(TMP, `${name}_crop.png`)
  execFileSync(PY, [join('D:/git/ai/xiaomaotan/.research', 'crop_face.py'), sourceFile, cropFile])
  const cropAsset = await upload(cropFile, `${name}_crop.png`)

  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: TEXT,
      generation_params: { aspect_ratio: 'original', quality: '2K' },
      count: 1,
      reference_asset_ids: [cropAsset.id, photoAsset.id],
      idempotency_key: `xmt-vface-${name}-${Date.now()}`,
      local_repaint: {
        source_asset_id: asset.id,
        source_object_key: asset.object_key,
        crop_asset_id: cropAsset.id,
        source_width: 2048,
        source_height: 2048,
        crop: CROP,
        region: REGION,
        crop_width: CROP.width,
        crop_height: CROP.height,
        blend: BLEND,
        instruction: INSTRUCTION,
      },
    }),
  })
  const jobId = job.jobs[0].id
  console.log(name, 'job', jobId)
  await waitJob(jobId)
  copyFileSync(join(DATA_ROOT, (await recordFor(jobId)).result.object_key), outFile)
  console.log('saved', outFile)
}
console.log('done')
