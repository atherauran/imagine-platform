import { importSequence, renderSequence, blockRange } from '../src/autoSequence.ts'
import { previewRoute } from '../src/autoPlayback.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, addStep, at, timeline, playback, generate, roundPlanCoordinates } from '../src/route.ts'
import { collision, aim, robotDefaults, autoAim, targets } from '../src/field.ts'
import {
  className,
  readPlan,
  commit,
  mapProgram,
  patchProgram,
  sharedPoints,
  sharedPosesSource,
  poseLookup,
} from '../src/autoFile.ts'

function route(...kinds) {
  const plan = structuredClone(initial)
  for (const kind of kinds) plan.steps.push(addStep(plan, kind))
  return plan
}
test('stored route coordinates are rounded to tenths without changing other values', () => {
  const plan = route('drive', 'wait')
  plan.start = { x: 50.503, y: 15.908, heading: 179.875 }
  plan.steps[0].end = { x: 4.26, y: 8.04, heading: 23.456 }
  plan.steps[0].controls = [{ x: 1.234, y: 2.678 }]
  const rounded = roundPlanCoordinates(plan)
  assert.deepEqual(rounded.start, { x: 50.5, y: 15.9, heading: 179.875 })
  assert.deepEqual(rounded.steps[0].end, { x: 4.3, y: 8, heading: 23.456 })
  assert.deepEqual(rounded.steps[0].controls, [{ x: 1.2, y: 2.7 }])
  assert.equal(roundPlanCoordinates(rounded), rounded)
  assert.equal(plan.start.x, 50.503)
  assert.match(generate(rounded, 'RED_A').poses, /new Pose\(50\.5, 15\.9,/)
})
test('drives share endpoints across waits and interpolate the shorter turn', () => {
  const plan = route('drive', 'wait', 'shoot', 'drive')
  plan.start.heading = 350
  plan.steps[0].end.heading = 10
  const frames = timeline(plan)
  assert.equal(playback(frames, 1000).heading, 0)
  assert.equal(frames[3].origin, plan.steps[0].end)
  assert.equal(frames[3].from, 4800)
  assert.deepEqual(playback(frames, 3600), frames[0].end)
  assert.deepEqual(playback(frames, 6800), frames[3].end)
  const drive = plan.steps[0]
  drive.controls = [{ x: 30, y: 50 }]
  assert.equal(at(plan.start, drive, 0.5).y, 28.35)
})
test('MK4 Java keeps drive controls in order, shoots, and stops the mechanisms', () => {
  const plan = route('intake', 'drive', 'shoot', 'stopShooter')
  plan.steps[1].controls = [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
    { x: 5, y: 6 },
  ]
  plan.steps[1].power = 0.5
  const doc = { name: 'RED_A', ...generate(plan, 'RED_A'), libraries: {} }
  const code = doc.source
  assert.ok(code.includes('@Autonomous\n'))
  assert.doesNotMatch(code, /Imagine Auto|new Pose\(/)
  assert.match(doc.poses, /public final class RED_APoses/)
  assert.match(doc.poses, /public static final Pose PATH_2_C3/)
  let index = -1
  for (const s of [
    'setStartingPose(START.copy())',
    'intakeIn()',
    'WaitCommand(2000)',
    'DriveCurrentToPoint(follower, PATH_2_C1, PATH_2_C2, PATH_2_C3, PATH_2_END).setMaxPower(0.5)',
    'turretToDegree(90)',
    'gateOpen()',
    'panelTo(AUTO_PANEL)',
    'velocityTarget = VELOCITY',
    'WaitCommand(1500)',
    'intakeFire(0.7)',
    'WaitCommand(800)',
    'intakeStop()',
    'gateClose()',
    'velocityTarget = 0',
    'this::stop',
    'setShooterVelocity(velocityTarget)',
  ]) {
    const next = code.indexOf(s, index + 1)
    assert.ok(next > index, s)
    index = next
  }
  assert.deepEqual(readPlan({ ...doc, source: code.replaceAll('\n', '\r\n') }), plan)
  assert.equal(readPlan({ ...doc, source: code.replace('intakeIn()', 'customIntake()') }), null)
  plan.steps[1].controls.push({ x: 4, y: 5 })
  assert.equal(readPlan({ ...doc, ...generate(plan, 'RED_A') }), null)
})
test('new files use valid Java names', () => {
  assert.equal(className('RED_LEFT_4.java'), 'RED_LEFT_4')
  for (const filename of ['class.java', '4.java', 'OpMode.java', 'Math.java', 'RED 1.java', 'RED.txt'])
    assert.equal(className(filename), null)
})
test('handwritten drives retain parallel actions, shared constants and commented-out paths', () => {
  const doc = {
    name: 'RED',
    libraries: { AutoConstRed: 'public static Pose PARK = new Pose(5, 7, Math.toRadians(45));' },
    poses: '',
    source: `import static org.firstinspires.ftc.teamcode.constants.AutoConstRed.*;
 follower.setStartingPose(PARK.copy());
 // new DriveCurrentToPoint(follower, PARK)
 new ParallelCommandGroup(new DriveCurrentToPoint(follower, PARK, PARK).setMaxPower(0.6),
 new InstantCommand(() -> robot.intake.intakeIn()))`,
  }
  const { plan } = mapProgram(doc)
  assert.equal(plan.steps.length, 1)
  assert.equal(plan.steps[0].end.heading, 45)
  assert.equal(patchProgram(doc, plan).source, doc.source)
  delete plan.steps[0].end.shared
  plan.steps[0].end.x = 10
  const next = { ...doc, ...patchProgram(doc, plan) }
  assert.equal(
    next.source,
    doc.source.replace('PARK, PARK)', 'PARK, org.firstinspires.ftc.teamcode.constants.REDPoses.POINT_2)'),
  )
  assert.deepEqual(mapProgram(next).plan, plan)
  plan.steps[0].end.y = 12
  const second = patchProgram(next, plan)
  assert.equal(second.source, next.source)
  assert.match(second.poses, /new Pose\(10, 12,/)
  assert.equal(mapProgram({ ...doc, libraries: {} }), null)
})
test('each shot tracks the preceding pose, alliance, selected target and turret zero', () => {
  const plan = route('shoot', 'drive', 'wait', 'shoot')
  plan.steps[1].end = { x: 58, y: 94, heading: 0 }
  const aimPlan = autoAim(plan, targets, -1, 0)
  assert.equal(aimPlan.steps[0].angle, 91.192)
  assert.equal(aimPlan.steps[3].angle, 90)
  assert.equal(autoAim(plan, targets, -1, 20).steps[3].angle, 70)
  plan.steps[1].end.heading = 90
  assert.equal(autoAim(plan, targets, -1, 0).steps[3].angle, -180)
  assert.notEqual(autoAim(plan, targets, -2, 0).steps[3].angle, -180)
  assert.equal(autoAim(plan, targets, 3, 0).steps[3].angle, autoAim(plan, targets, -2, 0).steps[3].angle)
})
test('external changes stop both writes and a failed Java write rolls back poses', async () => {
  const files = new Map([
    ['RED.java', 'old'],
    ['REDPoses.java', 'before'],
  ])
  const dir = {
    async *values() {},
    getFileHandle: async (key) => ({
      getFile: async () => new Blob([files.get(key) ?? '']),
      createWritable: async () => ({
        write: async (text) => {
          if (key === 'RED.java') throw Error('disk full')
          files.set(key, text)
        },
        close: async () => {},
      }),
    }),
  }
  const project = { auto: dir, constants: dir, names: ['RED'] },
    doc = { name: 'RED', libraries: {}, source: 'old', poses: 'before' },
    next = { source: 'updated', poses: 'after' }
  files.set('RED.java', 'external edit')
  assert.equal(await commit(project, doc, next), false)
  assert.equal(files.get('REDPoses.java'), 'before')
  files.set('RED.java', 'old')
  await assert.rejects(commit(project, doc, next), /disk full/)
  assert.equal(files.get('REDPoses.java'), 'before')
})
test('field geometry uses Pedro headings and clockwise turret angles', () => {
  assert.equal(collision(initial.start, robotDefaults), '')
  assert.equal(collision({ ...initial.start, y: 4 }, robotDefaults), 'wall')
  assert.equal(collision({ x: 47, y: 60, heading: 30 }, robotDefaults), 'HIVE')
  assert.equal(aim({ x: 0, y: 0, heading: 0 }, [0, 50], 0).rotation, -90)
})

test('MK4 playback respects nested deadlines, parallel actions and named waits', () => {
  const doc = {
    name: 'RED',
    poses: '',
    libraries: {
      AutoConstRed: `
 static long SHOOTER_READY_TIME = 500;
 public static Pose START = new Pose(5, 7, Math.toRadians(0));
 public static Pose END = new Pose(29, 7, Math.toRadians(0));`,
    },
    source: `import static org.firstinspires.ftc.teamcode.constants.AutoConstRed.*;
 follower.setStartingPose(START.copy());
 new SequentialCommandGroup(
   // new WaitCommand(7000),
   new WaitCommand(1500), new WaitCommand(SHOOTER_READY_TIME),
   new ParallelDeadlineGroup(new WaitCommand(1200),
     new SequentialCommandGroup(new DriveCurrentToPoint(follower, END),
       new WaitCommand(300),new DriveCurrentToPoint(follower, START))),
   new ParallelCommandGroup(new WaitCommand(400),
     new DriveCurrentToPoint(follower, END).setMaxPower(0.5)),
   new WaitCommand(100))`,
  }
  const { plan } = mapProgram(doc)
  const { frames, preview } = previewRoute(plan, doc)
  assert.equal(frames.length, 3)
  assert.deepEqual(
    preview.map((f) => [f.index, f.to - f.from]),
    [
      [-1, 2000],
      [0, 450],
      [0, 300],
      [1, 450],
      [2, 1200],
      [2, 100],
    ],
  )
  assert.deepEqual(playback(preview, 1500), plan.start)
  assert.deepEqual(playback(preview, 2600), plan.steps[0].end)
  assert.deepEqual(playback(preview, 4500), plan.steps[2].end)
  assert.equal(patchProgram(doc, plan).source, doc.source)
  const generated = route('drive', 'shoot', 'wait')
  const normal = previewRoute(generated, { ...doc, ...generate(generated, doc.name) })
  assert.deepEqual(normal.preview, timeline(generated))
})

function mk4(commands) {
  return {
    name: 'RED',
    libraries: {
      AutoConstRed:
        'public static Pose START = new Pose(32, 12, Math.toRadians(180)); public static Pose END = new Pose(60, 60); public static long TOTAL_SHOOT_TIME = 1000;',
    },
    poses: '',
    source: `import static org.firstinspires.ftc.teamcode.constants.AutoConstRed.*;
    class RED {
      void init() { follower.setStartingPose(START.copy()); }
      void start() {
        CommandScheduler.getInstance().schedule(new SequentialCommandGroup(
          ${commands},
          new InstantCommand(this::stop)
        ));
      }
    }`,
  }
}

test('Q30 keeps early spin-up and delayed gate closure across shooting edits', () => {
  const doc = mk4(`new InstantCommand(() -> velocityTarget = 1480),
          new WaitCommand(7000),
          // Preload
          new InstantCommand(() -> robot.shooter.turretToDegree(-30)),
          new InstantCommand(() -> robot.intake.gateOpen()),
          new InstantCommand(() -> robot.shooter.panelTo(Q30_PANEL)),
          new WaitCommand(1500),
          new InstantCommand(() -> robot.intake.intakeFire(0.7)),
          new WaitCommand(TOTAL_SHOOT_TIME),
          new DriveCurrentToPoint(follower, END),
          new InstantCommand(() -> robot.intake.intakeStop()),
          new InstantCommand(() -> robot.intake.gateClose())`)
  const plan = importSequence(doc)
  assert.deepEqual(
    plan.steps.map((s) => s.kind),
    ['velocity', 'wait', 'shoot', 'drive', 'stopIntake', 'gateClose'],
  )
  assert.deepEqual(renderSequence(plan), { source: doc.source, poses: '' })
  const shot = autoAim(plan, targets, 0, 0).steps[2]
  assert.equal(shot.angle, -30)
  assert.equal(shot.fire, 1000)
  plan.steps[2] = { ...shot, fire: 910 }
  const edited = renderSequence(plan)
  assert.equal(edited.source, doc.source.replace('TOTAL_SHOOT_TIME', '910'))
  assert.equal(importSequence({ ...doc, ...edited }).steps[2].fire, 910)
})

test('parallel branches move together, preserve nested waits and isolate pose edits', () => {
  const doc = mk4(`new ParallelDeadlineGroup(
            new WaitCommand(2000),
            new SequentialCommandGroup(new WaitCommand(300), new DriveCurrentToPoint(follower, END)),
            new InstantCommand(() -> robot.intake.intakeIn())
          ),
          new DriveCurrentToPoint(follower, END)`)
  const plan = importSequence(doc)
  assert.deepEqual(blockRange(plan.steps, 2), { first: 0, last: 3 })
  const first = previewRoute(plan, doc).preview.find((f) => f.step.kind === 'drive')
  assert.deepEqual([first.from, first.to], [300, 2000])
  plan.steps[2] = { ...plan.steps[2], end: { ...plan.steps[2].end, shared: undefined, x: 66 } }
  plan.steps.unshift(plan.steps.pop())
  const edited = renderSequence(plan)
  const restored = importSequence({ ...doc, ...edited })
  assert.deepEqual(
    restored.steps.filter((s) => s.kind === 'drive').map((s) => s.end.x),
    [60, 66],
  )
  assert.deepEqual(renderSequence(restored), edited)
})

test('an expression with arithmetic stays intact as a Java command', () => {
  const doc = mk4('new InstantCommand(() -> velocityTarget = 1500 + offset), new WaitCommand(100)')
  const plan = importSequence(doc)
  assert.equal(plan.steps[0].kind, 'java')
  plan.steps[1].ms = 400
  assert.equal(renderSequence(plan).source, doc.source.replace('WaitCommand(100)', 'WaitCommand(400)'))
})

test('drive names round-trip in generated and handwritten autos', () => {
  const plan = route('drive')
  plan.steps[0].name = 'Collect preload'
  const files = generate(plan, 'RED')
  assert.match(files.source, /\/\/ Drive: Collect preload/)
  assert.deepEqual(readPlan({ ...files, name: 'RED', libraries: {} }), plan)
  const doc = mk4('new DriveCurrentToPoint(follower, END)')
  const imported = importSequence(doc)
  imported.steps[0].name = 'Park'
  const reopened = importSequence({ ...doc, ...renderSequence(imported) })
  assert.equal(reopened.steps[0].name, 'Park')
  reopened.steps[0].name = ''
  assert.equal(renderSequence(reopened).source, doc.source)
})

test('sections round-trip without adding playback time or commands', () => {
  const plan = route('shoot', 'intake', 'drive', 'wait')
  const before = timeline(plan).map((f) => f.to)
  plan.steps[0].section = 'Preload'
  plan.steps[1].section = 'Collect garden'
  plan.steps[2].section = 'Park'
  const files = generate(plan, 'RED')
  assert.match(files.source, /\/\/ Collect garden\n +new InstantCommand/)
  const reopened = readPlan({ ...files, name: 'RED', libraries: {} })
  assert.deepEqual(reopened, plan)
  assert.deepEqual(
    timeline(reopened).map((f) => f.to),
    before,
  )
})

test('MK4 headings can be renamed or removed without touching inline notes or commented code', () => {
  const doc = mk4(`// Preload
          new WaitCommand(100), // keep this
          // new WaitCommand(200),
          new WaitCommand(300),
          // Park
          new DriveCurrentToPoint(follower, END)`)
  const plan = importSequence(doc)
  assert.deepEqual(
    plan.steps.map((s) => s.section),
    ['Preload', undefined, 'Park'],
  )
  assert.equal(renderSequence(plan).source, doc.source)
  plan.steps[0].section = 'Spin up'
  delete plan.steps[2].section
  assert.equal(
    renderSequence(plan).source,
    doc.source.replace('Preload', 'Spin up').replace('// Park\n          ', ''),
  )
})

test('handwritten autos resolve shared poses across constants classes and preserve their Java', () => {
  const doc = mk4('new DriveCurrentToPoint(follower, AutoConstBlue.END)')
  doc.libraries.AutoConstBlue =
    'public static Pose END = new Pose(90, 42); public static Pose START = new Pose(80, 12);'
  doc.source = doc.source.replace(
    'import static org.firstinspires.ftc.teamcode.constants.AutoConstRed.*;',
    'import static org.firstinspires.ftc.teamcode.constants.AutoConstRed.START;\nimport static org.firstinspires.ftc.teamcode.constants.AutoConstBlue.*;',
  )
  const plan = importSequence(doc)
  assert.equal(plan.start.shared, 'AutoConstRed.START')
  assert.equal(plan.steps[0].end.shared, 'AutoConstBlue.END')
  assert.deepEqual(renderSequence(plan), { source: doc.source, poses: '' })
  assert.equal(mapProgram(doc).plan.steps[0].end.shared, 'AutoConstBlue.END')
  assert.equal(sharedPoints(doc.libraries).size, 4)
  doc.libraries.AutoConstBlue = sharedPosesSource(
    'public class AutoConstBlue { ' + doc.libraries.AutoConstBlue + ' }',
    'END',
    { x: 91, y: 42, heading: 0 },
    true,
    'AutoConstBlue',
  )
  assert.equal(importSequence(doc).steps[0].end.x, 91)
  assert.equal(importSequence(doc).start.x, 32)
  const lookup = poseLookup({ ...doc, source: doc.source.replace('AutoConstRed.START;', 'AutoConstRed.*;') })
  assert.equal(lookup('START'), undefined)
  const local = poseLookup({ ...doc, source: doc.source + '\nPose START = new Pose(5, 7);' })
  assert.equal(local('START').shared, undefined)
  assert.equal(local('START').x, 5)
  const generated = generate(plan, 'RED')
  assert.equal(readPlan({ ...doc, ...generated }).steps[0].end.shared, 'AutoConstBlue.END')
})
