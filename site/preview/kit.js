const samples = {
  travel: `[00:00] Interviewer: Walk me through the last time you changed trains.
[00:05] Participant: I take a screenshot so I can find the platform again.
Sometimes the signal drops halfway down the stairs.
[00:16] Interviewer: What did you do when that happened?
[00:21] Participant: I went back to the board. The screenshot still had the old platform.`,
  library: `[00:00] Interviewer: Tell me about picking up your last library hold.
[00:06] Participant: I had the email open, but I couldn't see which shelf to go to.
[00:14] Interviewer: How did you find the book?
[00:18] Participant: The librarian showed me the code on the slip.
I wrote it on my hand for next time.`,
};

// The bundled samples use [mm:ss] Speaker: text, with optional continuation lines.
function splitTurns(transcript) {
  const turns = [];
  for (const line of transcript.split("\n")) {
    const header = /^\[(\d{2}:\d{2})\] ([^:]+): (.*)$/.exec(line);
    if (header) {
      const [, time, speaker, text] = header;
      turns.push({ time, speaker, text });
    } else if (turns.length) {
      turns.at(-1).text += "\n" + line;
    }
  }
  return turns;
}

const byId = (id) => document.getElementById(id);
const sample = byId("sample");
const list = byId("turns");
let selectedButton;

function clearKit() {
  byId("original").textContent = samples[sample.value];
  list.replaceChildren();
  byId("results").hidden = true;
  byId("quote-panel").hidden = true;
  byId("reset").hidden = true;
  byId("run").hidden = false;
  byId("quote").textContent = "";
  byId("citation").textContent = "";
  byId("status").textContent = "";
  selectedButton = undefined;
}

function keepTurn(turn, button) {
  if (selectedButton) {
    selectedButton.removeAttribute("aria-current");
    selectedButton.textContent = "Keep quote";
  }
  selectedButton = button;
  button.setAttribute("aria-current", "true");
  button.textContent = "View kept quote";
  byId("quote").textContent = turn.text;
  byId("citation").textContent = [sample.selectedOptions[0].text, turn.speaker, turn.time].join(
    " · ",
  );
  byId("quote-panel").hidden = false;
  byId("quote-title").focus();
}

function turnRow(turn, index) {
  const row = document.createElement("li");
  const label = document.createElement("small");
  label.id = "turn-label-" + index;
  label.textContent = turn.time + " · " + turn.speaker;
  const words = document.createElement("p");
  words.textContent = turn.text;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Keep quote";
  button.setAttribute("aria-describedby", label.id);
  button.addEventListener("click", () => keepTurn(turn, button));
  row.append(label, words, button);
  return row;
}

sample.addEventListener("change", clearKit);
byId("run").addEventListener("click", () => {
  const turns = splitTurns(byId("original").textContent);
  if (!turns.length) {
    byId("status").textContent =
      "No labelled speaker turns found. Reset the kit to restore this sample or choose the other interview.";
    byId("reset").hidden = false;
    return;
  }
  list.replaceChildren(...turns.map(turnRow));
  byId("results").hidden = false;
  byId("reset").hidden = false;
  byId("run").hidden = true;
  byId("status").textContent = turns.length + " speaker turns ready to review.";
  byId("result-title").focus();
});
byId("context").addEventListener("click", () => selectedButton?.focus());
byId("reset").addEventListener("click", () => {
  clearKit();
  byId("status").textContent = "Kit reset. The original transcript is ready.";
  byId("run").focus();
});
sample.selectedIndex = 0;
clearKit();
byId("sample-panel").hidden = false;
byId("kit-fallback").hidden = true;
