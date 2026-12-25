// THE MATRON: glue between her mind (creature/brain.js), her body (creature/body.js) and the rest of the game.
import { createBrain } from './creature/brain.js';
import { createBody } from './creature/body.js';

export async function createCreature(ctx) {
  const { scene, events, state: game } = ctx;
  const body = await createBody(ctx);
  const brain = createBrain({ nav: ctx.nav, level: ctx.level, events, player: () => ctx.player, state: game, hides: () => ctx.props?.hides });
  scene.add(body.object); body.object.visible = false;
  let kill = null;

  const show = on => { body.object.visible = on; if (on) body.snap(brain); };
  function finish() { const k = kill; kill = null; k?.done(); }

  return {
    object: body.object, position: brain.position,
    get yaw() { return brain.yaw; }, get state() { return brain.state; }, get active() { return brain.active; },
    get speedScale() { return brain.speedScale; }, set speedScale(v) { brain.speedScale = v; },
    /** World position of her face, for the camera to look at. */
    get face() { return body.face; },
    update(dt) {
      if (kill) { kill.t += dt; body.updateKill(dt, kill.t, kill.camera, brain); if (kill.t >= body.killLength) finish(); return; }
      brain.update(dt);
      if (body.object.visible) { brain.rootScale = body.rootScale; body.update(dt, brain, ctx.player); }
    },
    activate(level) { finish(); const was = body.object.visible && brain.state !== 'pose'; body.setPose(null); brain.activate(level); body.object.visible = true; if (!was) body.snap(brain); },
    setRage(on) { body.setPose(null); brain.setRage(on); if (on) show(true); },
    spawnAt(x, z, yaw = 0) { finish(); brain.spawnAt(x, z, yaw); body.snap(brain); },
    vanish() { finish(); body.setPose(null); brain.stop('dormant'); body.object.visible = false; },
    hear: brain.hear,
    stareAt(p) { brain.stareAt(p); },
    /** Hold a scare pose: 'still' 'facing_wall' 'bed_lean' 'door_peek' 'reach'. She does not think or walk until activate(). */
    pose(name) { finish(); brain.stop('pose'); body.setPose(name); show(true); },
    /** Walk through the points [[x, z], ...] without noticing anybody, then call done. Only for scripted sightings. */
    stage(points, speed, done) { finish(); const on = body.object.visible && brain.state === 'stage'; body.setPose(null); brain.stage(points, speed, done); body.object.visible = true; if (!on) body.snap(brain); },
    /** She takes the player's head. Resolves from update() time after about 2.3 s. Follows the camera if it turns. */
    kill(camera) {
      finish(); brain.stop('attack'); body.object.visible = true;
      return new Promise(done => { kill = { t: 0, camera, done }; body.startKill(camera, brain); });
    },
    reset() { finish(); body.setPose(null); brain.reset(); body.object.visible = false; },
    debug: () => ({ state: brain.state, target: brain.target, path: brain.path, alert: brain.alert, contact: brain.contact, pause: brain.pause, door: brain.door?.id ?? null, speed: brain.speed }),
    brain, body,
  };
}
