// The mix sheet. level = loudness (LUFS over 400 ms) the sound has at its reference distance, before the player's volume.
// Because bank.js knows each file's measured loudness, these numbers are what you hear, not fader guesses.
// Rough scale: -46 barely there, -36 quiet, -28 speech across a room, -18 loud, -9 as loud as this game ever gets.
// [level, bus, refDistance m, rolloff, reverb send, priority 0..9, max at once]
const D = [-28, 'world', 1.5, 1, 1, 4, 4];
const T = {
  step_tile: [-37, 'self', 1, 1, 1.1, 3, 4], step_wood: [-36, 'self', 1, 1, 1, 3, 4], step_concrete: [-38, 'self', 1, 1, 1, 3, 4], step_wet: [-35, 'self', 1, 1, 1.1, 3, 4], step_glass: [-29, 'self', 1, 1, 1, 4, 4],
  breath_run: [-31, 'self', 1, 1, 0.15, 5, 2], breath_scared: [-36, 'self', 1, 1, 0.12, 5, 2], heartbeat: [-25, 'self', 1, 1, 0, 6, 3],
  torch_on: [-36, 'self', 1, 1, 0.5, 5, 2], torch_off: [-37, 'self', 1, 1, 0.5, 5, 2], torch_flicker: [-41, 'self', 1, 1, 0.2, 2, 2],
  pickup_fuse: [-29, 'self', 1, 1, 0.8, 5, 2], pickup_key: [-30, 'self', 1, 1, 0.8, 5, 2], pickup_battery: [-32, 'self', 1, 1, 0.6, 5, 2], paper_open: [-33, 'self', 1, 1, 0.4, 5, 2], paper_close: [-35, 'self', 1, 1, 0.4, 5, 2],
  door_open: [-27, 'world', 1.5, 0.9, 1, 5, 4], door_close: [-24, 'world', 1.5, 0.9, 1, 5, 4], door_slam: [-15, 'world', 2.5, 0.65, 1.2, 8, 3], door_locked: [-25, 'world', 1.5, 0.9, 1, 6, 2], door_creak: [-28, 'world', 2.5, 0.6, 1.2, 4, 3],
  locker_open: [-27, 'world', 1.2, 1, 0.8, 6, 2], locker_close: [-24, 'world', 1.2, 1, 0.8, 6, 2], fuse_insert: [-24, 'world', 1.2, 1, 1, 6, 4], lever: [-16, 'world', 1.6, 0.8, 1, 8, 1],
  generator_start: [-19, 'world', 2.5, 0.6, 1, 8, 1], lights_hum_on: [-22, 'world', 4, 0.5, 1, 7, 2], bulb_pop: [-24, 'world', 2, 0.8, 1, 6, 3], bolt_release: [-15, 'world', 3, 0.4, 1.3, 8, 2],
  bell_single: [-17, 'world', 2, 0.75, 1.3, 8, 4], bell_far: [-24, 'world', 6, 0.35, 0.7, 7, 2],
  matron_breath: [-25, 'world', 1.4, 1.25, 0.8, 7, 2], matron_whisper: [-24, 'world', 2, 0.6, 0.9, 7, 2], matron_scream: [-11, 'world', 7, 0.3, 1.2, 9, 1], matron_step: [-25, 'world', 1.6, 0.95, 1.1, 6, 4], matron_notice: [-16, 'world', 3, 0.5, 1, 9, 1],
  thunder_near: [-17, 'sky', 1, 1, 0.3, 7, 2], thunder_far: [-27, 'sky', 1, 1, 0.2, 6, 2],
  metal_bang: [-20, 'world', 3, 0.55, 1, 7, 2], wheelchair_roll: [-23, 'world', 2, 0.8, 1, 7, 1], glass_break: [-18, 'world', 2, 0.7, 1, 7, 2], drip: [-37, 'world', 1.5, 0.8, 1.5, 1, 4], knock: [-23, 'world', 2, 0.7, 1, 7, 2],
  phone_ring: [-18, 'world', 1.6, 0.75, 1.1, 8, 1], phone_voice: [-17, 'world', 1.0, 1, 0.12, 9, 1],
  stinger_soft: [-22, 'fx', 1, 1, 0, 8, 1], stinger_hard: [-16, 'fx', 1, 1, 0, 9, 1], jumpscare: [-7.5, 'fx', 1, 1, 0, 9, 1],
  amb_rain_out: [-33, 'amb', 2, 0.8, 0, 9, 3], amb_room_tone: [-44, 'amb', 1, 1, 0, 9, 1], amb_wind: [-37, 'amb', 1, 1, 0, 9, 1], ending_rain: [-20, 'fx', 1, 1, 0, 9, 1], radio_static: [-30, 'world', 1.4, 0.9, 0.8, 6, 2],
  generator_run: [-24, 'world', 2.5, 0.85, 0.9, 8, 1], lights_hum: [-37, 'world', 1.8, 0.9, 0.4, 5, 3], matron_bell_walk: [-22, 'world', 2, 0.8, 1.2, 9, 1],
  music_dread: [-25, 'music', 1, 1, 0, 9, 1], music_hunt: [-24, 'music', 1, 1, 0, 9, 1], music_escape: [-23, 'music', 1, 1, 0, 9, 1],
};
const cache = {};
export const spec = name => cache[name] ??= (([level, bus, ref, roll, send, prio, max]) => ({ level, bus, ref, roll, send, prio, max }))(T[name] ?? D);

// Decoded first (menu and first steps), then the rest. `late` waits until the third fuse, or until somebody asks for it.
export const first = ['amb_rain_out', 'music_dread', 'amb_wind', 'amb_room_tone', 'step_tile', 'step_wood', 'step_concrete', 'step_wet', 'torch_on', 'torch_off', 'door_open', 'door_close', 'door_slam', 'door_locked', 'bolt_release', 'thunder_far', 'thunder_near', 'breath_run', 'heartbeat', 'paper_open', 'paper_close', 'bell_far', 'drip', 'jumpscare', 'matron_notice', 'stinger_hard', 'bell_single', 'matron_step', 'matron_bell_walk'];
export const late = ['lever', 'generator_start', 'generator_run', 'lights_hum_on', 'lights_hum', 'music_escape', 'matron_scream', 'ending_rain', 'radio_static'];
