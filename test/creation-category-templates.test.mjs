import test from "node:test";
import assert from "node:assert/strict";

import * as catalog from "../lib/creation-category-templates.mjs";

const {
  CREATION_CATEGORY_TEMPLATE_OPTIONS,
  getCreationCategoryChildren,
  getCreationCategoryNode,
  findCreationIndustryTemplateMatch,
  findCreationIndustryTemplateProductNameMatch,
  normalizeCreationIndustryTemplate,
  searchCreationIndustryTemplates,
} = catalog;

test("the SHEIN category tree includes every node in source order and allows only leaf templates", () => {
  assert.equal(CREATION_CATEGORY_TEMPLATE_OPTIONS.length, 6314);
  const levels = [0, 0, 0, 0];
  const leafLevels = [0, 0, 0, 0];
  const ids = new Set();

  function visit(parentId, parentPath = "", level = 1) {
    for (const node of getCreationCategoryChildren(parentId)) {
      assert.equal(node.parentId, parentId);
      assert.equal(node.level, level);
      assert.equal(node.categoryPath, parentPath ? parentPath + " > " + node.label : node.label);
      assert.equal(ids.has(node.id), false, node.id);
      ids.add(node.id);
      levels[level - 1] += 1;

      const selected = normalizeCreationIndustryTemplate("category:" + node.id);
      if (node.isLeaf) {
        leafLevels[level - 1] += 1;
        assert.equal(selected.code, node.id);
        assert.equal(selected.parentId, parentId);
        assert.equal(selected.label, node.label);
        assert.equal(selected.categoryPath, node.categoryPath);
        assert.deepEqual(getCreationCategoryChildren(node.id), []);
      } else {
        assert.equal(selected.value, "general");
        visit(node.id, node.categoryPath, level + 1);
      }
    }
  }

  assert.equal(getCreationCategoryChildren()[0].label, "鞋子");
  visit("0");
  assert.equal(ids.size, 7227);
  assert.deepEqual(levels, [18, 175, 1620, 5414]);
  assert.deepEqual(leafLevels, [0, 1, 899, 5414]);
});

test("two, three and four-level leaves use the real SHEIN category ID and name", () => {
  for (const [id, label, categoryPath] of [
    ["6450", "怀表&挂表", "珠宝和手表 > 怀表&挂表"],
    ["5644", "热水器配件", "家电产品 > 大家电 > 热水器配件"],
    ["1748", "女士及踝靴和短靴", "鞋子 > 女士鞋子 > 女士时尚靴子 > 女士及踝靴和短靴"],
  ]) {
    const template = normalizeCreationIndustryTemplate(id);
    assert.equal(template.value, "category:" + id);
    assert.equal(template.label, label);
    assert.equal(template.categoryPath, categoryPath);
    assert.ok(template.promptInstruction.includes(categoryPath));
    assert.ok(template.rolePreset.length > 0);
  }
});

test("SHEIN sibling groups with the same name retain separate child lists", () => {
  const duplicateGroups = getCreationCategoryChildren("4426").filter(({ label }) => label === "球拍运动配件");
  assert.deepEqual(duplicateGroups.map(({ id }) => id), ["5540", "8817"]);
  assert.ok(duplicateGroups.every(({ hasDuplicateName }) => hasDuplicateName));
  for (const group of duplicateGroups) {
    assert.equal(getCreationCategoryNode(group.id), group);
    const children = getCreationCategoryChildren(group.id);
    assert.ok(children.length > 0);
    assert.ok(children.every(({ parentId }) => parentId === group.id));
  }
});

test("manual category search supports leaf labels, parent names, SHEIN paths and exact IDs", () => {
  const options = { includeBase: false };
  for (const term of ["口红", "美容&健康 / 化妆品 / 唇部 / 口红", "2047", "CATEGORY:2047"]) {
    assert.equal(searchCreationIndustryTemplates(term, options)[0].value, "category:2047", term);
  }
  assert.deepEqual(searchCreationIndustryTemplates("2047", options).map(({ code }) => code), ["2047"]);
  assert.deepEqual(searchCreationIndustryTemplates("3293", options), []);
  assert.ok(searchCreationIndustryTemplates("唇部", options).some(({ code }) => code === "2047"));
  assert.ok(searchCreationIndustryTemplates("美容&健康 > 化妆品", options).some(({ code }) => code === "2047"));
  assert.equal(searchCreationIndustryTemplates("热水器配件", options)[0].value, "category:5644");
  assert.equal(searchCreationIndustryTemplates("怀表&挂表", options)[0].value, "category:6450");
});

test("previous catalogue IDs no longer resolve in the active catalogue", () => {
  for (const oldCode of ["C06-001-001-001", "C10-006-001-005", "C15-001-004-002"]) {
    assert.equal(normalizeCreationIndustryTemplate("category:" + oldCode).value, "general");
    assert.deepEqual(searchCreationIndustryTemplates(oldCode, { includeBase: false }), []);
    assert.equal(findCreationIndustryTemplateMatch(oldCode), null);
  }
});

test("reference matching requires a clear SHEIN leaf identity", () => {
  assert.equal(findCreationIndustryTemplateProductNameMatch("发箍")?.template.value, "category:1778");
  assert.equal(findCreationIndustryTemplateMatch("6450")?.template.value, "category:6450");
  assert.equal(findCreationIndustryTemplateMatch("珠宝和手表 怀表&挂表")?.template.value, "category:6450");
  assert.equal(findCreationIndustryTemplateMatch("手机支架"), null);
  assert.equal(findCreationIndustryTemplateMatch("运动&户外 / 骑行 / 自行车配件 / 手机支架")?.template.value, "category:5493");
  for (const input of ["钢琴支架", "长毛绒猫耳发箍", "发箍收纳架", "1778", "货号 1778", "产品 56440", "苹果手机", "智能手机"]) {
    assert.equal(findCreationIndustryTemplateProductNameMatch(input), null, input);
  }
});

test("motorcycle goggle aliases use SHEIN's listed leaf", () => {
  for (const term of ["15181", "摩托车护目镜", "汽车用品 / 摩托车及装备配件 / 摩托车防护配件 / 摩托车护目镜"]) {
    assert.equal(searchCreationIndustryTemplates(term, { includeBase: false })[0].value, "category:15181", term);
  }
  assert.equal(findCreationIndustryTemplateMatch("复古摩托车骑行风镜")?.template.value, "category:15181");
  assert.equal(findCreationIndustryTemplateMatch("复古摩托车骑行护目镜")?.template.value, "category:15181");
  assert.equal(findCreationIndustryTemplateMatch("复古风镜"), null);
  assert.equal(findCreationIndustryTemplateMatch("护目镜"), null);
  assert.equal(findCreationIndustryTemplateMatch("工具&家装 / 安防劳保 / 个人防护装备 / 护目镜")?.template.value, "category:7844");
});

test("all SHEIN templates have prompt guidance and category-appropriate role presets", () => {
  const lipstick = normalizeCreationIndustryTemplate("2047");
  assert.ok(lipstick.detailHints.includes("膏体切面"));
  assert.match(lipstick.rolePromptInstructions["product-detail"], /lipstick bullet/);
  const keyboard = normalizeCreationIndustryTemplate("2273");
  assert.deepEqual(keyboard.rolePreset.slice(0, 3), ["hero", "benefit", "size-capacity-fit"]);
  assert.ok(keyboard.avoidHints.includes("不要伪造系统 UI"));
  const toyPhone = normalizeCreationIndustryTemplate("7551");
  assert.equal(toyPhone.sceneHints.includes("夜景拍摄场景"), false);

  for (const template of CREATION_CATEGORY_TEMPLATE_OPTIONS) {
    for (const field of ["sceneHints", "detailHints", "avoidHints", "rolePreset"]) {
      assert.ok(template[field].length > 0, template.value + " " + field);
    }
    assert.ok(Object.keys(template.rolePromptInstructions).length > 0, template.value);
  }
});
