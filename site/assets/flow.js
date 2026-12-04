// All tracks share one clock so a method's outgoing signal follows its fill.
const board = document.querySelector(".flow-board");
const control = board.querySelector(".motion-control");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const cycle = 15000;
const methodsStart = 5000;
const processingTimes = {
  transcription: 5200,
  intonation: 3600,
  screenshots: 1600,
  gestures: 4200,
  questions: 2800,
};

const animations = [];
function track(element, frames) {
  const keyframes = frames.map(([time, properties]) => ({
    ...properties,
    offset: time / cycle,
  }));
  const animation = element.animate(keyframes, { duration: cycle, iterations: Infinity });
  animation.pause();
  animations.push(animation);
}

function signal(path, start, end) {
  const hidden = { strokeDashoffset: 13, opacity: 0 };
  const arrived = { strokeDashoffset: -101, opacity: 0 };
  track(path, [
    [0, hidden],
    [start, hidden],
    [start + 160, { strokeDashoffset: 5, opacity: 1 }],
    [end - 160, { strokeDashoffset: -93, opacity: 1 }],
    [end, arrived],
    [cycle, arrived],
  ]);
}

signal(board.querySelector(".signal.input"), 500, 2200);
for (const path of board.querySelectorAll(".signal.branch")) signal(path, 2400, methodsStart);

for (const fill of board.querySelectorAll(".charge")) {
  const method = fill.dataset.method;
  const ready = methodsStart + processingTimes[method];
  const empty = { transform: "scaleX(0)", opacity: 0.95 };
  const full = { transform: "scaleX(1)", opacity: 0.95 };
  track(fill, [
    [0, empty],
    [methodsStart, empty],
    [ready, full],
    [12900, full],
    [13800, { transform: "scaleX(1)", opacity: 0 }],
    [cycle, { transform: "scaleX(0)", opacity: 0 }],
  ]);
  signal(board.querySelector(`[data-result="${method}"]`), ready, ready + 2200);
}

track(board.querySelector(".output .face"), [
  [0, { strokeWidth: 1.15 }],
  [12400, { strokeWidth: 1.15 }],
  [12700, { strokeWidth: 3 }],
  [13400, { strokeWidth: 3 }],
  [13800, { strokeWidth: 1.15 }],
  [cycle, { strokeWidth: 1.15 }],
]);

let inView = false;
let paused = false;
function updatePlayback() {
  control.hidden = reducedMotion.matches;
  const running = inView && !document.hidden && !paused && !reducedMotion.matches;
  for (const animation of animations) {
    if (running) animation.play();
    else animation.pause();
    if (reducedMotion.matches) animation.currentTime = 0;
  }
}

control.addEventListener("click", () => {
  paused = !paused;
  const label = paused ? "Resume animation" : "Pause animation";
  control.setAttribute("aria-label", label);
  control.title = label;
  control.classList.toggle("paused", paused);
  updatePlayback();
});
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting;
  updatePlayback();
}).observe(board);
document.addEventListener("visibilitychange", updatePlayback);
reducedMotion.addEventListener("change", updatePlayback);
updatePlayback();
