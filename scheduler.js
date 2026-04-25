/**
 * EcoCore — Energy-Efficient CPU Scheduling Algorithm
 * Implements: DVFS, Thermal-Aware Scheduling, Multi-Level Priority Queue, C-State Sleep
 */

'use strict';

// ── Constants ────────────────────────────────────────────────
const FREQ_LEVELS = [0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 3.2]; // GHz
const VOLT_LEVELS = [0.80, 0.88, 0.92, 0.96, 1.00, 1.08, 1.20]; // V
const POWER_COEFF = 2.2; // P ∝ C·f·V²  (simplified)
const TEMP_IDLE   = 32;   // °C at idle
const TEMP_THROTTLE = 85; // °C thermal throttle threshold
const TEMP_MAX    = 100;  // °C absolute max
const NUM_CORES   = 8;
const POWER_BUDGET = 15;  // Watts

// Priority levels
const PRIORITY = { REALTIME: 0, HIGH: 1, NORMAL: 2, BACKGROUND: 3 };
const PRIO_NAMES = ['Real-time', 'High', 'Normal', 'Background'];
const PRIO_COLORS = ['#c0392b', '#8b5a00', '#2d6a4f', '#7a6a52'];
const PRIO_TIME_SLICE = [Infinity, 80, 50, 20]; // ms

let taskIdCounter = 1;

// ── Task Factory ─────────────────────────────────────────────
function createTask(name, priority, burstMs, cpuLoad) {
  return {
    id: taskIdCounter++,
    name,
    priority,
    burstMs,          // total CPU time needed (ms)
    remainingMs: burstMs,
    cpuLoad,          // 0–1 utilization demand
    state: 'ready',   // ready | running | done
    assignedCore: -1,
    startTime: null,
    finishTime: null,
    waitMs: 0,
  };
}

// ── Core Model ───────────────────────────────────────────────
function createCore(id) {
  return {
    id,
    freqIdx: 0,       // index into FREQ_LEVELS
    cState: 6,        // C0=active … C6=deep sleep
    temperature: TEMP_IDLE + Math.random() * 8,
    utilization: 0,   // 0–1
    task: null,       // currently running task
    power: 0,         // watts
  };
}

// ── Scheduler State ──────────────────────────────────────────
class EcoScheduler {
  constructor() {
    this.cores = Array.from({ length: NUM_CORES }, (_, i) => createCore(i));
    this.queues = [[], [], [], []]; // one per priority level
    this.completedTasks = [];
    this.tickMs = 0;
    this.totalEnergyBaseline = 0; // energy if always max freq
    this.totalEnergyActual = 0;
    this.ganttLog = []; // { coreId, taskName, priority, start, end }
    this.listeners = {};
  }

  on(event, cb) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(cb);
  }
  emit(event, data) {
    (this.listeners[event] || []).forEach(cb => cb(data));
  }

  enqueue(task) {
    this.queues[task.priority].push(task);
    this.emit('task-added', task);
  }

  // ── DVFS: choose frequency for a core based on load & priority ──
  dvfsSelectFreq(core, task) {
    if (!task) return 0; // go to lowest, enter C-state

    let targetIdx;
    switch (task.priority) {
      case PRIORITY.REALTIME:    targetIdx = 6; break; // max always
      case PRIORITY.HIGH:        targetIdx = 4 + Math.round(task.cpuLoad * 2); break;
      case PRIORITY.NORMAL:      targetIdx = 2 + Math.round(task.cpuLoad * 3); break;
      case PRIORITY.BACKGROUND:  targetIdx = Math.round(task.cpuLoad * 2); break;
    }
    // Thermal throttling: reduce freq if core is hot
    if (core.temperature >= TEMP_THROTTLE) {
      targetIdx = Math.max(0, targetIdx - 2);
    }
    if (core.temperature >= TEMP_MAX - 5) {
      targetIdx = 0;
    }
    return Math.min(targetIdx, FREQ_LEVELS.length - 1);
  }

  // ── Thermal-Aware: pick the coolest available core ──
  selectCoreForTask(task) {
    // Filter idle or lowest-priority cores
    const candidates = this.cores.filter(c => !c.task || c.task.priority > task.priority);
    if (candidates.length === 0) return null;

    // Prefer coolest core
    candidates.sort((a, b) => {
      // If same temp bracket, prefer idle
      const aBusy = a.task ? 1 : 0, bBusy = b.task ? 1 : 0;
      if (a.temperature < TEMP_THROTTLE && b.temperature < TEMP_THROTTLE) {
        return aBusy - bBusy || a.temperature - b.temperature;
      }
      return a.temperature - b.temperature;
    });
    return candidates[0];
  }

  // ── Power calculation ──
  corePower(core) {
    if (!core.task) return 0.05; // leakage only
    const f = FREQ_LEVELS[core.freqIdx];
    const v = VOLT_LEVELS[core.freqIdx];
    return POWER_COEFF * core.utilization * f * v * v;
  }

  totalPower() {
    return this.cores.reduce((s, c) => s + c.power, 0);
  }

  // ── Tick: advance simulation by dt ms ──
  tick(dt) {
    this.tickMs += dt;

    // 1. Dequeue tasks onto free cores (thermal + priority aware)
    for (const core of this.cores) {
      if (!core.task) {
        // Highest-priority non-empty queue first
        for (let p = 0; p < 4; p++) {
          if (this.queues[p].length > 0) {
            const task = this.queues[p].shift();
            this.assignTask(core, task);
            break;
          }
        }
      }
    }

    // 2. Check if any running task should be preempted by higher-priority arrival
    for (let p = 0; p < 3; p++) {
      if (this.queues[p].length === 0) continue;
      const incoming = this.queues[p][0];
      // Find a core running lower-priority task
      const victim = this.cores.find(c => c.task && c.task.priority > p);
      if (victim) {
        const preempted = victim.task;
        preempted.state = 'ready';
        preempted.assignedCore = -1;
        this.queues[preempted.priority].unshift(preempted);
        this.queues[p].shift();
        this.assignTask(victim, incoming);
      }
    }

    // 3. Update each core
    for (const core of this.cores) {
      if (core.task) {
        const task = core.task;
        // DVFS
        core.freqIdx = this.dvfsSelectFreq(core, task);
        core.utilization = Math.min(1, task.cpuLoad * (FREQ_LEVELS[5] / FREQ_LEVELS[core.freqIdx]));
        core.cState = 0;

        // Advance task
        const speedup = FREQ_LEVELS[core.freqIdx] / FREQ_LEVELS[5];
        const effective = dt * speedup;
        task.remainingMs -= effective;

        if (task.remainingMs <= 0) {
          task.finishTime = this.tickMs;
          task.state = 'done';
          this.ganttLog.push({ coreId: core.id, taskName: task.name, priority: task.priority,
            start: task.startTime, end: this.tickMs });
          this.completedTasks.push(task);
          this.emit('task-done', task);
          core.task = null;
          core.utilization = 0;
          core.freqIdx = 0;

          // Immediately grab next queued task
          for (let p = 0; p < 4; p++) {
            if (this.queues[p].length > 0) {
              const next = this.queues[p].shift();
              this.assignTask(core, next);
              break;
            }
          }
        }
      } else {
        // Idle → deep sleep
        core.cState = 6;
        core.freqIdx = 0;
        core.utilization *= 0.85; // decay
      }

      // Thermal model
      this.updateTemperature(core, dt);
      core.power = this.corePower(core);

      // Energy tracking
      const baseP = POWER_COEFF * 1.0 * FREQ_LEVELS[6] * VOLT_LEVELS[6] * VOLT_LEVELS[6];
      this.totalEnergyBaseline += baseP * (dt / 1000);
      this.totalEnergyActual   += core.power * (dt / 1000);
    }

    // Wait time for queued tasks
    for (let p = 0; p < 4; p++) {
      this.queues[p].forEach(t => { t.waitMs += dt; });
    }

    this.emit('tick', { tickMs: this.tickMs });
  }

  updateTemperature(core, dt) {
    const targetTemp = core.task
      ? TEMP_IDLE + 20 + core.utilization * 55 * (FREQ_LEVELS[core.freqIdx] / FREQ_LEVELS[6])
      : TEMP_IDLE + Math.random() * 3;

    // Thermal mass (simple RC model)
    const tau = 800; // ms time constant
    core.temperature += (targetTemp - core.temperature) * (dt / tau);
    core.temperature = Math.max(TEMP_IDLE, Math.min(TEMP_MAX, core.temperature));

    // Thermal migration: if too hot and task is not realtime, push back to queue
    if (core.temperature > TEMP_THROTTLE && core.task && core.task.priority > PRIORITY.REALTIME) {
      const cooler = this.cores.find(c => !c.task && c.temperature < TEMP_THROTTLE - 10);
      if (cooler) {
        const t = core.task;
        core.task = null;
        core.utilization = 0;
        core.freqIdx = 0;
        this.assignTask(cooler, t);
      }
    }
  }

  assignTask(core, task) {
    core.task = task;
    task.state = 'running';
    task.assignedCore = core.id;
    task.startTime = task.startTime || this.tickMs;
    core.cState = 0;
    this.emit('task-assigned', { core, task });
  }

  get energySavingPct() {
    if (this.totalEnergyBaseline === 0) return 0;
    return Math.max(0, Math.round(
      (1 - this.totalEnergyActual / this.totalEnergyBaseline) * 100
    ));
  }

  get allQueued() {
    return this.queues.flat();
  }

  get avgFrequency() {
    const active = this.cores.filter(c => c.task);
    if (!active.length) return FREQ_LEVELS[0];
    const avg = active.reduce((s, c) => s + FREQ_LEVELS[c.freqIdx], 0) / active.length;
    return avg.toFixed(2);
  }

  get avgTemperature() {
    return (this.cores.reduce((s, c) => s + c.temperature, 0) / NUM_CORES).toFixed(1);
  }

  get throughput() {
    if (this.tickMs === 0) return 0;
    return (this.completedTasks.length / (this.tickMs / 1000)).toFixed(1);
  }

  reset() {
    this.cores = Array.from({ length: NUM_CORES }, (_, i) => createCore(i));
    this.queues = [[], [], [], []];
    this.completedTasks = [];
    this.tickMs = 0;
    this.totalEnergyBaseline = 0;
    this.totalEnergyActual = 0;
    this.ganttLog = [];
    taskIdCounter = 1;
    this.emit('reset', {});
  }
}

// ── Preset task sets ─────────────────────────────────────────
const TASK_PRESETS = [
  // Real-time
  () => createTask('IRQ-Handler',   PRIORITY.REALTIME,   30, 0.9),
  () => createTask('AudioStream',   PRIORITY.REALTIME,   80, 0.85),
  () => createTask('Sensor-Poll',   PRIORITY.REALTIME,   40, 0.7),
  // High
  () => createTask('UI-Render',     PRIORITY.HIGH,      150, 0.75),
  () => createTask('Network-IO',    PRIORITY.HIGH,      200, 0.6),
  () => createTask('Camera-Proc',   PRIORITY.HIGH,      180, 0.8),
  () => createTask('GPU-Transfer',  PRIORITY.HIGH,      120, 0.7),
  // Normal
  () => createTask('App-Logic',     PRIORITY.NORMAL,    300, 0.5),
  () => createTask('File-Write',    PRIORITY.NORMAL,    250, 0.4),
  () => createTask('HTTP-Parse',    PRIORITY.NORMAL,    200, 0.45),
  () => createTask('DB-Query',      PRIORITY.NORMAL,    400, 0.55),
  () => createTask('JSON-Parse',    PRIORITY.NORMAL,    160, 0.4),
  // Background
  () => createTask('GC-Sweep',      PRIORITY.BACKGROUND, 600, 0.3),
  () => createTask('Log-Flush',     PRIORITY.BACKGROUND, 400, 0.2),
  () => createTask('Telemetry',     PRIORITY.BACKGROUND, 500, 0.25),
  () => createTask('Cache-Evict',   PRIORITY.BACKGROUND, 350, 0.2),
];

function randomTask() {
  const preset = TASK_PRESETS[Math.floor(Math.random() * TASK_PRESETS.length)];
  return preset();
}

// Export
window.EcoScheduler = EcoScheduler;
window.PRIORITY = PRIORITY;
window.PRIO_NAMES = PRIO_NAMES;
window.PRIO_COLORS = PRIO_COLORS;
window.FREQ_LEVELS = FREQ_LEVELS;
window.VOLT_LEVELS = VOLT_LEVELS;
window.NUM_CORES = NUM_CORES;
window.POWER_BUDGET = POWER_BUDGET;
window.TEMP_THROTTLE = TEMP_THROTTLE;
window.randomTask = randomTask;
window.createTask = createTask;
