// 只强化胡须：在已改好橘色眼睛的底图上，把两侧胡须做得更长更明显
// 运行：node .research/gen-whiskers-strong.mjs
import { readFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs'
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
const TMP = 'D:/git/ai/xiaomaotan/.research/work/whiskers'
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

// 脸颊 + 胡须区域（避开眼睛和鼻子）：左右两侧都在框内
const CROP = { x: 520, y: 620, width: 1024, height: 700 }
const REGION = { x: 540, y: 640, width: 990, height: 660 }

const INSTRUCTION =
  '第一张参考图是原图的一块局部裁切，不是一幅完整的独立画面：这里只裁了需要修改的区域以及它周围的一圈原图内容。' +
  '需要修改的区域位于画面中部，宽约占这张裁切图的 97%、高约占 94%。' +
  '请只重绘这块区域内的内容：该区域的具体改法按用户描述执行，用户没说明时按画面整体风格重绘并与周边自然连续。' +
  '裁切图的其他部分仍是原图的真实内容，必须原样保留：主体轮廓、构图、透视、光影、色调、材质、文字与细节都不得改动，' +
  '不要重新构图、不要更换机位、不要把画面补全或撑满成另一个场景、不要添加裁切框外才有的内容。' +
  '输出画面的尺寸、比例与构图必须与第一张参考图完全一致。'

const TEXT =
  '参考图2是这只猫的真实照片。请只改胡须：把猫两边脸颊上的胡须画成照片里那种细长、根根分明、明显向外张开并略微下垂的白色长胡须，' +
  '左右各五六根，长度延伸到画面两侧、明显超出脸颊轮廓，最下面几根略微朝下。' +
  '胡须根部自然连在脸颊的毛里，不要做成对称的图案。除此之外眼睛、鼻子、嘴、脸型、毛色和背景都完全保持原样，不要改动。'

mkdirSync(TMP, { recursive: true })
const photoAsset = await upload(PHOTO, 'reference-cat.jpg', 'image/jpeg')

const sources = ['idle_eyes-whiskers', 'working_clean_eyes-whiskers', 'waiting_eyes-whiskers', 'done_eyes-whiskers']

for (const source of sources) {
  const sourceFile = join(RAW, source + '.png')
  if (!existsSync(sourceFile)) { console.log('skip', source); continue }
  const outFile = join(RAW, source.replace('_eyes-whiskers', '_amber.png'))
  if (existsSync(outFile)) { console.log('skip existing', outFile); continue }

  const asset = await upload(sourceFile, `${source}_src.png`)
  const cropFile = join(TMP, `${source}_crop.png`)
  execFileSync(PY, [join('D:/git/ai/xiaomaotan/.research', 'crop_whiskers.py'), sourceFile, cropFile])
  const cropAsset = await upload(cropFile, `${source}_crop.png`)

  const job = await api('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      canvas_id: CANVAS_ID, project_id: PROJECT_ID, relay_id: RELAY_ID, model_id: MODEL_ID,
      kind: 'generate',
      supplement_prompt: TEXT,
      generation_params: { size: '1536x1024' },
      count: 1,
      reference_asset_ids: [cropAsset.id, photoAsset.id],
      idempotency_key: `xmt-whisker2-${source}-${Date.now()}`,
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
        blend: 14,
        instruction: INSTRUCTION,
      },
    }),
  })
  const jobId = job.jobs[0].id
  console.log(source, 'job', jobId)
  await waitJob(jobId)
  copyFileSync(join(DATA_ROOT, (await recordFor(jobId)).result.object_key), outFile)
  console.log('saved', outFile)
}
console.log('done')
