await import('/tests/bot.js'); await import('/tests/run1.js');
window.beginRaw=async()=>{ bot.takeover(); document.querySelector('button.start').click(); for(let i=0;i<160&&GAME.state.phase!=='play';i++){ bot.step(0.05); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true})); await new Promise(r=>setTimeout(r,80));} return GAME.state.phase+' '+GAME.player.torchOn; };
window.until=async(f,max=30)=>{ for(let t=0;t<max;t+=0.1){ if(f()) return +t.toFixed(1); bot.step(0.1); if(Math.round(t*10)%10===0) await new Promise(r=>setTimeout(r,0)); } return 'never'; };
window.draw=(n=3)=>{ for(let i=0;i<n;i++) frame(1/60,1); };
