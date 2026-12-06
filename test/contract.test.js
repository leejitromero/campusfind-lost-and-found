import { test } from "node:test";
import assert from "node:assert/strict";
const { claimFields } = await import(
  process.env.FEATURE_TARGET === "before"
    ? "../ai-slop/feature.js"
    : "../src/utils/validation.js"
);
const valid = {
  answer_one: "A special blue label inside.",
  answer_two: "A folded timetable in the pocket.",
  proof: "I can show my dated purchase photo.",
};
test("shared contract accepts complete ownership evidence", () =>
  assert.deepEqual(claimFields(valid), valid));
test("shared contract rejects a missing first ownership answer", () =>
  assert.throws(() => claimFields({ ...valid, answer_one: "" })));
test("shared contract rejects a missing second ownership answer", () =>
  assert.throws(() => claimFields({ ...valid, answer_two: "" })));
test("shared contract rejects vague proof", () =>
  assert.throws(() => claimFields({ ...valid, proof: "mine" })));
test("shared contract rejects non-string evidence", () =>
  assert.throws(() =>
    claimFields({ ...valid, answer_one: { text: "anything" } }),
  ));
test("shared contract trims surrounding whitespace", () =>
  assert.equal(
    claimFields({ ...valid, answer_one: "  A special blue label inside.  " })
      .answer_one,
    valid.answer_one,
  ));
