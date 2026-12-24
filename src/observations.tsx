import { useState, useEffect, type ChangeEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { Field, Pick, Multi, Step, Tabs } from './ui'
import { db, useApp, useI } from './store'
import type { Pit, Scout } from './model'
import type { Setter } from './editor'
export const roles = [
  ['hive', 'Hive', '蜂巢'],
  ['flowers', 'Flowers', '花朵'],
  ['defense', 'Defense', '防守'],
  ['flexible', 'Flexible', '灵活'],
]
const balls = [
  ['pollen', 'Pollen', '花粉'],
  ['nectar', 'Nectar', '花蜜'],
  ['both', 'Both', '都可以'],
  ['none', 'Neither', '都不行'],
]
export const issues = [
  ['disconnected', 'Disconnected', '断联'],
  ['mechanical-failure', 'Mechanical failure', '机械故障'],
  ['defense', 'Defense', '防守'],
  ['early-nectar', 'Early nectar', '提前放花蜜'],
  ['over-control-limit', 'Over possession limit', '超量持有'],
  ['other', 'Other', '其他'],
]
function Identity({ d, set }: { d: Scout | Pit; set: (p: { team?: string; event?: string }) => void }) {
  const { list } = useApp(),
    { t } = useI()
  return (
    <div className="cols">
      <Field label={t('Event', '赛事')}>
        <Pick
          value={d.event}
          required
          placeholder={t('Select…', '请选择')}
          options={list('event').map((r) => [r.data.code, r.data.title])}
          change={(event) => set({ event })}
        />
      </Field>
      <Field label={t('Team number', '队号')}>
        <input
          inputMode="numeric"
          required
          pattern="[1-9][0-9]{0,5}"
          value={d.team}
          onChange={(e) => set({ team: e.target.value })}
        />
      </Field>
    </div>
  )
}
export function ScoutFields({ d, set }: { d: Scout; set: Setter<'scout'> }) {
  const { t } = useI()
  const check = (k: 'leave' | 'autoPark' | 'park', label: string) => (
    <label>
      <input type="checkbox" checked={!!d[k]} onChange={(e) => set({ [k]: e.target.checked })} />
      {label}
    </label>
  )
  const step = (k: 'pollen' | 'nectar' | 'flowerPollen' | 'flowerNectar' | 'auto', label: string) => (
    <Step label={label} value={d[k]} change={(n) => set({ [k]: n })} />
  )
  const note = (auto: boolean) => {
    const tag = auto ? 'autoTags' : 'teleTags',
      txt = auto ? 'autoNotes' : 'teleNotes'
    return (
      <div className="field">
        <span>{t('Observations', '观察记录')}</span>
        <Multi
          value={d[tag]}
          options={[
            ...issues.map(([v, a, b]): [string, string] => [v, t(a, b)]),
            ...(d[tag].includes('stuck-on-hive')
              ? [
                  ['stuck-on-hive', t('Stuck on hive (previously recorded)', '卡在蜂巢（历史记录）')] as [
                    string,
                    string,
                  ],
                ]
              : []),
          ]}
          change={(v) => set({ [tag]: v })}
        />
        <input
          placeholder={t('Notes', '备注')}
          value={d[txt]}
          onChange={(e) => set({ [txt]: e.target.value })}
        />
      </div>
    )
  }
  return (
    <>
      <Identity d={d} set={set} />
      <div className="cols">
        <Field label={t('Match (Q1, P1, M-1)', '场次（Q1，P1，M-1）')}>
          <input
            required
            pattern="[A-Za-z0-9.\-]+"
            placeholder="Q1"
            value={d.match}
            onChange={(e) => set({ match: e.target.value })}
          />
        </Field>
        <div className="field">
          {t('Alliance', '联盟')}
          <Tabs
            small
            items={[
              ['red', t('Red', '红方')],
              ['blue', t('Blue', '蓝方')],
            ]}
            active={d.alliance}
            change={(a) => set({ alliance: a as Scout['alliance'] })}
          />
        </div>
      </div>
      <h3>Auto</h3>
      <div className="row">
        {check('leave', t('Leave', '远离'))}
        {check('autoPark', t('Park', '停泊'))}
      </div>
      {step('auto', t('Hive balls', '射入蜂房'))}
      {note(true)}
      <h3>TeleOp</h3>
      {step('pollen', t('Hive pollen', '蜂房花粉'))}
      {step('nectar', t('Hive nectar', '蜂房花蜜'))}
      {step('flowerPollen', t('Flower pollen', '花朵花粉'))}
      {step('flowerNectar', t('Flower nectar', '花朵花蜜'))}
      {check('park', t('End park', '终局停泊'))}
      {note(false)}
      <Field label={t('Overall notes', '综合备注')}>
        <textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </>
  )
}
const signed = new Map<string, { url: string; expires: number }>()
function Photo({ path, remove }: { path: string; remove: () => void }) {
  const { me } = useApp(),
    key = me.id + ':' + path,
    entry = signed.get(key)
  const [url, set] = useState(!db ? path : entry && entry.expires > Date.now() ? entry.url : ''),
    { t } = useI()
  useEffect(() => {
    if (db && !url)
      void db.storage
        .from('pit-photos')
        .createSignedUrl(path, 3600)
        .then((r) => {
          if (r.data) {
            signed.set(key, { url: r.data.signedUrl, expires: Date.now() + 3300000 })
            set(r.data.signedUrl)
          } else set('failed')
        })
  }, [path, key, url])
  return (
    <div className="photo">
      {url === 'failed' ? (
        t('Photo unavailable', '照片不可用')
      ) : url ? (
        <a href={url} target="_blank" rel="noreferrer">
          <img loading="lazy" src={url} alt={t('Robot', '机器人')} />
        </a>
      ) : (
        t('Loading photo…', '加载照片…')
      )}
      <button type="button" className="icon" onClick={remove} aria-label={t('Remove', '移除')}>
        <X />
      </button>
    </div>
  )
}
export function PitFields({
  d,
  set,
  busy,
  error,
}: {
  d: Pit
  set: Setter<'pit'>
  busy: (b: boolean) => void
  error: (s: string) => void
}) {
  const { t } = useI(),
    { me } = useApp()
  const opts = (o: string[][]) => o.map(([k, a, b]) => [k, t(a, b)] as [string, string])
  const pick = (k: 'role' | 'drive' | 'hive' | 'flower' | 'sort', l: string, o: string[][]) => (
    <Field label={l}>
      <Pick
        placeholder={t('Unknown', '未知')}
        value={d[k]}
        options={opts(o)}
        change={(v) => set({ [k]: v })}
      />
    </Field>
  )
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    busy(true)
    error('')
    const photos = [...d.photos]
    try {
      for (const file of files) {
        const bitmap = await createImageBitmap(file)
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width * scale
        canvas.height = bitmap.height * scale
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        bitmap.close()
        if (!db) photos.push(canvas.toDataURL('image/jpeg', 0.8))
        else {
          const encode = (quality: number) =>
            new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
          let blob = await encode(0.8)
          for (const quality of [0.66, 0.5, 0.35])
            if (blob && blob.size > 256 * 1024) blob = await encode(quality)
          if (blob && blob.size > 256 * 1024) {
            const small = document.createElement('canvas')
            small.width = canvas.width * 0.65
            small.height = canvas.height * 0.65
            small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height)
            blob = await new Promise<Blob | null>((resolve) => small.toBlob(resolve, 'image/jpeg', 0.58))
          }
          if (blob && blob.size > 256 * 1024)
            throw Error(t('Please choose a smaller image.', '请选择较小的图片。'))
          if (!blob) throw Error(t('Invalid image', '图片无效'))
          const path = me.id + '/' + crypto.randomUUID() + '.jpg'
          const r = await db.storage.from('pit-photos').upload(path, blob)
          if (r.error) throw r.error
          photos.push(path)
        }
      }
      set({ photos })
    } catch (e) {
      error((e as Error).message)
    } finally {
      busy(false)
    }
  }
  return (
    <>
      <Identity d={d} set={set} />
      <div className="cols">
        {pick('role', t('Preferred role', '偏好角色'), roles)}
        {pick('drive', t('Drivetrain', '底盘'), [
          ['mecanum', 'Mecanum', '麦轮'],
          ['tank', 'Tank', '坦克'],
          ['swerve', 'Swerve', '舵轮'],
          ['other', 'Other', '其他'],
        ])}
        {pick('hive', t('Hive capability', '蜂房能力'), balls)}
        {pick('flower', t('Flowers', '花朵能力'), balls)}
      </div>
      {pick('sort', t('Rejects opposing nectar', '可排除对方花蜜'), [
        ['yes', 'Yes', '可以'],
        ['no', 'No', '不可以'],
      ])}
      <div className="field">
        Auto
        <Multi
          options={opts([
            ['leave', 'Leave', '远离'],
            ['preload', 'Preload', '预载'],
            ['tip', 'Hive tip', '翻转蜂巢'],
            ['park', 'Park', '停泊'],
          ])}
          value={d.actions}
          change={(actions) => set({ actions })}
        />
      </div>
      <div className="row">
        {d.photos.map((path) => (
          <Photo path={path} key={path} remove={() => set({ photos: d.photos.filter((v) => v !== path) })} />
        ))}
        <label className="btn">
          <Plus />
          {t('Robot photos', '机器人照片')}
          <input hidden type="file" accept="image/*" multiple onChange={upload} />
        </label>
      </div>
      <Field label={t('Notes', '备注')}>
        <textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </>
  )
}
