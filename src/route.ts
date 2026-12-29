import type { JavaBinding, JavaSequence } from './autoSequence.ts'
export type Point = { x: number; y: number }
export type Pose = Point & { heading: number; shared?: string }
export type Drive = {
  kind: 'drive'
  name?: string
  end: Pose
  controls: Point[]
  deadline: number
  power: number
}
export type Command =
  | Drive
  | { kind: 'shoot'; angle: number; ready: number; fire: number; power: number; velocity: number | null }
  | { kind: 'wait'; ms: number }
  | { kind: 'java'; code: string }
  | { kind: 'turret' | 'velocity' | 'panel' | 'feed'; value: number }
  | { kind: 'gateOpen' | 'gateClose' }
  | { kind: 'intake' | 'stopIntake' | 'stopShooter' | 'down' | 'up' }
export type Step = Command & { section?: string; binding?: JavaBinding }
export type Plan = { start: Pose; steps: Step[]; sequence?: JavaSequence }
export const initial: Plan = { start: { x: 57, y: 6.7, heading: 180 }, steps: [] }
export const size = 141.5
export const clamp = (x: number) => Math.max(0, Math.min(size, x))
export const round = (x: number) => Number(x.toFixed(3))
export const roundCoordinate = (x: number) => Number(x.toFixed(1))
export function roundPlanCoordinates(plan: Plan): Plan {
  function point<T extends Point>(value: T): T {
    const x = roundCoordinate(value.x),
      y = roundCoordinate(value.y)
    return x === value.x && y === value.y ? value : { ...value, x, y }
  }
  const start = point(plan.start)
  let changed = start !== plan.start
  const steps = plan.steps.map((step) => {
    if (step.kind !== 'drive') return step
    const end = point(step.end)
    const controls = step.controls.map(point)
    if (end === step.end && controls.every((p, i) => p === step.controls[i])) return step
    changed = true
    return { ...step, end, controls }
  })
  return changed ? { ...plan, start, steps } : plan
}
export function poseBefore(plan: Plan, index: number) {
  const last = plan.steps.slice(0, index).findLast((s) => s.kind === 'drive')
  return last?.end ?? plan.start
}
export function addStep(plan: Plan, kind: Step['kind']): Step {
  const start = poseBefore(plan, plan.steps.length)
  switch (kind) {
    case 'drive':
      return {
        kind,
        end: { x: round(start.x + (start.x > size / 2 ? -24 : 24)), y: start.y, heading: start.heading },
        controls: [],
        deadline: 2000,
        power: 1,
      }
    case 'shoot':
      return { kind, angle: 90, ready: 1500, fire: 800, power: 0.7, velocity: null }
    case 'java':
      return { kind, code: '' }
    case 'turret':
    case 'velocity':
    case 'panel':
    case 'feed':
      return { kind, value: 0 }
    case 'wait':
      return { kind, ms: 500 }
    default:
      return { kind }
  }
}

// De Casteljau interpolation, with Pedro headings following the shorter turn.
export function at(start: Pose, drive: Drive, t: number): Pose {
  const points = [start, ...drive.controls, drive.end].map(({ x, y }) => ({ x, y }))
  for (let n = points.length - 1; n > 0; n--)
    for (let i = 0; i < n; i++) {
      const a = points[i],
        b = points[i + 1]
      a.x += (b.x - a.x) * t
      a.y += (b.y - a.y) * t
    }
  const turn = ((drive.end.heading - start.heading + 540) % 360) - 180
  return { ...points[0], heading: (start.heading + turn * t + 360) % 360 }
}

export function timeline(plan: Plan) {
  let start = plan.start,
    time = 0
  return plan.steps.map((step, index) => {
    const from = time,
      origin = start
    let samples: Pose[] = []
    if (step.kind === 'drive') {
      samples = Array.from({ length: 101 }, (_, i) => at(origin, step, i / 100))
      start = step.end
      time += step.deadline
    } else if (step.kind === 'wait') time += step.ms
    else if (step.kind === 'shoot') time += step.ready + step.fire
    return { step, index, from, to: time, origin, samples, end: start }
  })
}

export function playback(frames: ReturnType<typeof timeline>, ms: number) {
  const frame = frames.find((f) => ms < f.to) ?? frames.at(-1)!
  const { step, from, to, samples } = frame
  if (step.kind !== 'drive' || ms >= to) return frame.end
  const progress = (ms - from) / (to - from)
  const lengths = samples.map((p, i) => (i ? Math.hypot(p.x - samples[i - 1].x, p.y - samples[i - 1].y) : 0))
  const total = lengths.reduce((a, b) => a + b, 0)
  let distance = total * progress
  for (let i = 1; i < lengths.length; i++) {
    if (lengths[i] && distance <= lengths[i])
      return at(frame.origin, step, (i - 1 + distance / lengths[i]) / 100)
    distance -= lengths[i]
  }
  return at(frame.origin, step, progress)
}

export const actions = {
  gateOpen: 'robot.intake.gateOpen()',
  gateClose: 'robot.intake.gateClose()',
  intake: 'robot.intake.intakeIn()',
  stopIntake: 'robot.intake.intakeStop()',
  stopShooter: 'velocityTarget = 0',
  down: 'robot.intake.shovelDown()',
  up: 'robot.intake.shovelUp()',
}
const instant = (code: string) => `new InstantCommand(() -> ${code})`
const wait = (ms: number) => `new WaitCommand(${ms})`
export const pose = (p: Point) =>
  `new Pose(${round(p.x)}, ${round(p.y)}${'heading' in p ? `, Math.toRadians(${round(Number(p.heading))})` : ''})`

export const sharedClass = 'AutoConstants'
export const sharedPrefix = 'org.firstinspires.ftc.teamcode.constants.'
export const poseValue = (p: Point) => ('shared' in p && p.shared ? p.shared : pose(p))
export const samePose = (a: Point, b: Point) => poseValue(a) === poseValue(b)

export function poseFile(name: string, fields: string[], className = name + 'Poses') {
  return `package org.firstinspires.ftc.teamcode.constants;

import com.pedropathing.geometry.Pose;

public final class ${className} {
    ${fields.join('\n    ')}
}
`
}

export function commandLines(s: Exclude<Step, Drive>): string[] {
  switch (s.kind) {
    case 'java':
      return [s.code]
    case 'turret':
      return [instant(`robot.shooter.turretToDegree(${s.value})`)]
    case 'velocity':
      return [instant(`velocityTarget = ${s.value}`)]
    case 'panel':
      return [instant(`robot.shooter.panelTo(${s.value})`)]
    case 'feed':
      return [instant(`robot.intake.intakeFire(${s.value})`)]
    case 'shoot':
      return [
        instant(`robot.shooter.turretToDegree(${s.angle})`),
        instant('robot.intake.gateOpen()'),
        instant('robot.shooter.panelTo(AUTO_PANEL)'),
        instant(`velocityTarget = ${s.velocity ?? 'VELOCITY'}`),
        wait(s.ready),
        instant(`robot.intake.intakeFire(${s.power})`),
        wait(s.fire),
        instant(actions.stopIntake),
        instant('robot.intake.gateClose()'),
      ]
    case 'wait':
      return [wait(s.ms)]
    default:
      return [instant(actions[s.kind])]
  }
}
export function sectionComment(section: string | undefined, indent: string) {
  const label = section?.replace(/[\\\r\n\u2028\u2029]/g, ' ').trim()
  return label ? '// ' + label + indent : ''
}

export function driveComment(name: string | undefined, indent: string) {
  const label = name?.replace(/[\\\r\n\u2028\u2029]/g, ' ').trim()
  return label ? '// Drive: ' + label + indent : ''
}

export function generate(plan: Plan, name: string) {
  const fields = [`public static final Pose START = ${poseValue(plan.start)};`]
  const commands = plan.steps.flatMap((s, i) => {
    const heading = sectionComment(s.section, '\n                    ')
    if (s.kind !== 'drive') {
      const lines = commandLines(s)
      lines[0] = heading + lines[0]
      return lines
    }
    const points = [...s.controls, s.end].map((p, j) => {
      const key = `PATH_${i + 1}_${p === s.end ? 'END' : 'C' + (j + 1)}`
      fields.push(`public static final Pose ${key} = ${poseValue(p)};`)
      return key
    })
    const drive = `new DriveCurrentToPoint(follower, ${points.join(', ')})${s.power === 1 ? '' : `.setMaxPower(${s.power})`}`
    return [
      `${heading}new ParallelDeadlineGroup(
                            ${wait(s.deadline)},
                            ${driveComment(s.name, '\n                            ')}${drive}
                    )`,
    ]
  })
  commands.push(
    instant(actions.stopIntake),
    instant(actions.stopShooter),
    wait(100),
    'new InstantCommand(this::stop)',
  )
  const source = `package org.firstinspires.ftc.teamcode.auto;

import static org.firstinspires.ftc.teamcode.constants.${name}Poses.*;

import static org.firstinspires.ftc.teamcode.constants.panelConstants.AUTO_PANEL;
import static org.firstinspires.ftc.teamcode.constants.panelConstants.VELOCITY;

import com.arcrobotics.ftclib.command.CommandScheduler;
import com.arcrobotics.ftclib.command.InstantCommand;
import com.arcrobotics.ftclib.command.ParallelDeadlineGroup;
import com.arcrobotics.ftclib.command.SequentialCommandGroup;
import com.arcrobotics.ftclib.command.WaitCommand;
import com.bylazar.telemetry.PanelsTelemetry;
import com.bylazar.telemetry.TelemetryManager;
import com.qualcomm.robotcore.eventloop.opmode.Autonomous;
import com.qualcomm.robotcore.eventloop.opmode.OpMode;

import org.firstinspires.ftc.teamcode.commands.DriveCurrentToPoint;
import org.firstinspires.ftc.teamcode.constants.FieldPose;
import org.firstinspires.ftc.teamcode.subsystems.Drawing;
import org.firstinspires.ftc.teamcode.subsystems.FollowerSubsystem;
import org.firstinspires.ftc.teamcode.subsystems.Robot;

@Autonomous
public class ${name} extends OpMode {
    private FollowerSubsystem follower;
    private final Robot robot = new Robot();
    private double velocityTarget;

    @Override
    public void init() {
        TelemetryManager telemetryM = PanelsTelemetry.INSTANCE.getTelemetry();
        follower = new FollowerSubsystem(hardwareMap, telemetryM);
        follower.setStartingPose(START.copy());
        robot.autoInit(hardwareMap);
        telemetryM.update();
        Drawing.init();
    }

    @Override
    public void init_loop() {
        follower.follower.update();
        Drawing.drawRobot(follower.getPose());
        Drawing.sendPacket();
    }

    @Override
    public void start() {
        FieldPose.saveAutoPose(null);
        follower.saveAutoPose();
        follower.follower.activateAllPIDFs();
        CommandScheduler.getInstance().schedule(
            new SequentialCommandGroup(
                    ${commands.join(',\n                    ')}
            )
        );
    }

    @Override
    public void loop() {
        CommandScheduler.getInstance().run();
        robot.shooter.setShooterVelocity(velocityTarget);
        follower.follower.update();
        follower.saveAutoPose();
        Drawing.drawDebug(follower.follower);
    }

    @Override
    public void stop() {
        CommandScheduler.getInstance().reset();
        follower.breakFollowing();
    }
}
`
  return { source, poses: poseFile(name, fields) }
}
