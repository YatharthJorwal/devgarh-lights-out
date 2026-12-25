await import('/tests/open.js');
GAME.creature.spawnAt=()=>{}; GAME.creature.activate=()=>{}; GAME.creature.stage=()=>{}; GAME.creature.pose=()=>{}; GAME.creature.setRage=()=>{};
await beginRaw(); GAME.ui.subtitle=()=>{}; GAME.ui.objective=()=>{}; GAME.ui.hud(false);
window.go=async(x,z,yaw,pitch=0,on=true,n=3,t=5)=>{GAME.player.spawn(new THREE.Vector3(x,0,z),yaw);GAME.player.pitch=pitch;GAME.player.setTorch(on);bot.step(t,1/15);GAME.player.position.set(x,0,z);for(let i=0;i<n;i++)frame(1/30,1);};
