// The schematic stays readable without motion or JavaScript.
const board = document.querySelector(".flow-board");
const replay = board.querySelector(".replay");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

function playFlow() {
  board.classList.remove("playing");
  if (motion.matches) return;
  // Flush the previous animation so replay also works during a run.
  board.getBoundingClientRect();
  board.classList.add("playing");
}

const firstView = new IntersectionObserver(
  ([entry]) => {
    if (entry.isIntersecting) {
      playFlow();
      firstView.unobserve(board);
    }
  },
  { threshold: 0.6 },
);

function updateMotion() {
  board.classList.remove("playing");
  replay.hidden = motion.matches;
  firstView.unobserve(board);
  if (!motion.matches) firstView.observe(board);
}

replay.addEventListener("click", () => {
  firstView.unobserve(board);
  playFlow();
});
motion.addEventListener("change", updateMotion);
updateMotion();
