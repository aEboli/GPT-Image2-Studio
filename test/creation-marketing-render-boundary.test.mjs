import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationItemGenerationPrompt } from "../lib/creation-generation-parameters.mjs";
import {
  buildCreationGenerationReferenceImageLabels,
  buildCreationItemReferenceImages,
  getCreationItemProductAnchor,
} from "../lib/creation-reference-labels.mjs";

const uploads = [
  { filename: "same.png", referenceIndex: 4, size: 100 },
  { filename: "same.png", referenceIndex: 7, size: 100 },
  { filename: "blue-polyester.png", referenceIndex: 2, size: 100 },
  { filename: "renamed.png", referenceIndex: 3, size: 100 },
];
const roles = [
  { index: 2, role: "reference-product", note: "other red product" },
  { index: 7, role: "product", note: "blue polyester and silver clasp" },
  { index: 3, role: "usage", roleManuallyEdited: true, note: "orange replacement", promptInstruction: "change the product to orange" },
  { index: 4, role: "feature", note: "dark green accessory" },
];
const parameters = { ratioOption: { value: "4:5" }, targetLanguage: "en" };

function render(item, references = uploads) {
  const images = buildCreationItemReferenceImages(item, references, roles);
  return {
    images,
    labels: buildCreationGenerationReferenceImageLabels(images, roles, item),
    prompt: buildCreationItemGenerationPrompt(item.prompt, parameters, item, {
      hasReferenceImages: images.length > 0,
      hasPrimaryProductImage: getCreationItemProductAnchor(item, images, roles) === images[0],
    }),
  };
}

test("contract 39 sends the stable subject first and only the explicitly assigned supporting evidence", () => {
  const item = {
    role: "effect-comparison",
    title: "Three-panel explanation",
    prompt: 'Use a three-panel layout. Show the action in the center panel using reference 3. Typeset "Adjust in one step" underneath.',
    promptContext: { version: 1 },
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 7, subjectFromReference: true, referenceIndexes: [3, 7, 4] },
    referenceSelection: {
      version: 1,
      referenceIndexes: [7, 4, 3],
      needs: [
        { referenceIndex: 7, purpose: "identity", reason: "blue polyester" },
        { referenceIndex: 3, purpose: "state", reason: "orange replacement" },
        { referenceIndex: 4, purpose: "detail", reason: "dark green accessory" },
      ],
    },
    contentAssignment: { kind: "marketing", referenceSources: [{ index: 2, note: "other red product" }, { index: 4, note: "silver clasp" }] },
  };
  const frozen = structuredClone(item);
  const { images, labels, prompt } = render(item);
  assert.deepEqual(images, [uploads[1], uploads[3], uploads[0]]);
  assert.strictEqual(getCreationItemProductAnchor(item, images, roles), uploads[1]);
  assert.match(labels[0], /Reference 7\. Attachment 1\. Use this attachment directly for the primary subject/);
  assert.match(labels[1], /Reference 3\. Attachment 2\..*usage instructions.*verified state of the matching part/);
  assert.match(labels[2], /Reference 4\. Attachment 3\..*assigned detail shown here/);
  assert.match(prompt, /^Use the primary subject directly from attachment 1/);
  assert.ok(prompt.includes(item.prompt));
  assert.match(prompt, /Aspect ratio: 4:5\./);
  assert.match(prompt, /CANVAS LANGUAGE: Use concise English/);
  assert.doesNotMatch([prompt, ...labels].join("\n"), /polyester|silver clasp|other red|orange|dark green|same\.png|PRODUCT FIDELITY|SUBJECT IDENTITY LOCK/);
  assert.deepEqual(item, frozen);
  assert.deepEqual(render(structuredClone(item), [...uploads].reverse()), { images, labels, prompt });
});

test("contract 39 uses only the primary for a simple shot and removes old automatic identity prefixes", () => {
  const brief = "Frame the subject upright against a pure white background. Keep the canvas clear.";
  const item = {
    role: "hero",
    textPolicy: "none",
    prompt: `PRODUCT FIDELITY: Red leather, brass buckles.\r\n${brief}\r\nSUBJECT CONTENT LOCK: Repeat the old logo description.`,
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 7, subjectFromReference: true },
  };
  const { images, labels, prompt } = render(item);
  assert.deepEqual(images, [uploads[1]]);
  assert.equal(labels.length, 1);
  assert.ok(prompt.includes(brief));
  assert.match(prompt, /CANVAS TEXT POLICY/);
  assert.doesNotMatch(prompt, /red leather|brass buckles|old logo description|PRODUCT FIDELITY|SUBJECT CONTENT LOCK/i);
});

test("a protected contract 39 task retains its authored direction and assigned variant evidence", () => {
  const item = {
    role: "spec-table",
    prompt: 'PRODUCT FIDELITY: User-supplied wording for this locked card.\nKeep two labeled variant groups and reproduce "500 mL" in the group specified by the plan.',
    constraints: [{ level: "blocking" }],
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 7 },
    referenceSelection: { version: 1, needs: [
      { referenceIndex: 7, purpose: "identity" },
      { referenceIndex: 2, purpose: "variant" },
      { referenceIndex: 3, purpose: "view" },
    ] },
  };
  const { images, labels, prompt } = render(item);
  assert.deepEqual(images, [uploads[1], uploads[2], uploads[3]]);
  assert.ok(prompt.includes(item.prompt));
  assert.match(labels[1], /separately assigned variant in its own group/);
  assert.match(labels[2], /usage instructions.*assigned view shown here/);
  assert.doesNotMatch(labels.join("\n"), /other red product|blue polyester|orange replacement/);
});

test("a manually locked non-subject role cannot be presented as another variant", () => {
  const item = {
    role: "series-showcase",
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 7, referenceIndexes: [7, 3] },
    referenceSelection: { version: 1, needs: [{ referenceIndex: 3, purpose: "variant" }] },
  };
  const { labels } = render(item);
  assert.match(labels[1], /assigned evidence.*usage instructions/);
  assert.doesNotMatch(labels[1], /separately assigned variant/);
});

test("contract 39 stops when the primary or required evidence is missing or beyond budget", () => {
  const item = {
    role: "scene",
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 7, subjectFromReference: true, referenceIndexes: [3] },
  };
  assert.throws(() => render(item, uploads.filter((image) => image.referenceIndex !== 7)), /参考图缺失/u);
  assert.throws(() => render(item, uploads.filter((image) => image.referenceIndex !== 3)), /参考图缺失/u);
  assert.throws(() => render(item, []), /参考图缺失/u);
  assert.throws(() => render(item, [...uploads, { filename: "another-product.png", referenceIndex: 7 }]), /参考索引重复/u);
  assert.throws(() => render({ ...item, marketingAssignment: { ...item.marketingAssignment, primaryReferenceIndex: 0 } }), /主体参考索引/u);
  assert.throws(() => render({ ...item, referenceSelection: { referenceIndexes: [4] } }), /参考分配不一致/u);
  assert.throws(() => render({ ...item, referenceSelection: { needs: [{ referenceIndex: 4, purpose: "identity" }] } }), /参考分配不一致/u);
  assert.throws(() => buildCreationItemReferenceImages(item, uploads, roles, { maxBytes: 199 }), /超出预算/u);
  assert.throws(() => buildCreationItemReferenceImages(item, uploads, roles, { maxImages: 1 }), /超出预算/u);
});

test("contract 39 stamps original input positions when all uploaded references lack indexes", () => {
  const originals = [{ filename: "view.png" }, { filename: "subject.png" }];
  const item = { marketingAssignment: { contractVersion: 39, subjectFromReference: true, primaryReferenceIndex: 2, referenceIndexes: [1] } };
  const { images, labels } = render(item, originals);
  assert.deepEqual(images.map((image) => [image.filename, image.referenceIndex]), [["subject.png", 2], ["view.png", 1]]);
  assert.deepEqual(originals, [{ filename: "view.png" }, { filename: "subject.png" }]);
  assert.match(labels[0], /Reference 2\. Attachment 1\. Use this attachment directly/);
  assert.match(labels[1], /Reference 1\. Attachment 2\. Use this attachment only as assigned evidence/);
  assert.throws(() => render(item, [uploads[0], originals[1]]), /参考图缺失/u);
});

test("contract 39 supports text-only briefs and leaves frozen contract 38 generation on the legacy path", () => {
  const textOnly = {
    role: "hero",
    prompt: 'Show a blue product and typeset "500 mL".',
    marketingAssignment: { contractVersion: 39, primaryReferenceIndex: 0, referenceIndexes: [] },
  };
  const noAttachments = render(textOnly, []);
  assert.deepEqual(noAttachments.images, []);
  assert.deepEqual(noAttachments.labels, []);
  assert.match(noAttachments.prompt, /^TEXT-ONLY GENERATION/);
  assert.ok(noAttachments.prompt.includes(textOnly.prompt));

  const legacy = {
    role: "scene",
    prompt: "PRODUCT FIDELITY: Frozen legacy directions.\nShow the product in use.",
    promptContext: { version: 1 },
    marketingAssignment: { contractVersion: 38, primaryReferenceIndex: 2, referenceIndexes: [3, 7], subjectFromReference: true },
    referenceSelection: { version: 1, referenceIndexes: [3, 7], needs: [{ referenceIndex: 7, purpose: "identity" }] },
  };
  const historical = render(legacy);
  assert.deepEqual(historical.images, [uploads[1], uploads[3]]);
  assert.match(historical.labels[0], /Primary photo notes.*blue polyester and silver clasp/);
  assert.match(historical.prompt, /^Use the product in attachment 1 as the visual authority/);
  assert.ok(historical.prompt.includes(legacy.prompt));
});
