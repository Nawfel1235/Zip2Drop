"use strict";

(() => {
  let current = null;
  const COLORS = ["#0000", "#ff9845", "#57d99f", "#58a6ff", "#c887ff", "#ffd166", "#ff6b63", "#8be9fd"];

  class Arcade {
    constructor() {
      this.mode = "snake";
      this.running = false;
      this.score = 0;
      this.last = 0;
      this.acc = 0;
      this.el = document.createElement("aside");
      this.el.className = "arcade";
      this.el.innerHTML = `<div class="arcade-head"><div><span class="arcade-kicker">PAUSE ACTIVE</span><b>Mini arcade</b></div><span class="arcade-led"></span></div>
        <div class="arcade-tabs"><button data-game="snake" class="active">Snake</button><button data-game="tetris">Tetris</button></div>
        <div class="arcade-screen" tabindex="0"><canvas width="220" height="280"></canvas><div class="arcade-cover"><b>Prêt ?</b><span>Le transfert continue derrière.</span><button>Jouer</button></div></div>
        <div class="arcade-meta"><span>Score <b id="arcade-score">0</b></span><span id="arcade-state">EN PAUSE</span></div>
        <div class="arcade-controls"><button data-key="ArrowLeft">←</button><button data-key="ArrowUp">↑</button><button data-key="ArrowDown">↓</button><button data-key="ArrowRight">→</button></div>`;
      document.body.appendChild(this.el);
      this.canvas = this.el.querySelector("canvas");
      this.ctx = this.canvas.getContext("2d", { alpha: false });
      this.cover = this.el.querySelector(".arcade-cover");
      this.el.querySelectorAll("[data-game]").forEach(b => b.onclick = () => this.select(b.dataset.game));
      this.cover.querySelector("button").onclick = () => this.start();
      this.el.querySelectorAll("[data-key]").forEach(b => b.onclick = () => this.input(b.dataset.key));
      this.el.querySelector(".arcade-screen").onkeydown = e => { if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," "].includes(e.key)) e.preventDefault(); this.input(e.key); };
      document.addEventListener("visibilitychange", this.visibility = () => { if (document.hidden) this.pause("PAUSE AUTO"); });
      this.resetSnake(); this.drawSnake();
    }
    select(mode) { this.pause("EN PAUSE"); this.mode = mode; this.score = 0; this.updateScore(); this.el.querySelectorAll("[data-game]").forEach(b => b.classList.toggle("active", b.dataset.game === mode)); mode === "snake" ? (this.resetSnake(), this.drawSnake()) : (this.resetTetris(), this.drawTetris()); this.cover.classList.remove("hidden"); }
    start() { this.mode === "snake" ? this.resetSnake() : this.resetTetris(); this.score = 0; this.updateScore(); this.running = true; this.cover.classList.add("hidden"); this.el.querySelector("#arcade-state").textContent = "EN JEU"; this.last = performance.now(); this.el.querySelector(".arcade-screen").focus(); requestAnimationFrame(t => this.loop(t)); }
    pause(label = "EN PAUSE") { this.running = false; this.el?.querySelector("#arcade-state") && (this.el.querySelector("#arcade-state").textContent = label); }
    loop(now) { if (!this.running) return; const dt = Math.min(100, now - this.last); this.last = now; this.acc += dt; const step = this.mode === "snake" ? Math.max(65, 145 - this.score * 2) : Math.max(90, 520 - this.score * 3); if (this.acc >= step) { this.acc %= step; this.mode === "snake" ? this.tickSnake() : this.tickTetris(); } this.mode === "snake" ? this.drawSnake() : this.drawTetris(); requestAnimationFrame(t => this.loop(t)); }
    over() { this.pause("TERMINÉ"); this.cover.querySelector("b").textContent = "Partie terminée"; this.cover.querySelector("span").textContent = `Score ${this.score} — le transfert continue.`; this.cover.querySelector("button").textContent = "Rejouer"; this.cover.classList.remove("hidden"); }
    updateScore() { this.el.querySelector("#arcade-score").textContent = this.score; }
    input(key) { if (!this.running) return; if (this.mode === "snake") { const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}; const d=dirs[key]; if(d&&!(d[0]===-this.dir[0]&&d[1]===-this.dir[1]))this.nextDir=d; } else { if(key==="ArrowLeft")this.move(-1,0);else if(key==="ArrowRight")this.move(1,0);else if(key==="ArrowDown"){this.move(0,1);this.score++;this.updateScore()}else if(key==="ArrowUp"||key===" ")this.rotate(); } }
    grid() { this.ctx.fillStyle="#07090c"; this.ctx.fillRect(0,0,220,280); this.ctx.strokeStyle="rgba(255,255,255,.035)"; this.ctx.lineWidth=1; for(let x=0;x<=220;x+=20){this.ctx.beginPath();this.ctx.moveTo(x,0);this.ctx.lineTo(x,280);this.ctx.stroke()}for(let y=0;y<=280;y+=20){this.ctx.beginPath();this.ctx.moveTo(0,y);this.ctx.lineTo(220,y);this.ctx.stroke()} }

    resetSnake() { this.snake=[[5,7],[4,7],[3,7]];this.dir=[1,0];this.nextDir=[1,0];this.food=this.foodSpot(); }
    foodSpot(){let p;do{p=[Math.floor(Math.random()*11),Math.floor(Math.random()*14)]}while(this.snake?.some(s=>s[0]===p[0]&&s[1]===p[1]));return p}
    tickSnake(){this.dir=this.nextDir;const h=[this.snake[0][0]+this.dir[0],this.snake[0][1]+this.dir[1]];if(h[0]<0||h[0]>=11||h[1]<0||h[1]>=14||this.snake.some(s=>s[0]===h[0]&&s[1]===h[1]))return this.over();this.snake.unshift(h);if(h[0]===this.food[0]&&h[1]===this.food[1]){this.score+=5;this.updateScore();this.food=this.foodSpot()}else this.snake.pop()}
    drawSnake(){this.grid();this.ctx.fillStyle="#ff9845";this.ctx.shadowColor="#ff9845";this.ctx.shadowBlur=12;this.ctx.fillRect(this.food[0]*20+6,this.food[1]*20+6,8,8);this.ctx.shadowBlur=0;this.snake.forEach((s,i)=>{this.ctx.fillStyle=i?"#3ecf8e":"#8dffc7";this.ctx.fillRect(s[0]*20+2,s[1]*20+2,16,16)})}

    resetTetris(){this.board=Array.from({length:14},()=>Array(11).fill(0));this.spawn()}
    spawn(){const shapes=[[[1,1,1,1]],[[1,1],[1,1]],[[0,1,0],[1,1,1]],[[1,0,0],[1,1,1]],[[0,0,1],[1,1,1]],[[0,1,1],[1,1,0]],[[1,1,0],[0,1,1]]];this.piece=shapes[Math.floor(Math.random()*shapes.length)];this.color=1+Math.floor(Math.random()*7);this.px=Math.floor((11-this.piece[0].length)/2);this.py=0;if(this.hit(this.px,this.py,this.piece))this.over()}
    hit(x,y,p){return p.some((r,yy)=>r.some((v,xx)=>v&&(x+xx<0||x+xx>=11||y+yy>=14||(y+yy>=0&&this.board[y+yy][x+xx]))))}
    move(dx,dy){if(!this.hit(this.px+dx,this.py+dy,this.piece)){this.px+=dx;this.py+=dy;return true}if(dy){this.lock()}return false}
    rotate(){const p=this.piece[0].map((_,i)=>this.piece.map(r=>r[i]).reverse());if(!this.hit(this.px,this.py,p))this.piece=p}
    tickTetris(){this.move(0,1)}
    lock(){this.piece.forEach((r,y)=>r.forEach((v,x)=>{if(v&&this.py+y>=0)this.board[this.py+y][this.px+x]=this.color}));let lines=0;this.board=this.board.filter(r=>{if(r.every(Boolean)){lines++;return false}return true});while(this.board.length<14)this.board.unshift(Array(11).fill(0));if(lines){this.score+=lines*lines*10;this.updateScore()}this.spawn()}
    drawTetris(){this.grid();const draw=(x,y,c)=>{this.ctx.fillStyle=COLORS[c];this.ctx.shadowColor=COLORS[c];this.ctx.shadowBlur=5;this.ctx.fillRect(x*20+2,y*20+2,16,16);this.ctx.shadowBlur=0};this.board.forEach((r,y)=>r.forEach((v,x)=>v&&draw(x,y,v)));this.piece?.forEach((r,y)=>r.forEach((v,x)=>v&&draw(this.px+x,this.py+y,this.color)))}
    destroy(){this.pause();document.removeEventListener("visibilitychange",this.visibility);this.el.remove()}
  }

  window.mountArcade = () => { current?.destroy(); current = new Arcade(); };
  window.unmountArcade = () => { current?.destroy(); current = null; };
})();
