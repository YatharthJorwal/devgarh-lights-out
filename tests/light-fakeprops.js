// Empty stand-in for src/props.js, used by tests/light-game.html only while the real one is missing.
export async function createProps() { const no = () => {}; return { group: null, hides: [], pickups: new Map(), fuseBox: { setInstalled: no, setLever: no }, generator: { setRunning: no }, setVisibleFrom: no, update: no, moveScare: no }; }
