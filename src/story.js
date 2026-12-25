// All written text in the game.
export const notes = {
  register: { title: 'Admissions register', hand: 'ink', body: `DEVGARH SANATORIUM — ADMISSIONS, MONSOON 1962

No. 41  Bed 7   Fever. Quiet.
No. 42  Bed 9   Cough. Quiet.
No. 43  Bed 2   Would not sleep. Quiet now.
No. 44  Bed 11  Lit a match after nine. Quiet now.
No. 45  Bed 4   Child. Afraid of the dark. Quiet now.
No. 46  Bed 12  Tried the front door. Quiet now.

No. 47  Bed 13

The last line has a bed but no name. The ink is still wet.` },
  switchlog: { title: 'Telephone log', hand: 'type', body: `LINE OUT OF SERVICE SINCE 19 AUG 1962.
Cable cut below the bridge. Not to be repaired.

Under it, in fresh blue ink:

"24 Aug 1994, 9.00 pm. Rang the electricity office. Asked them to send a man about the lights.

He said he would come tonight.
He sounded kind."` },
  rules: { title: 'Rules of the ward', hand: 'print', body: `1.  Lights out at NINE.
2.  A patient with a light is a patient out of bed.
3.  A patient out of bed will be PUT BACK.
4.  Do not run in the corridors. Matron hears running.
5.  When you hear the bell, be in the dark, be low and be still.

By order,
A. Noronha, Matron` },
  casefile: { title: 'Case file, Matron A. Noronha', hand: 'type', body: `Night sister reports Matron has not left the building since the landslide took the road.

Lamp oil gone by the 9th. Patients panicked in the dark and hurt one another. Matron began walking the wards with a handbell so they would know she was near.

By the 15th she had bandaged her own eyes. "So I am never tempted by a light," she said.

She still knows. We do not understand how. She turns toward a flame like a face toward the sun.` },
  drawing: { title: "A child's drawing", hand: 'crayon', body: `A tall white lady, drawn right to the top of the page. No eyes, only scribble. A little yellow bell.

Rows of beds. A smiling face in every bed but one.

On the back:

IF YOU SIT IN THE CUBBORD
AND PUT OUT YOUR TORCH
SHE FORGETS YOU` },
  theatre: { title: 'Theatre notes, 17 Aug', hand: 'ink', body: `Generator failed again mid-procedure. Four ceramic fuses blown together. That is not a fault. Someone pulled them.

Found one by a bedside in Ward A. One among the children's toys. God help me, one on a slab in the mortuary. The last she keeps locked in the dispensary, and the key on her own desk.

She does not want the lights to come back.

If they do, I do not think she will walk any more.
I think she will run.` },
  diary: { title: "Matron's diary", hand: 'ink', body: `They cry when they can see each other dying.
In the dark they are calm. In the dark I can tell them anything.

Forty-six are asleep.
I have made up bed 13 with clean sheets.

He will be tired from the road.` },
  toetag: { title: 'Toe tag', hand: 'ink', body: `Name:      ELECTRICIAN
Admitted:  24 Aug 1994
Bed:       13
Cause:     A light

The body under the sheet is a rolled mattress.
For now.` },
};

/** What the electrician has scribbled on his copy of the plan. */
export const plan = {
  office: 'P.W.D. Electricity', title: 'Job sheet 47', place: 'Devgarh Sanatorium, ground floor',
  key: { box: 'fuse box', out: 'way out', here: 'me', fuse: 'fuse?', got: 'got it', shop: 'locked: key in Matron\'s office' },
};

export const objectives = {
  start: 'Find the fuse box in the generator room',
  fuses: n => `Find the missing fuses  ${n} / 4`,
  install: 'Take the fuses to the generator room',
  escape: 'The front door is open. RUN.',
};

export const lines = {
  intro: ['24 August 1994. 9.40 pm.', 'A woman rang about the lights at the old sanatorium.', 'Nobody told her it closed in 1962.'],
  doorShut: 'The door has locked itself. Electric bolt. It needs power.',
  fuseBox: 'Four fuses, all missing. Somebody pulled them out by hand.',
  firstFuse: 'One fuse. And somewhere behind you, a bell.',
  fuse2: 'Two. The bell is walking faster.',
  fuse3: 'Three. She knows what you are doing.',
  fuse4: 'All four. Back to the generator.',
  key: 'A brass key. The tag says DISPENSARY.',
  locked: 'Locked. The plate says DISPENSARY.',
  plan: k => `There is a floor plan on your job sheet. ${k}`,
  resumed: 'You are still inside. The door is still shut.',
  crossing: 'Hello? ... The place has been empty since 1962.',
  frontLocked: 'Dead bolt. No power, no door.',
  power: 'The lights are on. Every light. She can see everything now.',
  battery: 'Batteries.',
  batteryFull: 'The torch is still full.',
  caught1: 'You wake up tucked into bed 13. The sheets are clean.',
  caught2: 'Bed 13 again. Someone has written half your name on the chart.',
  caught3: 'Bed 13. The chart has your whole name on it now.',
  bellNear: 'The bell is close. Put the torch out and get low.',
  seen: 'She has seen your light. RUN, or get into a locker out of her sight.',
  hideFirst: 'Torch out. Stay still.',
};

export const endings = {
  escape: { title: 'Discharged', body: 'The road is gone, but the rain feels wonderful.\n\nBehind you every window in Devgarh is lit. Then, one by one from the far end, somebody goes round and puts them out.\n\nNo. 47, bed 13: name crossed through. Discharged against advice.' },
  admitted: { title: 'Admitted', body: 'No. 47. Bed 13. Quiet now.\n\nAt nine o\'clock tomorrow somebody will ring the electricity office and ask them to send a man about the lights.\n\nShe will sound kind.' },
};
