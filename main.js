/**
 * EcoCore Main — simulation loop + event wiring (v3)
 */
'use strict';

(function () {
  const scheduler = new EcoScheduler();
  let running = false, lastRaf = null, lastTime = 0, taskTimer = 0;

  // Init UI
  UI.initCoreRows(NUM_CORES);
  UI.initDVFSRows(NUM_CORES);
  UI.initHeroCores(NUM_CORES);
  UI.initGanttY();

  function seedTasks() {
    scheduler.enqueue(window.createTask('IRQ-Handler', PRIORITY.REALTIME,    35, 0.9));
    scheduler.enqueue(window.createTask('UI-Render',   PRIORITY.HIGH,       150, 0.75));
    scheduler.enqueue(window.createTask('App-Logic',   PRIORITY.NORMAL,     280, 0.5));
    scheduler.enqueue(window.createTask('GC-Sweep',    PRIORITY.BACKGROUND, 600, 0.25));
    scheduler.enqueue(randomTask());
    scheduler.enqueue(randomTask());
    scheduler.enqueue(randomTask());
  }
  seedTasks();
  UI.refresh(scheduler);
  Charts.update(scheduler);

  function loop(ts) {
    if (!running) return;
    const dt = Math.min(ts - lastTime, 50);
    lastTime = ts;
    scheduler.tick(dt);
    taskTimer += dt;
    if (taskTimer > 450 + Math.random() * 550) {
      taskTimer = 0;
      scheduler.enqueue(randomTask());
      if (Math.random() < 0.3) scheduler.enqueue(randomTask());
    }
    UI.refresh(scheduler);
    Charts.update(scheduler);
    lastRaf = requestAnimationFrame(loop);
  }

  function startSim() {
    if (running) return;
    running = true;
    lastTime = performance.now();
    lastRaf  = requestAnimationFrame(loop);
    const btn = document.getElementById('btn-start');
    btn.textContent = '▶ Running…';
    btn.disabled    = true;
  }
  function pauseSim() {
    running = false;
    cancelAnimationFrame(lastRaf);
    const btn = document.getElementById('btn-start');
    btn.textContent = '▶ Run Simulation';
    btn.disabled    = false;
  }
  function resetSim() {
    pauseSim();
    scheduler.reset();
    seedTasks();
    UI.refresh(scheduler);
    Charts.update(scheduler);
  }

  document.getElementById('btn-start').addEventListener('click', startSim);
  document.getElementById('btn-pause').addEventListener('click', pauseSim);
  document.getElementById('btn-reset').addEventListener('click', resetSim);
  document.getElementById('btn-add-task').addEventListener('click', () => {
    scheduler.enqueue(randomTask());
    UI.refresh(scheduler);
    const btn = document.getElementById('btn-add-task');
    btn.style.outline = '2px solid var(--accent2)';
    setTimeout(() => btn.style.outline = '', 350);
  });

  // Nav active state
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  // Algo card freq bar jitter on hover
  document.querySelectorAll('.algo-card').forEach(card => {
    card.addEventListener('mouseenter', () => {
      card.querySelectorAll('.freq-bar').forEach((bar, i) => {
        const base = [25, 45, 65, 85, 100][i];
        const jitter = Math.max(10, base + (Math.random() - 0.5) * 18);
        bar.style.setProperty('--h', jitter + '%');
        bar.style.height = jitter + '%';
      });
    });
  });

  // Thermal demo flicker
  setInterval(() => {
    document.querySelectorAll('.tc').forEach(td => {
      const cur = parseInt(td.textContent);
      if (!isNaN(cur)) {
        const next = Math.max(35, Math.min(99, cur + Math.round((Math.random() - 0.5) * 5)));
        td.textContent = next + '°';
        td.className = 'tc ' + (next >= 85 ? 'hot' : next >= 60 ? 'warm' : 'cool');
      }
    });
  }, 1600);

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === ' ')              { e.preventDefault(); running ? pauseSim() : startSim(); }
    if (e.key === 'r' || e.key==='R') resetSim();
    if (e.key === 'a' || e.key==='A') { scheduler.enqueue(randomTask()); UI.refresh(scheduler); }
  });

  console.log('%cEcoCore Scheduler', 'color:#8b4513;font-family:serif;font-size:20px;font-weight:bold');
  console.log('%cSpace = play/pause  ·  R = reset  ·  A = add task', 'color:#7a6a52;font-family:monospace');
})();
