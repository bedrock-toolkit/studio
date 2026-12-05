import assert from "node:assert/strict";
import { namespace, runSkill } from "../../engine.js";

const turns = [{ start: 0, end: 1.125, speaker: "A", text: "Één keer." },
               { start: 5.25, speaker: "B", text: "Één keer." },
               { start: null, speaker: null, text: "No clock\nfor this." },
               { start: 2, end: 2.00001, speaker: null, text: "Submillisecond." }];
const input = { id: "urn:fixture:turns", type: namespace + "SpeakerTurns", value: { turns } };
const keep = async index => (await runSkill("quotes", input, { options: { index } })).value.quotes[0];
assert.deepEqual(await keep(0), { ...turns[0], sourceIndex: 0,
  textSelector: { type: "TextQuoteSelector", exact: turns[0].text }, timeFragment: "t=npt:0.000,1.125" });
assert.deepEqual(await keep(1), { ...turns[1], sourceIndex: 1,
  textSelector: { type: "TextQuoteSelector", exact: turns[1].text }, timeFragment: "t=npt:5.250" });
assert.deepEqual(await keep(2), { ...turns[2], sourceIndex: 2, textSelector: { type: "TextQuoteSelector", exact: turns[2].text } });
assert.equal((await keep(3)).timeFragment, undefined);
for (const index of [-1, 4, "0", 0.5]) await assert.rejects(keep(index), /Choose a transcript part/);
await assert.rejects(runSkill("quotes", input, { signal: AbortSignal.abort() }), { name: "AbortError" });
console.log("Passed source and media fragment fixtures through the Studio engine.");
