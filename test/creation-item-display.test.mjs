import assert from "node:assert/strict";
import test from "node:test";

import { getCreationItemCardTitle, getCreationItemDisplayTitle, getCreationItemMarketingBriefRows, isCreationTargetShopperResonanceItem } from "../lib/creation-item-display.mjs";
import * as browserDisplay from "../public/lib/creation-item-display.mjs";

test("creation cards display the planned functional role alongside the stored title", () => {
  const item = { title: "露指开口与全指热区同台", marketingAssignment: { creativeBrief: {
    visual_form: "functional-render", functional_role: "fusion",
  } } };
  assert.equal(getCreationItemCardTitle(item), "信息融合图 · 露指开口与全指热区同台");
  assert.equal(getCreationItemCardTitle({ ...item, title: "信息融合图" }), "信息融合图");
  item.marketingAssignment.creativeBrief.functional_role = "independent";
  item.title = "马勒扣件上的五指热区";
  assert.equal(getCreationItemCardTitle(item), "功能渲染图 · 马勒扣件上的五指热区");
  assert.equal(getCreationItemDisplayTitle(item), "马勒扣件上的五指热区");
  item.marketingAssignment.creativeBrief.visual_form = "macro-evidence";
  assert.equal(getCreationItemCardTitle(item), "马勒扣件上的五指热区");
});

test("legacy second benefit slot is displayed as target-shopper resonance", () => {
  const item = {
    itemId: "universal:benefit-proof",
    slotIndex: 2,
    role: "usage-suggestion",
    imageType: "usage-demo",
    title: "卖点图",
  };

  assert.equal(isCreationTargetShopperResonanceItem(item), true);
  assert.equal(getCreationItemDisplayTitle(item), "目标人群共鸣图");
  assert.equal(item.title, "卖点图");
});

test("legacy benefit role labels are migrated without changing stored data", () => {
  const item = { itemId: "2-benefit", slotIndex: 2, role: "benefit", imageType: "benefit-proof", title: "核心信息融合图" };

  assert.equal(getCreationItemDisplayTitle(item), "目标人群共鸣图");
  assert.equal(item.title, "核心信息融合图");
});

test("the later selling-point slot remains a selling-point image", () => {
  const item = { itemId: "universal:selling-point-stack", slotIndex: 16, role: "usage-suggestion", imageType: "selling-point-stack", title: "卖点图" };

  assert.equal(isCreationTargetShopperResonanceItem(item), false);
  assert.equal(getCreationItemDisplayTitle(item), "卖点图");
});

test("contract 39 presents the authored title, panel evidence and exact copy in both display modules", () => {
  const item = {
    itemId: "2-benefit",
    slotIndex: 2,
    role: "benefit",
    title: "停车后怎么用手机",
    marketingAssignment: {
      contractVersion: 39,
      creativeBrief: {
        functional_role: "fusion",
        visual_form: "functional-render",
        buyer_question: "需要脱下商品才能操作手机吗？",
        layout: "上大下二",
        new_information: "闭合、翻指与点屏的操作顺序。",
        panels: [
          { position: "上方", visual: "保持闭合", reference_indexes: [2], copy: [
            { text: "Keep closed", position: "格内顶部", fact_ids: ["closed-state"] },
          ] },
          { position: "左下", visual: "打开指套", reference_indexes: [2, 5], copy: [
            { text: "Flip open", position: "格内左侧", fact_ids: ["open-state"] },
            { text: "While stopped", position: "格内底部", fact_ids: ["stop-to-use"] },
          ] },
          { position: "右下", visual: "点按屏幕", reference_indexes: [6], copy: [] },
        ],
        canvas_copy: [{ text: "Use your phone", position: "顶部", fact_ids: ["phone-use"] }],
      },
    },
  };
  const before = structuredClone(item);
  const expectedRows = [
    ["购买问题", "需要脱下商品才能操作手机吗？"],
    ["版式", "上大下二"],
    ["新增信息", "闭合、翻指与点屏的操作顺序。"],
    ["分格 1", "上方 · 保持闭合 · 参考图 2 · 格内顶部 · 「Keep closed」"],
    ["分格 2", "左下 · 打开指套 · 参考图 2、图 5 · 格内左侧 · 「Flip open」 · 格内底部 · 「While stopped」"],
    ["分格 3", "右下 · 点按屏幕 · 参考图 6"],
    ["画布文案", "顶部 · 「Use your phone」"],
  ];

  assert.equal(getCreationItemDisplayTitle(item), "停车后怎么用手机");
  assert.equal(getCreationItemCardTitle(item), "三分图 · 停车后怎么用手机");
  assert.equal(browserDisplay.getCreationItemCardTitle(item), getCreationItemCardTitle(item));
  assert.deepEqual(getCreationItemMarketingBriefRows(item), expectedRows);
  assert.deepEqual(browserDisplay.getCreationItemMarketingBriefRows(item), expectedRows);
  assert.deepEqual(item, before);

  item.marketingAssignment.creativeBrief.canvas_copy = [];
  assert.deepEqual(getCreationItemMarketingBriefRows(item), expectedRows.slice(0, -1));
  assert.deepEqual(browserDisplay.getCreationItemMarketingBriefRows(item), expectedRows.slice(0, -1));
});

test("display distinguishes unplanned copy from explicitly text-free frames and preserves legacy cards", () => {
  const item = {
    title: "自然光场景",
    marketingAssignment: { contractVersion: 39, creativeBrief: { layout: "单画面", panels: [], canvas_copy: [] } },
  };
  assert.equal(getCreationItemCardTitle(item), "自然光场景");
  assert.deepEqual(getCreationItemMarketingBriefRows(item), [["版式", "单画面"], ["画布文案", "无新增画布文案"]]);
  assert.deepEqual(getCreationItemMarketingBriefRows({ marketingAssignment: { contractVersion: 39, creativeBrief: {} } }), []);

  const legacy = {
    title: "旧功能图",
    marketingAssignment: {
      contractVersion: 38,
      creativeBrief: { visual_form: "functional-render", functional_role: "independent", new_information: "既有信息" },
    },
  };
  assert.equal(getCreationItemCardTitle(legacy), "功能渲染图 · 旧功能图");
  assert.deepEqual(getCreationItemMarketingBriefRows(legacy), []);
});

test("new target-shopper slot keeps its user-facing label", () => {
  assert.equal(
    getCreationItemDisplayTitle({ itemId: "universal:target-shopper-resonance", imageType: "target-shopper-resonance", title: "目标人群共鸣图" }),
    "目标人群共鸣图",
  );
});
