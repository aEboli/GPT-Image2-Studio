import test from "node:test";
import assert from "node:assert/strict";
import { buildCreationPlan, buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { buildCreationItemReferenceImages, buildCreationGenerationReferenceImageLabels } from "../lib/creation-reference-labels.mjs";
import { buildCreationItemGenerationPrompt } from "../lib/creation-generation-parameters.mjs";
import { applyCreationMarketingPlan, buildCreationMarketingContext } from "../lib/creation-marketing-plan.mjs";
import { normalizeCreationSetManifest } from "../lib/creation-store.mjs";
import { buildCreationRepairPlan } from "../lib/creation-repair.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";

const roles = [
  { index: 1, filename: "black.png", role: "product", note: "黑色手套，一双；手背有 HOT 标识。" },
  { index: 2, filename: "khaki.png", role: "reference-product", roleManuallyEdited: true, note: "卡其色手套，一双；控制器位于手背。" },
  { index: 3, filename: "black-size.png", role: "dimensions", note: "黑色款，长22cm，宽11cm。" },
  { index: 4, filename: "khaki-size.png", role: "dimensions", note: "卡其款，长20cm，宽10cm。" },
];
const images = roles.map((entry) => ({ filename: entry.filename, referenceIndex: entry.index }));
const subjects = [
  { id: "black", title: "黑色款", filenames: ["black.png"], referenceIndexes: [1], colorNames: ["black"] },
  { id: "khaki", title: "卡其款", filenames: ["khaki.png"], referenceIndexes: [2], colorNames: ["khaki"] },
];
const input = (extra = {}) => ({ productName: "电加热手套", referenceImageRoles: roles, skuSubjects: subjects, skuGenerationEnabled: true, selectedRoles: ["hero", "series-showcase", "size-capacity-fit"], ...extra });

test("营销规划上下文将默认保真约束限定在普通单款图", () => {
  const fixture = marketingPlanFixture(1);
  const data = { ...fixture.input, referenceImageRoles: roles, skuSubjects: subjects };
  const context = buildCreationMarketingContext(data, buildCreationPlan(data), images);
  assert.equal(context.primary_reference_index, 2);
  assert.match(context.prompt_contract.product_fidelity, /^PRODUCT FIDELITY: khaki\.png/);
  assert.match(context.prompt_contract.note, /用于普通单款图/);
  assert.match(context.prompt_contract.note, /variant-comparison、dimension-fit、spec-table 按各款原图保真/);
  assert.equal(context.prompt_contract.subject_lock, undefined);
});

test("卡其参考主体只约束普通主商品，不替换黑色 SKU 的提示词和实际原图", () => {
  const plan = buildCreationPlan(input());
  const hero = plan.items.find((item) => item.role === "hero");
  const black = plan.items.find((item) => item.skuSubject?.id === "black");
  assert.match(hero.prompt, /PRODUCT FIDELITY: khaki\.png/);
  assert.match(black.prompt, /PRODUCT FIDELITY: black\.png is this SKU's primary product reference/);
  assert.doesNotMatch(black.prompt, /one set-wide product identity|khaki\.png is/);
  const selected = buildCreationItemReferenceImages(black, images, plan.referenceImageRoles);
  assert.deepEqual(selected.map((image) => image.filename), ["black.png"]);
  const labels = buildCreationGenerationReferenceImageLabels(selected, plan.referenceImageRoles, black);
  assert.match(labels[0], /Product identity;/);
});

test("有智能分析时多款图仍发送每个商品来源，不因空事实分配丢掉另一款", () => {
  const plan = buildCreationPlan(input({ selectedRoles: [], imageCount: 18, productInsights: {
    confirmed_facts: [
      { id: "black", text: "黑色手套掌面防滑", kind: "appearance", source: "reference", reference_indexes: [1] },
      { id: "khaki", text: "卡其手套手背控制器", kind: "appearance", source: "reference", reference_indexes: [2] },
    ], selling_points: [], pain_points: [], usage_scenarios: [],
  } }));
  const item = plan.items.find((entry) => entry.role === "series-showcase");
  assert.equal(item.contentAssignment.kind, "variants");
  const selected = buildCreationItemReferenceImages(item, images, plan.referenceImageRoles);
  assert.deepEqual(selected.map((image) => image.filename), ["khaki.png", "black.png"]);
});

test("已知两张SKU图即使缺少可靠颜色标签也不会被提示词误报没有多款资料", () => {
  const filenames = ["SKU-A.png", "SKU-B.png"];
  const skuSubjects = subjects.map((subject, index) => ({ id: filenames[index], title: filenames[index], filenames: [filenames[index]], referenceIndexes: subject.referenceIndexes, note: "一双手套；原图保留。" }));
  const referenceImageRoles = roles.map((role, index) => ({ ...role, filename: filenames[index] || role.filename, note: "一双手套；原图保留。" }));
  const plan = buildCreationPlan(input({ skuSubjects, referenceImageRoles }));
  const item = plan.items.find((entry) => entry.role === "series-showcase");
  assert.doesNotMatch(item.prompt, /no verified multi-variant list/);
  assert.match(item.prompt, /supplied SKU reference images/);
});

for (const [role, type] of [["series-showcase", "variant-comparison"], ["size-capacity-fit", "dimension-fit"], ["spec-table", "spec-table"]]) {
  test(`AI ${role} 的前缀与参考标签允许逐款来源，不被普通主体锁覆盖`, () => {
    const fixture = marketingPlanFixture(1);
    const base = buildCreationPlan({ ...fixture.input, referenceImageRoles: roles, skuSubjects: subjects });
    fixture.payload.items[0].image_type = type;
    fixture.payload.items[0].reference_indexes = [2, 1];
    const plan = applyCreationMarketingPlan(base, fixture.payload, { count: 1, referenceCount: 4, primaryIndex: 2 });
    const item = plan.items[0];
    assert.match(item.prompt, /^PRODUCT FIDELITY: khaki\.png is the default product reference/);
    assert.doesNotMatch(item.prompt, /defines identity and part count across every panel/);
    const selected = buildCreationItemReferenceImages(item, images, plan.referenceImageRoles);
    const labels = buildCreationGenerationReferenceImageLabels(selected, plan.referenceImageRoles, item);
    assert.equal(labels.filter((label) => /Supplied variant identity reference/.test(label)).length, 2);
  });
}

test("冻结、保存和补图延续普通主参考与独立SKU来源的各自边界", () => {
  const plan = buildCreationPlan(input());
  const frozen = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(plan) });
  const saved = normalizeCreationSetManifest({ ...plan, setId: "subject-boundary-regression", effectivePlan: frozen });
  const repair = buildCreationRepairPlan(saved);
  for (const candidate of [frozen, saved, repair]) {
    const hero = candidate.items.find((item) => item.role === "hero");
    const black = candidate.items.find((item) => item.skuSubject?.id === "black");
    assert.match(hero.prompt, /PRODUCT FIDELITY: khaki\.png/);
    assert.match(black.prompt, /PRODUCT FIDELITY: black\.png/);
    assert.deepEqual(buildCreationItemReferenceImages(black, images, candidate.referenceImageRoles).map((image) => image.filename), ["black.png"]);
  }
});

test("多款式图保留已提供的黑色和卡其两种商品，不被全套数量和配色锁压成单款", () => {
  const plan = buildCreationPlan(input());
  const item = plan.items.find((entry) => entry.role === "series-showcase");
  assert.ok(item);
  assert.match(item.prompt, /each (?:supplied |verified )?variant.*(?:own|matching).*reference/i);
  assert.doesNotMatch(item.prompt, /defines identity and part count across every panel/);
  const selected = buildCreationItemReferenceImages(item, images, plan.referenceImageRoles);
  assert.ok(selected.some((image) => image.filename === "black.png"));
  assert.ok(selected.some((image) => image.filename === "khaki.png"));
  const labels = buildCreationGenerationReferenceImageLabels(selected, plan.referenceImageRoles, { ...item, promptContext: { version: 1 } });
  assert.ok(labels.some((label) => /black\.png.*(?:variant|Variant)/.test(label)));
});

test("同名的独立 SKU 通过稳定索引锁定本款原图", () => {
  const uploads = [
    { filename: "same.png", referenceIndex: 1 },
    { filename: "same.png", referenceIndex: 2 },
    { filename: "texture.png", referenceIndex: 3 },
  ];
  const uploadRoles = [
    { filename: "same.png", index: 1, role: "reference-product" },
    { filename: "same.png", index: 2, role: "product" },
    { filename: "texture.png", index: 3, role: "material" },
  ];
  const item = {
    role: "sku",
    skuSubject: { filenames: ["same.png"], referenceIndexes: [2] },
    skuSupportingReferenceRoles: ["material"],
    promptContext: { version: 1 },
  };
  const selected = buildCreationItemReferenceImages(item, uploads, uploadRoles);
  assert.deepEqual(selected, [uploads[1], uploads[2]]);
  const labels = buildCreationGenerationReferenceImageLabels(selected, uploadRoles, item);
  assert.match(labels[0], /Reference 2: .*Attachment 1\. Product identity;/);
  assert.match(labels[1], /Attachment 2\. Supporting material facts only/);
});

test("历史 AI 套图把冻结的主体放在第一个实际附件，保留原始参考图编号", () => {
  const item = {
    role: "scene",
    promptContext: { version: 1 },
    marketingAssignment: { referenceIndexes: [3, 2] },
    referenceSelection: {
      version: 1,
      referenceIndexes: [3, 2],
      needs: [{ referenceIndex: 2, purpose: "identity", reason: "本款商品" }],
    },
  };
  const selected = buildCreationItemReferenceImages(item, images, roles);
  assert.deepEqual(selected, [images[1], images[2]]);
  assert.deepEqual(item.referenceSelection.referenceIndexes, [3, 2]);
  const labels = buildCreationGenerationReferenceImageLabels(selected, roles, item);
  assert.match(labels[0], /Reference 2: .*Attachment 1\. Product identity;/);
  assert.match(labels[1], /Reference 3: .*Attachment 2\./);
  const legacyImages = images.map(({ filename }) => ({ filename }));
  const legacySelected = buildCreationItemReferenceImages(item, legacyImages, roles);
  assert.deepEqual(legacySelected, [legacyImages[1], legacyImages[2]]);
  assert.match(buildCreationGenerationReferenceImageLabels(legacySelected, roles, item)[0], /Attachment 1\. Product identity;/);
});

test("直接生成的历史主图引用以实际附件为准，未标注的首图也有主体身份", () => {
  const item = { role: "hero" };
  const selected = buildCreationItemReferenceImages(item, images);
  assert.deepEqual(selected, [images[0]]);
  const labels = buildCreationGenerationReferenceImageLabels(selected, [], item);
  assert.match(labels[0], /Reference 1: .*Attachment 1\. Primary product identity anchor/);
});

test("有稳定索引的同名辅助图不会继承另一张上传图的角色说明", () => {
  const uploads = [{ filename: "same.png", referenceIndex: 1 }, { filename: "same.png", referenceIndex: 3 }];
  const roleData = [{ filename: "same.png", index: 1, role: "reference-product", note: "primary-only detail" }];
  const labels = buildCreationGenerationReferenceImageLabels(uploads, roleData, { role: "product-detail", promptContext: { version: 1 } });
  assert.match(labels[1], /^Reference 3: .*Attachment 2\. Supporting reference facts only/);
  assert.doesNotMatch(labels[1], /product evidence|primary-only detail/);
});

test("同一运行时保真约束优先于创意描述，并放行多款式构图", () => {
  const frozen = "PRODUCT FIDELITY: khaki.png is the product.\nStage the product in a ski lodge with side lighting.";
  for (const role of ["hero", "scene", "sku"]) {
    const finalPrompt = buildCreationItemGenerationPrompt(frozen, {}, { role }, { hasPrimaryProductImage: true });
    assert.match(finalPrompt, /^Use the product in attachment 1 as the visual authority for this shot\./);
    assert.match(finalPrompt, /assigned state reference/);
    assert.match(finalPrompt, /Check each visible piece separately/);
    assert.match(finalPrompt, /Keep every component and marking on the correct piece and surface/);
    assert.match(finalPrompt, /Keep the planned crop, pose and subject count/);
    assert.ok(finalPrompt.includes(frozen));
    assert.equal([...finalPrompt.matchAll(/PRODUCT FIDELITY:/g)].length, 1);
  }
  const historical = buildCreationItemGenerationPrompt("Follow the old scene brief.", {}, { role: "scene" }, { hasPrimaryProductImage: true });
  assert.match(historical, /^Use the product in attachment 1/);
  assert.match(historical, /Follow the old scene brief\./);
  const variants = buildCreationItemGenerationPrompt(frozen, {}, { role: "series-showcase" }, { hasPrimaryProductImage: true });
  assert.ok(variants.startsWith(frozen));
  const textOnly = buildCreationItemGenerationPrompt(frozen, {}, { role: "hero" }, { hasReferenceImages: false });
  assert.doesNotMatch(textOnly, /the product in attachment 1/);
});

test("主体附件的保真说明以该原图的可见结构为准", () => {
  const roleData = [
    { index: 1, filename: images[0].filename, role: "product", note: "Two gloves, a wrist controller and HOT mark on each." },
    { index: 2, filename: images[1].filename, role: "feature" },
  ];
  const item = {
    role: "scene",
    promptContext: { version: 1 },
    contentAssignment: { referenceSources: [{ index: 1, note: "Auxiliary ad text and other variant" }] },
    referenceSelection: { version: 1, needs: [{ referenceIndex: 1, purpose: "identity" }] },
  };
  const labels = buildCreationGenerationReferenceImageLabels(images.slice(0, 2), roleData, item);
  assert.match(labels[0], /a wrist controller and HOT mark on each/);
  assert.doesNotMatch(labels[0], /Auxiliary ad text and other variant/);
});
