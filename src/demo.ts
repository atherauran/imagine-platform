import { fresh, plusDays, type Item, type Kind, type Member, type Models } from './model'
export const people: Member[] = ['Alex', 'Mia', 'Eric', 'Leo', 'Cindy'].map((name, i) => ({
  id: String(i),
  name,
  role: i ? 'member' : 'admin',
  status: 'active',
}))
export function demo() {
  const items: Item[] = []
  function add<K extends Kind>(kind: K, data: Partial<Models[K]>, age: number, person = 0) {
    const id = crypto.randomUUID(),
      created = new Date(Date.now() - age * 60000).toISOString()
    items.push({
      id,
      kind,
      data: { ...fresh(kind), ...data },
      created,
      updated: created,
      author: String(person),
      editor: String(person),
      version: 1,
      deleted: false,
    } as unknown as Item)
    return id
  }
  add(
    'event',
    {
      code: 'CNSHQ4',
      title: 'Shanghai Qualifier #4',
      city: 'Shanghai, China',
      start: plusDays(12),
      end: plusDays(12),
    },
    40000,
  )
  add(
    'event',
    {
      code: 'CNHAQ2',
      title: 'Hangzhou Qualifier #2',
      city: 'Hangzhou, China',
      start: plusDays(-25),
      end: plusDays(-25),
    },
    50000,
  )
  const t = add(
    'task',
    {
      title: 'Tune left-side Auto routine',
      status: 'doing',
      people: ['0', '2'],
      due: plusDays(0),
      notes: 'Check the final park position after the intake change.',
    },
    230,
  )
  add(
    'task',
    { title: 'Check intake roller tension', status: 'todo', people: ['0'], due: plusDays(1) },
    1490,
    3,
  )
  add(
    'task',
    { title: 'Review scouting data from Hangzhou', status: 'todo', people: ['0', '4'], due: plusDays(3) },
    2100,
    4,
  )
  add(
    'task',
    { title: 'Update CAD for the new side plates', status: 'blocked', people: ['0'], due: plusDays(4) },
    1300,
    1,
  )
  add(
    'task',
    { title: 'Cut spare belts for competition', status: 'doing', people: ['1'], due: plusDays(2) },
    74,
    3,
  )
  add('task', { title: 'Label spare batteries', status: 'done', people: ['2'] }, 1500, 2)
  add(
    'note',
    {
      title: 'Extra practice this Friday',
      notes: 'Meet in the robotics lab at 4:30 PM. Bring charged batteries and both controllers.',
      pinned: true,
    },
    112,
    1,
  )
  add(
    'note',
    {
      title: 'Packing list',
      notes: 'Robot, driver hub, gamepads, tools, chargers, spare wheels, printed portfolio.',
    },
    1840,
    4,
  )
  const log = add(
    'log',
    {
      title: 'Replaced the intake rollers',
      system: 'Intake',
      notes: 'Swapped to softer wheels to reduce bounce at the entrance.',
      date: plusDays(-2),
    },
    3100,
    3,
  )
  add(
    'log',
    {
      title: 'Adjusted the left Auto path',
      system: 'Programming',
      notes: 'Moved the first waypoint 2 inches away from the hive to clear the frame.',
      task: t,
      people: ['0'],
    },
    15,
    2,
  )
  add('log', { title: 'Added gussets to the front rail', system: 'Drivetrain', date: plusDays(-4) }, 6300, 1)
  const s = add('setup', { title: 'MK4', logs: [log] }, 2900),
    routine = add(
      'routine',
      { title: 'Left start', goal: 'Tip the hive and park in the loading zone.' },
      20100,
    )
  const old = add('setup', { title: 'MK3' }, 30000)
  for (let i = 0; i < 10; i++)
    for (const mode of ['auto', 'teleop'] as const) {
      const age = (9 - i) * 1440 + (mode === 'auto' ? 315 : 41)
      const session = add(
        'session',
        {
          mode,
          setup: i > 7 ? s : old,
          routine: mode === 'auto' ? routine : '',
          drivers: ['0', '3'],
          date: plusDays(i - 9),
        },
        age + 20,
        3,
      )
      add(
        'result',
        {
          session,
          tips: mode === 'teleop' ? [3, 4, 3, 5, 5, 4, 6, 5, 7, 8][i] : 0,
          attempts: mode === 'auto' ? 10 : 1,
          success: mode === 'auto' ? [4, 5, 7, 6, 8, 7, 7, 9, 8, 9][i] : 0,
        },
        age,
        3,
      )
    }
  for (const [i, team] of ['19682', '19606', '19419', '19621'].entries()) {
    add(
      'scout',
      {
        event: 'CNHAQ2',
        match: 'Q2',
        team,
        alliance: i < 2 ? 'red' : 'blue',
        auto: 3 + i,
        pollen: 12 - i * 2,
        nectar: 2 + i,
        leave: true,
        autoPark: i !== 2,
        flowerNectar: i,
      },
      39000 + i,
      4,
    )
  }
  add(
    'pit',
    {
      event: 'CNHAQ2',
      team: '19682',
      drive: 'mecanum',
      role: 'hive',
      hive: 'both',
      actions: ['leave', 'tip', 'park'],
    },
    39100,
    4,
  )
  return items
}
