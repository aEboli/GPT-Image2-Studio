import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { File } from "node:buffer";
import { setTimeout as delay } from "node:timers/promises";
import { createCreationSetStore } from "../lib/creation-store.mjs";
import { marketingPlanFixture } from "./fixtures/creation-marketing-plan.mjs";
import { consumeSse } from "../lib/generation-client.mjs";
import { getCreationPlatformImageType } from "../lib/creation-platform-policies.mjs";
import { buildCreationSubmittedPlan } from "../lib/creation-planner.mjs";
import { CREATION_MARKETING_PLAN_VERSION, creationMarketingInputFingerprint, requestCreationMarketingPlan } from "../lib/creation-marketing-agent.mjs";
import { createCreationMarketingBatchState, runCreationMarketingBatch } from "../lib/creation-marketing-batch.mjs";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwUMMAYAj4IP8TylVlEAAAAASUVORK5CYII=";
const surfaceLocks = ["画面左侧掌面有蜂窝纹理，翻盖保持原图状态", "画面右侧手背保留HOT字样、显示窗与下方按键，不能复制到掌面", "一双按1个可售单位计，画面左右不等于左右手"];

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}

function events(source) {
  return source.split(/\r?\n\r?\n/u).flatMap((entry) => {
    const event = entry.match(/^event:\s*(.+)$/mu)?.[1];
    const data = entry.match(/^data:\s*(.+)$/mu)?.[1];
    return event && data ? [{ event, data: JSON.parse(data) }] : [];
  });
}

function requestTexts(value) {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  return Object.values(value).flatMap(requestTexts);
}

function assignFunctionalRenders(payload, context, batch = false) {
  const count = payload.items.length;
  const positions = batch ? [8, 11, 14] : count <= 6 ? [2, 3, 4, 6] : [2, 17, 16];
  const variants = [
    ["fusion", "heat", "加热与裸指功能概览", "一只斜向架起，另一只平放在台面", "用宽体主标题跨上栏，右侧说明以两行等宽字体排列", "暖色热流沿完整手套外表延伸，保留真实布料与结构", "主动加热", "可露出指尖"],
    ["independent", "heat", "商品弯曲时的加热效果示意", "侧面斜拍弯曲的单件手套", "左侧竖排窄体标题，下方小字注明效果示意", "沿弯曲手指外侧布面保留可见的半透明暖色热流示意", "主动加热", "效果示意"],
    ["independent", "fingers", "实际手指操作的接触证据", "用近摄从侧下方显示露出指尖和接触点", "底部用中等字重排主标题，侧边排较小的说明", "用局部高对比和真实接触阴影突出两只露出的指尖触及道具表面", "露出指尖", "查看实际接触"],
  ];
  const independentFeatures = {
    appearance: ["掌面纹理", "低侧光掠过掌面补片并显出纹路细节，同时保留真实织物颜色", "掌面纹理", "近看真实织纹"],
    heat: ["手套的已确认加热效果", "沿弯曲指部外侧布面显示半透明暖色热效示意", "主动加热", "布面热效示意"],
    fingers: ["实际露指结构", "定向光强调指尖开口周围相连的盖片、面料及其真实接触阴影", "露出指尖", "查看开口细节"],
  };
  const slots = positions.filter((sourceIndex) => {
    const type = getCreationPlatformImageType(payload.items[sourceIndex - 1]?.image_type);
    return type && type.textPolicy !== "none" && (context.functional_render_slots.includes(sourceIndex)
      || context.selected_roles[sourceIndex - 1] === type.role);
  });
  const design = {
    "batch-verification-1": [["一只竖放托架，另一只在低处平放作陪衬", "弧形粗体标题沿右上边缘排列，规格贴底"],
      ["矮机位向上拍戴手套的手从袖口弯出", "小号圆体沿窄右栏纵排，副文放在脚注"],
      ["俯拍裸露指尖按下台面上的设备", "顶部左对齐衬线标题，说明单独放于正下方"]],
    "batch-verification-2": [["高机位下双件呈扇形围住横向承托面", "主标题采用直线描边字置于底部，辅文沿物体右缘竖排"],
      ["整件手套穿过长凳侧边，指尖向上", "右上角的两行粗无衬线标题，下边用小字交代效果"],
      ["侧面拍一只露出的拇指压住悬立的实体按键", "浮动文字区位于左侧上半幅，窄斜体分两行下沉"]],
    "batch-verification-3": [["两只高低错开，前景由使用者托起一只并展示外表", "侧栏以手写笔触排粗标题，正文短句做阶梯状退进"],
      ["实戴握住横置把手，腕在右边出框", "左下两行圆角大字，证据说明悬在右侧中部"],
      ["低机位拍两只手指夹持挂在竖板边的薄片", "中央留白使用彩色小号等宽字，副标题贴左上角"]],
  }[context.variation_seed];
  for (const [index, sourceIndex] of slots.slice(0, 3).entries()) {
    const item = payload.items[sourceIndex - 1];
    const [role, defaultFact, defaultGoal, defaultFraming, defaultTypography, defaultEffect, defaultHeadline, defaultDetail] = variants[index];
    const fact = role === "independent" ? context.independent_render_focus?.[index - 1] || defaultFact : defaultFact;
    const [goal, effect, headline, detail] = context.independent_render_focus?.includes(fact) && role === "independent"
      ? independentFeatures[fact] : [defaultGoal, defaultEffect, defaultHeadline, defaultDetail];
    const [framing, typography] = design?.[index] || [defaultFraming, defaultTypography];
    Object.assign(item.creative_brief, { visual_form: "functional-render", text_density: "structured",
      functional_role: role, focus_fact_id: fact, typography, effect_visual: effect,
      action: design ? framing : goal, framing, evidence_focus: goal, new_information: goal });
    item.marketing_goal = goal;
    item.prompt = framing + "。" + effect + "。" + typography + "。画布标题用“" + headline + "”，补充说明用“" + detail + "”。";
    if (!item.fact_ids.includes(fact)) item.fact_ids.push(fact);
  }
}

test("layout repair preserves an already accepted functional render", async () => {
  const { input, payload } = marketingPlanFixture();
  const contexts = [];
  const plan = await requestCreationMarketingPlan({
    input: { ...input, aiMarketingEnabled: true, marketingBatchId: "functional-layout-batch", marketingBatchPosition: 1 },
    referenceImages: [{ filename: "gloves.png", mimeType: "image/png", base64: png, buffer: Buffer.from(png, "base64") }],
    config: { baseUrl: "https://example.test/v1", responsesModel: "functional-repair-test", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const context = JSON.parse(body.input[0].content.find(({ type, text }) => type === "input_text" && text.startsWith("{\"task_count\"")).text);
      contexts.push(context);
      const instructions = body.input[0].content[0].text;
      assert.match(instructions, /与商品及本图用途有关的背景/u);
      assert.match(instructions, /不要堆成一列等权小字/u);
      if (!context.repair_request) {
        assignFunctionalRenders(payload, context);
        const draft = structuredClone(payload);
        draft.items[1].creative_brief.scene = "";
        draft.items[1].creative_brief.typography = "Main headline upper left; five short lines in the lower-right text block.";
        draft.items[16].creative_brief.typography = draft.items[1].creative_brief.typography;
        return Response.json({ output_text: JSON.stringify(draft) });
      }
      const items = context.repair_request.targets.map(({ source_index, item_id }) => {
        const row = structuredClone(payload.items[source_index - 1]);
        row.item_id = item_id;
        if (context.repair_request.round === 1 && source_index === 17) {
          delete row.creative_brief.functional_role;
          row.creative_brief.visual_form = "use-scene";
        }
        return row;
      });
      return Response.json({ output_text: JSON.stringify({ suite_strategy: payload.suite_strategy, items }) });
    },
  });
  assert.ok(contexts[1].repair_request.issues.some(({ code, sourceIndex }) => code === "functional-render-background" && sourceIndex === 2));
  assert.ok(contexts[1].repair_request.issues.some(({ code, sourceIndex }) => code === "functional-render-copy-layout" && sourceIndex === 2));
  assert.ok(contexts[1].repair_request.issues.some(({ code, sourceIndex }) => code === "functional-render-repeated-layout" && sourceIndex === 17));
  const { fusion, independent } = contexts[0].functional_frame_directions;
  assert.equal(new Set([fusion, ...independent]).size, 3);
  assert.deepEqual(contexts[1].functional_frame_directions, contexts[0].functional_frame_directions);
  const { repairs, functionalRenders } = plan.marketingPlan.quality;
  assert.match(repairs[0].rejection, /第 17 张丢失已通过的功能分工/);
  assert.doesNotMatch(repairs[1].rejection || "", /丢失已通过的功能分工/);
  assert.deepEqual(functionalRenders.accepted.map(({ sourceIndex, role }) => [sourceIndex, role]),
    [[2, "fusion"], [16, "independent"], [17, "independent"]]);
  assert.deepEqual(functionalRenders.missing, []);
  assert.ok(!plan.marketingPlan.quality.issues.some(({ code }) => ["functional-render-background", "functional-render-copy-layout"].includes(code)));
});

test("the last repair restores missing functional renders after an unrelated patch is rejected", async () => {
  const { input, payload } = marketingPlanFixture();
  const repairs = [];
  const plan = await requestCreationMarketingPlan({
    input: { ...input, aiMarketingEnabled: true },
    referenceImages: [{ filename: "gloves.png", mimeType: "image/png", base64: png, buffer: Buffer.from(png, "base64") }],
    config: { baseUrl: "https://example.test/v1", responsesModel: "functional-repair-test", apiKey: "test" },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const context = JSON.parse(body.input[0].content.find(({ type, text }) => type === "input_text" && text.startsWith("{\"task_count\"")).text);
      if (!context.repair_request) {
        assignFunctionalRenders(payload, context);
        const draft = structuredClone(payload);
        draft.items[1].creative_brief.typography = "";
        draft.items[16].creative_brief.typography = draft.items[15].creative_brief.typography;
        return Response.json({ output_text: JSON.stringify(draft) });
      }
      const repair = context.repair_request;
      repairs.push(repair.targets.map(({ source_index }) => source_index));
      const items = repair.targets.map(({ source_index, item_id }) => {
        const row = structuredClone(payload.items[source_index - 1]);
        row.item_id = item_id;
        if (source_index === 17) row.prompt = "";
        return row;
      });
      return Response.json({ output_text: JSON.stringify({ suite_strategy: payload.suite_strategy, items }) });
    },
  });
  assert.ok(repairs[0].includes(2) && repairs[0].includes(17));
  assert.deepEqual(repairs[1], [2]);
  assert.deepEqual(plan.marketingPlan.quality.functionalRenders.missing, []);
});

test("legacy AI marketing live planner contract before version 39", {
  skip: "The server no longer creates legacy drafts. Version 39 requests and historical frozen submission are verified in creation-marketing-carousel.test.mjs.",
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "creation-marketing-e2e-"));
  const outputDir = join(directory, "output");
  let planningCalls = 0;
  let invalidCount = false;
  let invalidFact = false;
  let invalidFactIndexes = [12];
  let recoverInvalidFact = false;
  let repairReferences = false;
  let persistRenderOverflow = false;
  let assignAllReferences = false;
  let analysisOnlyResponses = 0;
  let streamPlanning = false;
  let releasePlanning = null;
  let omitFunctionalEffect = false;
  let rejectQualityRepairs = false;
  let invalidStrategy = false;
  let unsupportedFunction = false;
  let duplicateSceneTasks = false;
  let sceneVisualForm = "use-scene";
  let duplicateVisualPrompts = false;
  let batchProbe = null;
  const imageRequests = [];
  const upstream = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") { response.writeHead(200); response.end("ok"); return; }
    const parts = [];
    for await (const chunk of request) parts.push(chunk);
    if (request.url.endsWith("/files")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "file-marketing-primary", object: "file" }));
      return;
    }
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
      return;
    }
    const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (batchProbe && body.text?.format?.name === "creation_reference_analysis_json") {
      batchProbe.analyses.push(body);
      await delay(35);
      if (batchProbe.failAnalysis) {
        response.writeHead(503, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "temporary reference analysis error" } }));
        return;
      }
      const { suite_strategy, items, ...analysis } = marketingPlanFixture(6).payload;
      for (const fact of analysis.product_insights.confirmed_facts.filter(({ id }) => id === "battery" || id === "runtime")) {
        fact.kind = "spec";
      }
      analysis.product_insights.storyboard_openings = [
        { slot: 1, opening: "沿工作台侧面看手套展开，再从使用者视角接续动作", fact_ids: ["appearance"] },
        { slot: 2, opening: "逆光中手套递过一张车票，拉远交代人物关系", fact_ids: ["fingers"] },
      ];
      if (batchProbe.emptyAnalysis) {
        analysis.product_insights.confirmed_facts = [];
      }
      if (batchProbe.splitInsights) {
        const { marketing_recommendations, audience_segments, ...fields } = analysis.product_insights;
        fields.confirmed_facts.push({ id: "unverified", text: "未验证规格", kind: "spec", source: "reference", reference_indexes: [9] });
        Object.assign(analysis, fields, { product_insights: { marketing_recommendations, audience_segments } });
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ output_text: JSON.stringify(analysis) }));
      return;
    }
    if (body.text?.format?.name === "creation_marketing_plan_json") {
      planningCalls += 1;
      const context = JSON.parse(body.input[0].content.find((entry) => entry.type === "input_text" && entry.text.startsWith("{\"task_count\"")).text);
      const { payload } = marketingPlanFixture(context.repair_request?.original_task_count || context.task_count);
      if (context.functional_render_slots && !unsupportedFunction && !batchProbe) assignFunctionalRenders(payload, context);
      if (context.variation_seed === "german-fusion-coverage") {
        const confirmed = payload.product_insights.confirmed_facts;
        Object.assign(confirmed.find(({ id }) => id === "heat"), {
          text: "图片标注内置发热芯片，五指与手背加热。", reference_indexes: [9],
        });
        confirmed.push({ id: "riding", kind: "usage", source: "reference", reference_indexes: [7],
          text: "资料标注充电后佩戴骑行，适用于电动滑板车、摩托车和自行车。" });
        payload.reference_roles = context.references.map((entry) => ({ ...entry, role: entry.index === 1 ? "product" : "feature" }));
        const fusion = payload.items[1];
        const effect = "Halbtransparente Wärmezonen auf dem Handrücken und allen fünf geschlossenen Fingern.";
        Object.assign(fusion, {
          image_type: "selling-point-stack", fact_ids: ["heat", "battery", "runtime"], audience_ids: [],
          selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
          prompt: effect + " Der linke Handschuh bleibt im Originalton ohne Wärmeeffekt. Text „Wärme an fünf Fingern und am Handrücken“.",
        });
        Object.assign(fusion.creative_brief, { functional_role: "fusion", focus_fact_id: "heat",
          visual_form: "functional-render", effect_visual: effect, typography: "Titel oben, Zahlen und Kurztexte links.", text_density: "structured" });
        if (context.repair_request) {
          payload.items = payload.items.filter(({ item_id }) => context.repair_request.target_item_ids.includes(item_id));
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ output_text: JSON.stringify(payload) }));
        return;
      }
      if (context.variation_seed === "omitted-functional-fields" && !context.repair_request) {
        for (const { creative_brief: brief } of payload.items) {
          delete brief.functional_role;
          delete brief.focus_fact_id;
          delete brief.typography;
        }
      }
      if (persistRenderOverflow) {
        for (const index of [17, 18]) {
          const extra = structuredClone(payload.items[15]);
          extra.item_id = payload.items[index].item_id;
          extra.prompt += "以斜侧机位构图，主体靠近画面下沿。";
          payload.items[index] = extra;
        }
      }
      if (batchProbe) {
        batchProbe.plans.push({ body, context });
        if (context.variation_seed === "batch-verification-2") await batchProbe.firstEnqueued;
        Object.assign(payload.items[0], { image_type: "generic-hero", prompt: "在冬季装备整理台上完整展示一双卡其色手套，保留原有纹理，无新增文字。" });
        payload.items[4].creative_brief.visual_form = "info-layout";
        payload.items[4].creative_brief.text_density = "factual-short";
        const direction = {
          "batch-verification-2": ["户外使用前想知道指尖露出的位置与大小", "fingers", "深蓝报刊式版面，图像在右、左边留出大块负空间"],
          "batch-verification-3": ["戴上后能否清楚找到手背开关", "control", "米白工作台取手背控制器的窄幅近景，斜光勾出按钮边缘"],
          "invalid-reference": ["购买前想确认原装控制器是否容易从手背找到", "control", "冷白光从画面右侧照进，主证据布置在上半幅"],
        }[context.variation_seed];
        if (direction) {
          const [reason, factId, composition] = direction;
          Object.assign(payload.suite_strategy, { core_buying_reason: reason, primary_fact_ids: [factId] });
          for (const item of payload.items.slice(1)) {
            item.prompt += composition + "。";
            item.creative_brief.scene = composition;
          }
        }
        if (context.variation_seed === "batch-verification-2") {
          for (const [index, action, framing, prompt] of [
            [2, "指尖开口边缘的现有缝线", "指尖微距", "以定向侧光拍摄真实指尖开口边缘，画面只取开口和相连面料，无新增文案。"],
            [4, "下单前分辨控制按钮和指尖开口的位置", "上下两块信息区域", "以两处真实部件的取样图解释操作位置，上部留给指尖开口，下部是控制按钮。"],
            [5, "观察双手套手背的完整外形", "平视双件并排", "从参考支持的手背视角平视展示一双手套，完整轮廓并排，中性布光。"],
          ]) {
            Object.assign(payload.items[index].creative_brief, { action, framing, evidence_focus: action, new_information: action });
            payload.items[index].prompt = prompt;
          }
          const proof = payload.items[1];
          Object.assign(proof.creative_brief, { action: "一双手套展开后从上方观测暖流由腕口掠过实物轮廓", framing: "从正上方俯拍，沿画面对角线排布" });
          proof.prompt = `将完整手套沿冬季装备整理台的对角线错位排布，正上方俯拍，向右保留空白。${proof.creative_brief.effect_visual}。`;
        }
        if (context.variation_seed === "batch-verification-3") {
          const signature = payload.items[1];
          Object.assign(signature.creative_brief, { action: "用指尖靠近手背开关，随后移开手指以看清按钮和显示窗", framing: "由右上向左下的窄幅控制器近景" });
          signature.prompt = `米白工作台取手背控制器的窄幅近景，斜光勾出按钮边缘，指尖靠近开关后移开，露出显示窗。${signature.creative_brief.effect_visual}。`;
          for (const [index, action, framing] of [
            [3, "把手背朝上查看开关并翻转以区分掌背", "俯拍前后两个操作状态"],
            [7, "拉好袖口后再找到手背开关", "从穿着者眼睛高度拍腕部与袖口"],
            [15, "轻按手背开关并移开手指查看显示窗", "从手背侧面拍按键和指尖的接触关系"],
            [16, "出门前把手背控制区朝向同伴作确认", "入口玄关的双人半身中景"],
          ]) {
            const item = payload.items[index];
            Object.assign(item, { fact_ids: ["control"], audience_ids: [], selling_point_ids: [], pain_point_ids: [], recommendation_ids: [],
              prompt: `保留参考商品的完整外观。${action}。${framing}，控制器结构与实物相符。` });
            Object.assign(item.creative_brief, { action, framing, evidence_focus: action, new_information: action });
          }
        }
        if (context.variation_seed === "invalid-reference") payload.items[3].reference_indexes = [99];
        Object.assign(payload.items[1].creative_brief, { visual_form: "product-photograph", text_density: "none" });
        assignFunctionalRenders(payload, context, true);
        if (context.repair_request) {
          const scene = payload.items[3];
          Object.assign(scene.creative_brief, { action: "伸出指尖捏住背包拉链完成开合", framing: "肩背与背包的侧向中景", scene: "冬季背包整理台旁" });
          scene.prompt = "沿肩高侧向中景拍摄佩戴卡其色手套的人，露出指尖捏住正在打开的背包拉链，商品与真实操作完整可见；背包仅为场景道具。";
          payload.items = payload.items.filter((item) => context.repair_request.target_item_ids.includes(item.item_id));
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ output_text: JSON.stringify(context.reuse_analysis ? { suite_strategy: payload.suite_strategy, items: payload.items } : payload) }));
        return;
      }
      payload.product_insights.confirmed_facts = payload.product_insights.confirmed_facts.filter((fact) => !["spec", "package"].includes(fact.kind));
      (omitFunctionalEffect ? [] : ["variant-comparison", "dimension-fit", "in-box", "spec-table"]).forEach((imageType, index) => {
        const position = [0, 2, 3, 4][index];
        if (payload.items[position]) payload.items[position].image_type = imageType;
      });
      payload.product_insights.appearance_locks = surfaceLocks.map((text) => ({ text, reference_indexes: [1] }));
      if (repairReferences) {
        payload.reference_roles = context.references.map((entry) => ({ ...entry, role: entry.index === 1 ? "product" : "feature" }));
        payload.product_insights.appearance_locks.forEach((entry) => { entry.reference_indexes = [9]; });
        payload.product_insights.confirmed_facts.forEach((fact) => { fact.reference_indexes = fact.id === "appearance" ? [9] : fact.id === "control" ? [2] : [3]; });
        payload.items.forEach((item) => { item.reference_indexes = assignAllReferences ? context.references.map((entry) => entry.index) : [3]; });
        if (assignAllReferences) {
          const views = context.references.map((entry) => ({ id: "view-" + entry.index, text: "本任务确认的独立视面" + entry.index, kind: "appearance", source: "reference", reference_indexes: [entry.index] }));
          payload.product_insights.confirmed_facts.push(...views);
          payload.items.forEach((item) => {
            item.fact_ids.push(...views.map((fact) => fact.id));
            item.reference_needs = views.map((fact) => ({ reference_index: fact.reference_indexes[0], purpose: "view", fact_ids: [fact.id], reason: fact.text }));
          });
        }
      }
      if (analysisOnlyResponses > 0) { delete payload.items; analysisOnlyResponses -= 1; }
      if (invalidCount) payload.items.splice(18);
      if (invalidFact && (!context.repair_request || !recoverInvalidFact)) {
        invalidFactIndexes.forEach((index) => { if (payload.items[index]) payload.items[index].fact_ids.push("missing-fact"); });
      }
      if (omitFunctionalEffect && (!context.repair_request || rejectQualityRepairs)) {
        payload.items[1].creative_brief.effect_visual = "";
        payload.items[1].prompt = "完整商品居中陈列，周围是参数文字和温暖背景。";
      }
      if (invalidStrategy) payload.suite_strategy.primary_fact_ids = ["invented-strategy-fact"];
      if (unsupportedFunction) {
        payload.product_insights.confirmed_facts.forEach((fact) => { fact.kind = "appearance"; });
        payload.suite_strategy = { core_buying_reason: "核对已确认外观", primary_fact_ids: ["appearance"], functional_proofs: [] };
      }
      if (duplicateSceneTasks) {
        for (const index of [0, 2]) {
          payload.items[index].image_type = "scene-application";
          const framing = index ? "用户与车辆侧面全景" : "手部与车把近景";
          Object.assign(payload.items[index].creative_brief, { scene: index ? "冬季郊外骑行道" : "冬季城市通勤", action: "戴手套握住摩托车车把", framing, visual_form: sceneVisualForm });
          payload.items[index].prompt = `戴参考手套握住摩托车车把，${framing}，呈现真实骑行使用关系，保留商品结构和原有标记。`;
        }
      }
      if (duplicateVisualPrompts) {
        for (const [index, action, framing] of [[2, "握车把骑行", "俯拍手部近景"], [3, "整理营地装备", "侧面全景"]]) {
          payload.items[index].image_type = "scene-application";
          Object.assign(payload.items[index].creative_brief, { action, framing, visual_form: "use-scene" });
          payload.items[index].prompt = 'Image #' + (index + 1) + '. Photograph the reference gloves gripping bicycle handlebars in an overhead close-up. Overlay text: "' + (index === 2 ? 'Ride' : 'Camp') + '".';
        }
      }
      if (context.repair_request) payload.items = payload.items.filter((item) => context.repair_request.target_item_ids.includes(item.item_id));
      if (streamPlanning) {
        response.writeHead(200, { "content-type": "text/event-stream" });
        const source = JSON.stringify(payload);
        const split = source.indexOf(',{"item_id":"ai-2"');
        const send = (value) => response.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: value })}\n\n`);
        send(source.slice(0, split));
        await new Promise((done) => { releasePlanning = done; });
        send(source.slice(split));
        response.end("data: [DONE]\n\n");
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ output_text: JSON.stringify(payload) }));
      return;
    }
    assert.notEqual(body.text?.format?.name, "creation_prompt_translation", "a final AI plan is not rewritten by a second model pass");
    imageRequests.push(body);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { id: `resp_marketing_${imageRequests.length}`, status: "completed", output: [{ type: "image_generation_call", result: png }] } })}\n\n`);
  });
  await new Promise((done) => upstream.listen(0, "127.0.0.1", done));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}/v1`;
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server.mjs"], { cwd: resolve(import.meta.dirname, ".."), windowsHide: true, env: { ...process.env, PORT: String(port), IMAGE_STUDIO_OUTPUT_DIR: outputDir, IMAGE_STUDIO_LOCAL_DATA_DIR: join(directory, "data") }, stdio: ["ignore", "pipe", "pipe"] });
  let diagnostics = "";
  child.stderr.on("data", (chunk) => { diagnostics += chunk; });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([once(child, "exit"), delay(1500)]);
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    await new Promise((done) => upstream.close(done));
    assert.ok(resolve(directory).startsWith(`${resolve(tmpdir())}\\`) || resolve(directory).startsWith(`${resolve(tmpdir())}/`));
    assert.ok(basename(directory).startsWith("creation-marketing-e2e-"));
    await rm(directory, { recursive: true, force: true });
  });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { const response = await fetch(`${baseUrl}/api/creation/sets`); if (response.ok) { ready = true; break; } } catch {}
    if (child.exitCode !== null) break;
    await delay(100);
  }
  assert.ok(ready, diagnostics);
  const form = (changes = {}) => {
    const { input } = marketingPlanFixture(Number(changes.imageCount || 20));
    const fields = { ...input, dimensionSpecs: "", selectedRoles: [], aiMarketingEnabled: true, baseUrl: upstreamUrl, endpointPath: "/responses", imageRoute: "a", apiKey: "local-test-key", responsesModel: "test-vision", startDelayMs: "200", generationStartDelayMs: "200", clientSessionId: "marketing-e2e", ...changes };
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    data.append("referenceImages", new File([Buffer.from(png, "base64")], "gloves.png", { type: "image/png" }));
    return data;
  };
  const post = async (path, data) => {
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", body: data });
    const source = await response.text();
    return { response, source, events: events(source) };
  };
  const missingImageKey = await post("/api/creation/generate", form({
    imageRoute: "d", grokBaseUrl: upstreamUrl, grokApiKey: "", clientSessionId: "marketing-e2e-missing-image-key",
  }));
  assert.match(missingImageKey.events.find((entry) => entry.event === "error")?.data.message || "", /API Key/);
  assert.equal(planningCalls, 0, "a missing image key must prevent a billable planning call");
  assert.equal(imageRequests.length, 0);
  const preview = await post("/api/creation/plan", form());
  assert.equal(preview.response.status, 200, preview.source);
  const plan = JSON.parse(preview.source).plan;
  assert.ok(plan.marketingPlan.creativeAgent.profile.id);
  assert.ok(plan.items.every((item) => item.prompt.includes("VISUAL ART DIRECTION")));
  assert.deepEqual(plan.marketingPlan.quality.functionalRenders.accepted.map(({ role }) => role), ["fusion", "independent", "independent"]);
  assert.ok(plan.items.filter((item) => item.marketingAssignment.creativeBrief.functional_role).every((item) => item.prompt.includes("FRAME TYPOGRAPHY:")));
  assert.equal(planningCalls, 1);
  const cachedPreview = await post("/api/creation/plan", form());
  assert.equal(cachedPreview.response.status, 200);
  assert.equal(planningCalls, 1, "same session and identical inputs reuse the valid preview");
  assert.equal(plan.items.length, 20);
  assert.equal(plan.marketingPlan.requestTrace.postCount, 1);
  assert.equal(plan.marketingPlan.requestTrace.calls[0].transport, "buffered");
  assert.ok(Number.isFinite(plan.marketingPlan.requestTrace.validationMs));
  assert.ok(plan.items.every((item) => item.enabled && !item.evidenceBlocked));
  assert.equal(plan.productInsights.audienceSegments.length, 3);
  assert.ok(plan.items.every((item) => item.prompt.startsWith("PRODUCT FIDELITY: gloves.png") &&
    (["series-showcase", "size-capacity-fit", "spec-table"].includes(item.role)
      ? item.prompt.includes("each supplied variant from its own matching reference")
      : item.prompt.startsWith("PRODUCT FIDELITY: gloves.png is the product:"))));
  assert.ok(plan.items.every((item) => surfaceLocks.every((lock) => !item.prompt.includes(lock))));
  assert.equal(Object.hasOwn(plan.productInsights, "appearanceLocks"), false);
  const generated = await post("/api/creation/generate", form({ effectivePlan: JSON.stringify(plan) }));
  assert.deepEqual(generated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], generated.source);
  assert.equal(planningCalls, 1, "preview is reused without another planning call");
  assert.equal(imageRequests.length, 20);
  const anchoredItem = plan.items.find((item) => item.role === "scene");
  assert.ok(anchoredItem, "the AI plan includes a single-product scene");
  const sceneRequest = imageRequests.find((request) => requestTexts(request).some((text) => text.includes(anchoredItem.prompt)));
  assert.ok(requestTexts(sceneRequest).some((text) => text.startsWith("Use the product in attachment 1 as the visual authority")));
  assert.ok(imageRequests.every((request) => requestTexts(request).some((text) => text.includes("PRODUCT FIDELITY:"))), "primary reference fidelity reaches every image request");
  assert.ok(imageRequests.every((request) => requestTexts(request).some((text) => text.includes("VISUAL ART DIRECTION"))), "agent art direction reaches every real image request to the mock upstream");
  assert.ok(imageRequests.every((request) => surfaceLocks.every((lock) => requestTexts(request).every((text) => !text.includes(lock)))), "legacy analysis locks cannot re-enter image requests");
  for (const item of plan.items) assert.ok(imageRequests.some((request) => requestTexts(request).some((text) => text.includes(item.prompt))), item.itemId);
  const completed = generated.events.findLast((entry) => entry.event === "complete")?.data.set;
  assert.ok(completed, generated.source);
  const store = createCreationSetStore({ outputDir });
  const saved = await store.readManifest(completed.setId);
  assert.deepEqual(saved.marketingPlan.creativeAgent, plan.marketingPlan.creativeAgent);
  assert.equal(saved.promptPlanningMode, "ai-batch");
  assert.deepEqual(saved.items[0].marketingAssignment, plan.items[0].marketingAssignment);
  assert.deepEqual(saved.items[0].promptContext, plan.items[0].promptContext);
  const target = saved.items.find((item) => item.itemId === anchoredItem.itemId);
  await store.saveManifest({ ...saved, items: saved.items.map((item) => item.itemId === target.itemId ? { ...item, status: "failed", error: "local repair test" } : item) });
  const repaired = await post("/api/creation/repair", form({ setId: saved.setId, itemId: target.itemId }));
  assert.deepEqual(repaired.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], repaired.source);
  assert.equal(planningCalls, 1);
  assert.equal(imageRequests.length, 21);
  assert.ok(requestTexts(imageRequests.at(-1)).some((text) => text.startsWith("Use the product in attachment 1 as the visual authority")));
  assert.ok(requestTexts(imageRequests.at(-1)).some((text) => text.includes(target.prompt)));
  assert.deepEqual((await store.readManifest(saved.setId)).marketingPlan.creativeAgent, plan.marketingPlan.creativeAgent);
  const changed = await post("/api/creation/generate", form({ effectivePlan: JSON.stringify(plan), productDescription: "changed product" }));
  assert.ok(changed.events.some((entry) => entry.event === "error" && /重新预览/.test(entry.data.message)), changed.source);
  assert.equal(imageRequests.length, 21);
  invalidCount = true;
  const invalid = await post("/api/creation/plan", form({ variationSeed: "invalid-count-test" }));
  assert.equal(invalid.response.status, 200, invalid.source);
  assert.equal(JSON.parse(invalid.source).plan.marketingPlan.validation.missingCount, 2);
  assert.equal(imageRequests.length, 21);
  const beforeTemplate = planningCalls;
  const template = await post("/api/creation/plan", form({ aiMarketingEnabled: false, imageCount: 6 }));
  assert.equal(template.response.status, 200, template.source);
  assert.equal(planningCalls, beforeTemplate);

  invalidCount = false;
  repairReferences = true;
  analysisOnlyResponses = 1;
  const nineReferenceForm = (changes = {}) => {
    const data = form({ referenceImageRoles: Array.from({ length: 9 }, (_, index) => ({ index: index + 1, filename: `reference-${index + 1}.png`, role: index === 8 ? "reference-product" : "feature", ...(index === 8 ? { roleManuallyEdited: true } : {}) })), ...changes });
    data.delete("referenceImages");
    for (let index = 1; index <= 9; index += 1) data.append("referenceImages", new File([Buffer.from(png, "base64"), ...(assignAllReferences ? [Buffer.from(String(index))] : [])], `reference-${index}.png`, { type: "image/png" }));
    return data;
  };
  const nineReferencePreview = await post("/api/creation/plan", nineReferenceForm());
  assert.equal(nineReferencePreview.response.status, 200, nineReferencePreview.source);
  const repairedPlan = JSON.parse(nineReferencePreview.source).plan;
  assert.equal(planningCalls, beforeTemplate + 2, "analysis-only response is repaired as one whole-set retry");
  assert.equal(repairedPlan.items.length, 20);
  assert.equal(repairedPlan.marketingPlan.primaryReferenceIndex, 9);
  const fusion = repairedPlan.items.find((item) => item.marketingAssignment.creativeBrief.functional_role === "fusion");
  assert.deepEqual(fusion?.referenceSelection.referenceIndexes, [9, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(fusion.referenceSelection.allReferences, true);
  assert.ok(repairedPlan.items.filter((item) => item !== fusion).every((item) => JSON.stringify(item.marketingAssignment.referenceIndexes) === "[9]"));
  assert.deepEqual(repairedPlan.productInsights.confirmedFacts.find((fact) => fact.id === "control").referenceIndexes, [2]);
  const beforeRepairedGeneration = planningCalls;
  const generatedWithNineReferences = await post("/api/creation/generate", nineReferenceForm({ effectivePlan: JSON.stringify(repairedPlan) }));
  assert.deepEqual(generatedWithNineReferences.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], generatedWithNineReferences.source);
  assert.equal(planningCalls, beforeRepairedGeneration, "fixed preview is reused without replanning");
  assert.equal(imageRequests.length, 41);
  for (const request of imageRequests.slice(-20)) {
    const texts = requestTexts(request);
    const isFusion = texts.some((text) => text.includes("INFORMATION FUSION:"));
    assert.ok(texts.some((text) => text.includes("Reference 9:")));
    assert.equal(texts.some((text) => text.includes("Reference 2:") || text.includes("Reference 3:")), isFusion);
    assert.equal(request.input.flatMap((entry) => entry.content || []).filter((part) => part.type === "input_image").length, isFusion ? 9 : 1);
    if (isFusion) assert.ok(texts.some((text) => text.includes("Supporting evidence for the fusion image")));
  }
  assert.equal(imageRequests.slice(-20).filter((request) => requestTexts(request).some((text) => text.includes("INFORMATION FUSION:"))).length, 1);
  repairReferences = false;
  const beforeDirectPlanning = planningCalls;
  const direct = await post("/api/creation/generate", form({ imageCount: 4 }));
  assert.deepEqual(direct.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], direct.source);
  assert.equal(planningCalls, beforeDirectPlanning + 1);
  assert.equal(imageRequests.length, 45);
  const directSet = direct.events.findLast((entry) => entry.event === "complete")?.data.set;
  assert.equal(directSet?.items.length, 4, direct.source);
  assert.ok(directSet.items.every((item) => item.status === "completed" && !item.evidenceBlocked));
  assert.deepEqual(direct.events.filter((entry) => entry.event === "marketing_progress").map((entry) => entry.data.stage), ["preparing", "waiting", "connected", "connected", "buffered", "validating", "complete"]);
  assert.ok(generated.events.some((entry) => entry.event === "marketing_progress" && entry.data.stage === "reused"));
  assert.equal(repaired.events.some((entry) => entry.event === "marketing_progress"), false, "repair does not replay planning");

  streamPlanning = true;
  const beforeStreaming = planningCalls;
  const streamingResponse = await fetch(`${baseUrl}/api/creation/plan`, { method: "POST", headers: { Accept: "text/event-stream" }, body: form({ variationSeed: "progress-test" }) });
  assert.match(streamingResponse.headers.get("content-type"), /text\/event-stream/);
  const streamed = [];
  let incremental = false;
  const unblock = setTimeout(() => releasePlanning?.(), 5000);
  try {
    await consumeSse(streamingResponse.body, (event, data) => {
      streamed.push({ event, data });
      if (event === "marketing_progress" && data.stage === "receiving" && data.receivedCount === 1) {
        incremental = true;
        assert.equal(streamed.some((entry) => entry.event === "complete"), false);
        assert.equal(data.total, 20);
        assert.ok(data.summary.audiences.length);
        assert.equal(typeof data.text, "string", "safe answer draft is streamed before the complete plan");
        assert.doesNotMatch(data.text, /PRIVATE_REASONING/);
        assert.ok(Number.isFinite(data.timing.firstByteMs));
        assert.ok(Number.isFinite(data.timing.firstTextMs));
        assert.equal(data.requestTrace.postCount, 1);
        releasePlanning();
      }
    });
  } finally { clearTimeout(unblock); releasePlanning?.(); }
  assert.equal(incremental, true, "progress must arrive before releasing the upstream final response");
  assert.equal(planningCalls, beforeStreaming + 1);
  const streamedPlan = streamed.find((entry) => entry.event === "complete")?.data.plan;
  assert.equal(streamedPlan?.items.length, 20);
  assert.equal(streamedPlan.marketingPlan.requestTrace.calls[0].transport, "stream");
  assert.ok(Number.isFinite(streamedPlan.marketingPlan.requestTrace.calls[0].timing.totalMs));
  // 两个真实 HTTP 消费者合并；首个客户端断开不能取消另一个消费者。
  releasePlanning = null;
  const beforeShared = planningCalls;
  const abortShared = new AbortController();
  const sharedFields = { clientSessionId: "marketing-e2e-shared-cancel", variationSeed: "shared-cancel-test" };
  const firstShared = await fetch(`${baseUrl}/api/creation/plan`, { method: "POST", headers: { Accept: "text/event-stream" }, signal: abortShared.signal, body: form(sharedFields) });
  const secondShared = await fetch(`${baseUrl}/api/creation/plan`, { method: "POST", headers: { Accept: "text/event-stream" }, body: form(sharedFields) });
  const sharedEvents = [];
  let joined;
  const joinedPromise = new Promise((resolve) => { joined = resolve; });
  const sharedResult = consumeSse(secondShared.body, (event, data) => {
    sharedEvents.push({ event, data });
    if (event === "marketing_progress" && data.stage === "receiving") joined();
  });
  const sharedDeadline = setTimeout(() => releasePlanning?.(), 5000);
  try {
    await Promise.race([joinedPromise, delay(3000).then(() => { throw new Error("shared consumer did not receive progress"); })]);
    abortShared.abort();
    await firstShared.body.cancel().catch(() => {});
    releasePlanning();
    await sharedResult;
  } finally { clearTimeout(sharedDeadline); releasePlanning?.(); }
  assert.equal(planningCalls, beforeShared + 1);
  assert.equal(sharedEvents.find((entry) => entry.event === "complete")?.data.plan.items.length, 20);
  assert.equal(sharedEvents.some((entry) => entry.event === "error"), false);
  streamPlanning = false;
  const equivalent = await post("/api/creation/plan", form({ variationSeed: "progress-test" }));
  assert.deepEqual(streamedPlan.items, JSON.parse(equivalent.source).plan.items, "SSE and JSON preserve identical final prompts and bindings");
  invalidCount = true;
  const failedResponse = await fetch(`${baseUrl}/api/creation/plan`, { method: "POST", headers: { Accept: "text/event-stream" }, body: form({ clientSessionId: "marketing-e2e-partial", variationSeed: "invalid-count-stream-test" }) });
  const failed = events(await failedResponse.text());
  assert.ok(failed.some((entry) => entry.event === "marketing_progress" && entry.data.stage === "partial"));
  assert.equal(failed.find((entry) => entry.event === "complete")?.data.plan.imageCount, 18);
  assert.equal(imageRequests.length, 45, "preview progress never starts image generation");

  invalidCount = false;
  invalidFact = true;
  const beforePartial = planningCalls;
  const partialPreview = await post("/api/creation/plan", form({ imageCount: 18 }));
  assert.equal(partialPreview.response.status, 200, partialPreview.source);
  const partialPlan = JSON.parse(partialPreview.source).plan;
  assert.equal(partialPlan.imageCount, 17);
  assert.equal(partialPlan.marketingPlan.validation.removedItems[0].sourceIndex, 13);
  const partialGeneration = await post("/api/creation/generate", form({ imageCount: 17, effectivePlan: JSON.stringify(partialPlan) }));
  assert.deepEqual(partialGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], partialGeneration.source);
  assert.equal(planningCalls, beforePartial + 3, "bounded preview repair is followed by frozen generation without replanning");
  assert.equal(imageRequests.length, 62, "only the seventeen valid prompts become image requests");
  const partialSet = partialGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const partialSaved = await store.readManifest(partialSet.setId);
  assert.equal(partialSaved.imageCount, 17);
  assert.deepEqual(partialSaved.marketingPlan.validation, partialPlan.marketingPlan.validation);
  assert.equal(partialSaved.items.some((item) => item.itemId === "ai-13"), false);
  assert.deepEqual(partialSaved.items.map((item) => item.prompt), partialPlan.items.map((item) => item.prompt));
  const partialTarget = partialSaved.items[12];
  await store.saveManifest({ ...partialSaved, items: partialSaved.items.map((item) => item.itemId === partialTarget.itemId ? { ...item, status: "failed", error: "partial repair test" } : item) });
  const partialRepair = await post("/api/creation/repair", form({ setId: partialSet.setId, itemId: partialTarget.itemId }));
  assert.deepEqual(partialRepair.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], partialRepair.source);
  assert.equal(imageRequests.length, 63);
  assert.equal(planningCalls, beforePartial + 3);
  const changedPartial = await post("/api/creation/generate", form({ imageCount: 17, effectivePlan: JSON.stringify(partialPlan), productDescription: "changed partial product" }));
  assert.ok(changedPartial.events.some((entry) => entry.event === "error" && /重新预览/.test(entry.data.message)));
  assert.equal(imageRequests.length, 63);
  const { payload: rolePayload } = marketingPlanFixture(18);
  ["variant-comparison", "dimension-fit", "in-box", "spec-table"].forEach((imageType, index) => { rolePayload.items[[0, 2, 3, 4][index]].image_type = imageType; });
  const selectedRoles = rolePayload.items.map((item) => getCreationPlatformImageType(item.image_type).role);
  const rolePreview = await post("/api/creation/plan", form({ imageCount: 18, selectedRoles }));
  assert.equal(rolePreview.response.status, 200, rolePreview.source);
  const rolePlan = JSON.parse(rolePreview.source).plan;
  const rolePlanningCalls = planningCalls;
  const roleGeneration = await post("/api/creation/generate", form({ imageCount: 17, selectedRoles: rolePlan.marketingPlan.effectiveSelectedRoles, effectivePlan: JSON.stringify(rolePlan) }));
  assert.deepEqual(roleGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], roleGeneration.source);
  assert.equal(planningCalls, rolePlanningCalls, "selected roles keep their original mapping after the middle task is removed");
  assert.equal(imageRequests.length, 80);

  invalidFact = false;
  omitFunctionalEffect = true;
  const beforeQuality = planningCalls;
  const qualityFields = { imageCount: 4, productDescription: "卡其色一双手套；功能覆盖循环验证" };
  const qualityPreview = await post("/api/creation/plan", form(qualityFields));
  assert.equal(qualityPreview.response.status, 200, qualityPreview.source);
  const qualityPlan = JSON.parse(qualityPreview.source).plan;
  assert.equal(planningCalls, beforeQuality + 2, "one initial request plus one local quality repair");
  assert.equal(qualityPlan.marketingPlan.quality.repairRounds, 1);
  assert.equal(qualityPlan.marketingPlan.quality.functionalCoverage.covered, true);
  const qualityGeneration = await post("/api/creation/generate", form({ ...qualityFields, effectivePlan: JSON.stringify(qualityPlan) }));
  assert.deepEqual(qualityGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], qualityGeneration.source);
  assert.equal(planningCalls, beforeQuality + 2, "generation reuses the repaired preview without another model pass");
  assert.equal(imageRequests.length, 84);
  assert.ok(imageRequests.slice(80).some((request) => requestTexts(request).some((text) => text.includes("半透明暖色热流示意"))));
  const qualitySet = qualityGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const qualitySaved = await store.readManifest(qualitySet.setId);
  assert.deepEqual(qualitySaved.marketingPlan.quality, qualityPlan.marketingPlan.quality);
  assert.deepEqual(qualitySaved.items.map((item) => item.prompt), qualityPlan.items.map((item) => item.prompt));
  const qualityTarget = qualitySaved.items[1];
  await store.saveManifest({ ...qualitySaved, items: qualitySaved.items.map((item) => item.itemId === qualityTarget.itemId ? { ...item, status: "failed", error: "quality repair persistence test" } : item) });
  const qualityRepair = await post("/api/creation/repair", form({ setId: qualitySet.setId, itemId: qualityTarget.itemId }));
  assert.deepEqual(qualityRepair.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], qualityRepair.source);
  assert.equal(planningCalls, beforeQuality + 2);
  assert.equal(imageRequests.length, 85);

  rejectQualityRepairs = true;
  const beforeRejected = planningCalls;
  const warningPreview = await post("/api/creation/plan", form({ imageCount: 5 }));
  assert.equal(warningPreview.response.status, 200, warningPreview.source);
  const warningPlan = JSON.parse(warningPreview.source).plan;
  assert.equal(warningPlan.marketingPlan.quality.status, "warning");
  assert.equal(warningPlan.imageCount, 5);
  assert.equal(planningCalls, beforeRejected + 3, "unresolved quality stops after the bounded two repair rounds");
  assert.equal(imageRequests.length, 85, "preview still never posts images");
  const warningGeneration = await post("/api/creation/generate", form({ imageCount: 5, effectivePlan: JSON.stringify(warningPlan) }));
  assert.deepEqual(warningGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], warningGeneration.source);
  assert.equal(planningCalls, beforeRejected + 3, "advice does not trigger replanning when generating");
  assert.equal(imageRequests.length, 90);
  const warningSet = warningGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const warningSaved = await store.readManifest(warningSet.setId);
  assert.deepEqual(warningSaved.marketingPlan.quality, warningPlan.marketingPlan.quality);

  omitFunctionalEffect = false;
  rejectQualityRepairs = false;
  invalidStrategy = true;
  const beforeStrategy = planningCalls;
  const strategyFields = { imageCount: 4, productDescription: "卡其色一双手套；策略字段降级验证" };
  const strategyPreview = await post("/api/creation/plan", form(strategyFields));
  assert.equal(strategyPreview.response.status, 200, strategyPreview.source);
  const strategyPlan = JSON.parse(strategyPreview.source).plan;
  assert.equal(strategyPlan.marketingPlan.suiteStrategy, null);
  assert.equal(strategyPlan.marketingPlan.quality.status, "warning");
  assert.equal(planningCalls, beforeStrategy + 3);
  const strategyGeneration = await post("/api/creation/generate", form({ ...strategyFields, effectivePlan: JSON.stringify(strategyPlan) }));
  assert.deepEqual(strategyGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], strategyGeneration.source);
  assert.equal(planningCalls, beforeStrategy + 3, "discarded strategy metadata cannot reblock generation");
  assert.equal(imageRequests.length, 94);

  invalidStrategy = false;
  unsupportedFunction = true;
  const beforeUnsupported = planningCalls;
  const unsupportedFields = { imageCount: 4, productDescription: "卡其色一双手套；单项隔离降级验证" };
  const unsupportedPreview = await post("/api/creation/plan", form(unsupportedFields));
  assert.equal(unsupportedPreview.response.status, 200, unsupportedPreview.source);
  const unsupportedPlan = JSON.parse(unsupportedPreview.source).plan;
  assert.equal(unsupportedPlan.imageCount, 3);
  assert.deepEqual(unsupportedPlan.items.map((item) => item.marketingAssignment.sourceIndex), [1, 3, 4]);
  assert.equal(unsupportedPlan.marketingPlan.validation.removedItems[0].sourceIndex, 2);
  assert.equal(planningCalls, beforeUnsupported + 3);
  const unsupportedGeneration = await post("/api/creation/generate", form({ ...unsupportedFields, imageCount: 3, effectivePlan: JSON.stringify(unsupportedPlan) }));
  assert.deepEqual(unsupportedGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], unsupportedGeneration.source);
  assert.equal(planningCalls, beforeUnsupported + 3);
  assert.equal(imageRequests.length, 97, "only the three valid images are posted");
  const unsupportedSet = unsupportedGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const unsupportedSaved = await store.readManifest(unsupportedSet.setId);
  assert.equal(unsupportedSaved.items.length, 3);
  assert.ok(!unsupportedSaved.items.some((item) => item.itemId === "ai-2"));
  assert.deepEqual(unsupportedSaved.items.map((item) => item.prompt), unsupportedPlan.items.map((item) => item.prompt));

  unsupportedFunction = false;
  invalidFact = true;
  recoverInvalidFact = true;
  invalidFactIndexes = [0, 2, 3, 6, 7, 8, 11, 12, 15, 16];
  const beforeRecovered = planningCalls;
  const beforeRecoveredImages = imageRequests.length;
  const recoveredFields = { imageCount: 18, selectedRoles, productDescription: "卡其色一双手套；多条方向事实修复验证" };
  const recoveredPreview = await post("/api/creation/plan", form(recoveredFields));
  assert.equal(recoveredPreview.response.status, 200, recoveredPreview.source);
  const recoveredPlan = JSON.parse(recoveredPreview.source).plan;
  assert.equal(planningCalls, beforeRecovered + 2, "ten rejected directions share one local repair request");
  assert.equal(recoveredPlan.imageCount, 18);
  assert.equal(recoveredPlan.marketingPlan.version, CREATION_MARKETING_PLAN_VERSION);
  assert.equal(recoveredPlan.marketingPlan.validation.removedItems.length, 0);
  assert.deepEqual(recoveredPlan.items.map((item) => item.marketingAssignment.sourceIndex), Array.from({ length: 18 }, (_, index) => index + 1));
  assert.deepEqual(recoveredPlan.items.map((item) => item.role), selectedRoles);
  const recoveredGeneration = await post("/api/creation/generate", form({ ...recoveredFields, effectivePlan: JSON.stringify(recoveredPlan) }));
  assert.deepEqual(recoveredGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], recoveredGeneration.source);
  assert.equal(planningCalls, beforeRecovered + 2, "repaired plan generation does not replan");
  assert.equal(imageRequests.length, beforeRecoveredImages + 18);
  const recoveredSet = recoveredGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const recoveredSaved = await store.readManifest(recoveredSet.setId);
  assert.deepEqual(recoveredSaved.items.map((item) => item.prompt), recoveredPlan.items.map((item) => item.prompt));
  assert.ok(!JSON.stringify(recoveredSaved.items.map((item) => item.marketingAssignment)).includes("missing-fact"));

  invalidFact = false;
  repairReferences = true;
  assignAllReferences = true;
  const allReferenceFields = { imageCount: 1, variationSeed: "no-eight-reference-cap" };
  const allReferencePreview = await post("/api/creation/plan", nineReferenceForm(allReferenceFields));
  assert.equal(allReferencePreview.response.status, 200, allReferencePreview.source);
  const allReferencePlan = JSON.parse(allReferencePreview.source).plan;
  const indexes = allReferencePlan.items[0].marketingAssignment.referenceIndexes;
  assert.equal(indexes[0], 9);
  assert.deepEqual([...indexes].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const beforeAllReferenceGeneration = planningCalls;
  const allReferenceGeneration = await post("/api/creation/generate", nineReferenceForm({ ...allReferenceFields, effectivePlan: JSON.stringify(allReferencePlan) }));
  assert.deepEqual(allReferenceGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], allReferenceGeneration.source);
  assert.equal(imageRequests.at(-1).input.flatMap((entry) => entry.content || []).filter((part) => part.type === "input_image").length, 9);
  const allReferenceSet = allReferenceGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const allReferenceSaved = await store.readManifest(allReferenceSet.setId);
  assert.deepEqual(allReferenceSaved.items[0].marketingAssignment.referenceIndexes, indexes);
  await store.saveManifest({ ...allReferenceSaved, items: allReferenceSaved.items.map((item) => ({ ...item, status: "failed", error: "reference count repair test" })) });
  const allReferenceRepair = await post("/api/creation/repair", nineReferenceForm({ ...allReferenceFields, setId: allReferenceSet.setId, itemId: allReferenceSaved.items[0].itemId }));
  assert.deepEqual(allReferenceRepair.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], allReferenceRepair.source);
  assert.equal(imageRequests.at(-1).input.flatMap((entry) => entry.content || []).filter((part) => part.type === "input_image").length, 9);
  assert.equal(planningCalls, beforeAllReferenceGeneration, "nine-reference generation and repair reuse the frozen plan");

  repairReferences = false;
  assignAllReferences = false;
  duplicateSceneTasks = true;
  const beforePending = planningCalls;
  const beforePendingImages = imageRequests.length;
  const pendingFields = { imageCount: 4, variationSeed: "confirmed-repeat-test", productDescription: "卡其色一双手套；重复场景闭环验证" };
  const pendingPreview = await post("/api/creation/plan", form(pendingFields));
  assert.equal(pendingPreview.response.status, 200, pendingPreview.source);
  const pendingPlan = JSON.parse(pendingPreview.source).plan;
  assert.equal(planningCalls, beforePending + 3, "the duplicated frame also omits one required functional render");
  assert.equal(pendingPlan.imageCount, 4);
  assert.equal(pendingPlan.marketingPlan.validation.pendingCount, 0);
  assert.ok(pendingPlan.marketingPlan.quality.issues.some((issue) => issue.code === "duplicate-task" && issue.severity === "warning"));
  const pendingGeneration = await post("/api/creation/generate", form({ ...pendingFields, effectivePlan: JSON.stringify(pendingPlan) }));
  assert.deepEqual(pendingGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], pendingGeneration.source);
  assert.equal(imageRequests.length, beforePendingImages + 4);
  const pendingSet = pendingGeneration.events.findLast((entry) => entry.event === "complete")?.data.set;
  const pendingSaved = await store.readManifest(pendingSet.setId);
  assert.equal(pendingSaved.imageCount, 4);
  assert.ok(pendingSaved.items.every((item) => item.enabled !== false && item.status !== "skipped"));
  assert.equal(planningCalls, beforePending + 3);
  duplicateSceneTasks = false;
  duplicateVisualPrompts = true;
  const beforePromptImages = imageRequests.length;
  const beforePromptPlanning = planningCalls;
  const promptFields = { imageCount: 4, productDescription: "卡其色一双手套；实际提示词重复前置拦截" };
  const promptPreview = await post("/api/creation/plan", form(promptFields));
  assert.equal(promptPreview.response.status, 200, promptPreview.source);
  const promptPlan = JSON.parse(promptPreview.source).plan;
  assert.equal(planningCalls, beforePromptPlanning + 3);
  assert.equal(imageRequests.length, beforePromptImages, "all visual duplicate detection and repairs precede every image request");
  assert.equal(promptPlan.imageCount, 4);
  assert.equal(promptPlan.pendingAdjustmentCount, 0);
  assert.ok(promptPlan.marketingPlan.quality.issues.some((issue) => issue.basis === "prompt" && issue.severity === "warning"));
  const promptGeneration = await post("/api/creation/generate", form({ ...promptFields, imageCount: 4, effectivePlan: JSON.stringify(promptPlan) }));
  assert.deepEqual(promptGeneration.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], promptGeneration.source);
  assert.equal(imageRequests.length, beforePromptImages + 4, "all valid prompts reach the image model");
  assert.equal(planningCalls, beforePromptPlanning + 3);
  duplicateVisualPrompts = false;
  const legacyPlan = structuredClone(plan);
  legacyPlan.items = legacyPlan.items.slice(0, 4);
  legacyPlan.items.forEach((item) => { delete item.referenceSelection; });
  Object.assign(legacyPlan, { imageCount: 4, carouselImageCount: 4, totalPlannedItemCount: 4 });
  legacyPlan.platformSetOverrides.imageCount = 4;
  legacyPlan.marketingPlan.version = 5;
  legacyPlan.marketingPlan.validation = { requestedCount: 4, returnedCount: 4, acceptedCount: 4, missingCount: 0, removedItems: [] };
  const legacyForm = form({ imageCount: 4 });
  legacyPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(legacyForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 6 });
  legacyForm.set("effectivePlan", JSON.stringify(legacyPlan));
  const beforeLegacyImages = imageRequests.length;
  const beforeLegacyPlanning = planningCalls;
  const legacyGenerated = await post("/api/creation/generate", legacyForm);
  assert.deepEqual(legacyGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], legacyGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "old queued plans retain their original fingerprint contract");
  const legacySet = legacyGenerated.events.findLast((entry) => entry.event === "complete")?.data.set;
  const legacySaved = await store.readManifest(legacySet.setId);
  assert.deepEqual(legacySaved.items.map((item) => item.prompt), legacyPlan.items.map((item) => item.prompt));
  assert.ok(legacySaved.items.every((item) => !item.referenceSelection));
  await store.saveManifest({ ...legacySaved, items: legacySaved.items.map((item, index) => index ? item : { ...item, status: "failed" }) });
  const legacyRepair = await post("/api/creation/repair", form({ imageCount: 4, setId: legacySet.setId, itemId: legacySaved.items[0].itemId }));
  assert.deepEqual(legacyRepair.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], legacyRepair.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 5);
  assert.equal(planningCalls, beforeLegacyPlanning);
  const previousPlan = structuredClone(legacyPlan);
  previousPlan.marketingPlan.version = 6;
  const previousForm = form({ imageCount: 4 });
  previousPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 7 });
  previousForm.set("effectivePlan", JSON.stringify(previousPlan));
  const previousGenerated = await post("/api/creation/generate", previousForm);
  assert.deepEqual(previousGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 9);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 6 frozen plans keep their original contract after diversity upgrades");
  const previousScenePlan = structuredClone(legacyPlan);
  previousScenePlan.marketingPlan.version = 7;
  const previousSceneForm = form({ imageCount: 4 });
  previousScenePlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousSceneForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 8 });
  previousSceneForm.set("effectivePlan", JSON.stringify(previousScenePlan));
  const previousSceneGenerated = await post("/api/creation/generate", previousSceneForm);
  assert.deepEqual(previousSceneGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousSceneGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 13);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 7 frozen plans survive the scene-divergence contract upgrade");
  const previousPromptPlan = structuredClone(legacyPlan);
  previousPromptPlan.marketingPlan.version = 8;
  const previousPromptForm = form({ imageCount: 4 });
  previousPromptPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousPromptForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 9 });
  previousPromptForm.set("effectivePlan", JSON.stringify(previousPromptPlan));
  const previousPromptGenerated = await post("/api/creation/generate", previousPromptForm);
  assert.deepEqual(previousPromptGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousPromptGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 17);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 8 frozen plans survive actual-prompt preflight");
  const previousMeasurementPlan = structuredClone(legacyPlan);
  previousMeasurementPlan.marketingPlan.version = 9;
  const previousMeasurementForm = form({ imageCount: 4 });
  previousMeasurementPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousMeasurementForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 10 });
  previousMeasurementForm.set("effectivePlan", JSON.stringify(previousMeasurementPlan));
  const previousMeasurementGenerated = await post("/api/creation/generate", previousMeasurementForm);
  assert.deepEqual(previousMeasurementGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousMeasurementGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 21);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 9 frozen plans survive measurement-scope correction");
  const previousDivergencePlan = structuredClone(legacyPlan);
  previousDivergencePlan.marketingPlan.version = 10;
  const previousDivergenceForm = form({ imageCount: 4 });
  previousDivergencePlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousDivergenceForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 11 });
  previousDivergenceForm.set("effectivePlan", JSON.stringify(previousDivergencePlan));
  const previousDivergenceGenerated = await post("/api/creation/generate", previousDivergenceForm);
  assert.deepEqual(previousDivergenceGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousDivergenceGenerated.source);
  assert.equal(imageRequests.length, beforeLegacyImages + 25);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 10 frozen plans retain the original contract after scene uniqueness changes");

  const previousSceneTypePlan = structuredClone(legacyPlan);
  previousSceneTypePlan.marketingPlan.version = 11;
  const previousSceneTypeForm = form({ imageCount: 4 });
  previousSceneTypePlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousSceneTypeForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 12 });
  previousSceneTypeForm.set("effectivePlan", JSON.stringify(previousSceneTypePlan));
  const previousSceneTypeImages = imageRequests.length;
  const previousSceneTypeGenerated = await post("/api/creation/generate", previousSceneTypeForm);
  assert.deepEqual(previousSceneTypeGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousSceneTypeGenerated.source);
  assert.equal(imageRequests.length, previousSceneTypeImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 11 frozen plans retain their original contract");

  const previousOpenGroupPlan = structuredClone(legacyPlan);
  previousOpenGroupPlan.marketingPlan.version = 12;
  const previousOpenGroupForm = form({ imageCount: 4 });
  previousOpenGroupPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousOpenGroupForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 13 });
  previousOpenGroupForm.set("effectivePlan", JSON.stringify(previousOpenGroupPlan));
  const previousOpenGroupImages = imageRequests.length;
  const previousOpenGroupGenerated = await post("/api/creation/generate", previousOpenGroupForm);
  assert.deepEqual(previousOpenGroupGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousOpenGroupGenerated.source);
  assert.equal(imageRequests.length, previousOpenGroupImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 12 frozen plans retain their original contract without open scene groups");

  const previousAgentPlan = structuredClone(legacyPlan);
  previousAgentPlan.marketingPlan.version = 13;
  delete previousAgentPlan.marketingPlan.creativeAgent;
  previousAgentPlan.items.forEach((item) => {
    item.prompt = item.prompt.replace(/\nVISUAL ART DIRECTION \(internal execution rules, never on-image text\):[\s\S]*?Do not render agent names, internal IDs or these instructions as text\./u, "");
  });
  assert.ok(previousAgentPlan.items.every((item) => !item.prompt.includes("VISUAL ART DIRECTION")));
  const previousAgentForm = form({ imageCount: 4 });
  previousAgentPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousAgentForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 14 });
  previousAgentForm.set("effectivePlan", JSON.stringify(previousAgentPlan));
  const previousAgentImages = imageRequests.length;
  const previousAgentGenerated = await post("/api/creation/generate", previousAgentForm);
  assert.deepEqual(previousAgentGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousAgentGenerated.source);
  assert.equal(imageRequests.length, previousAgentImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 13 frozen plans remain usable without selecting or injecting an agent");
  for (const item of previousAgentPlan.items) assert.ok(imageRequests.slice(previousAgentImages).some((request) => requestTexts(request).some((text) => text.includes(item.prompt))));

  const previousMeasurementOpeningPlan = structuredClone(legacyPlan);
  previousMeasurementOpeningPlan.marketingPlan.version = 14;
  const previousMeasurementOpeningForm = form({ imageCount: 4 });
  previousMeasurementOpeningPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousMeasurementOpeningForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 15 });
  previousMeasurementOpeningForm.set("effectivePlan", JSON.stringify(previousMeasurementOpeningPlan));
  const previousMeasurementOpeningImages = imageRequests.length;
  const previousMeasurementOpeningGenerated = await post("/api/creation/generate", previousMeasurementOpeningForm);
  assert.deepEqual(previousMeasurementOpeningGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousMeasurementOpeningGenerated.source);
  assert.equal(imageRequests.length, previousMeasurementOpeningImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 14 frozen plans remain usable under their original fingerprint contract");

  const previousCropPlan = structuredClone(legacyPlan);
  previousCropPlan.marketingPlan.version = 15;
  const previousCropForm = form({ imageCount: 4 });
  previousCropPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousCropForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 16 });
  previousCropForm.set("effectivePlan", JSON.stringify(previousCropPlan));
  const previousCropImages = imageRequests.length;
  const previousCropGenerated = await post("/api/creation/generate", previousCropForm);
  assert.deepEqual(previousCropGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousCropGenerated.source);
  assert.equal(imageRequests.length, previousCropImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 15 frozen plans retain their original fingerprint contract");

  const previousCoveragePlan = structuredClone(legacyPlan);
  previousCoveragePlan.marketingPlan.version = 16;
  const previousCoverageForm = form({ imageCount: 4 });
  previousCoveragePlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousCoverageForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: 17 });
  previousCoverageForm.set("effectivePlan", JSON.stringify(previousCoveragePlan));
  const previousCoverageImages = imageRequests.length;
  const previousCoverageGenerated = await post("/api/creation/generate", previousCoverageForm);
  assert.deepEqual(previousCoverageGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousCoverageGenerated.source);
  assert.equal(imageRequests.length, previousCoverageImages + 4);
  assert.equal(planningCalls, beforeLegacyPlanning, "version 16 frozen plans retain their original fingerprint contract");

  for (const version of [17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36]) {
    const previousPlan = structuredClone(legacyPlan);
    previousPlan.marketingPlan.version = version;
    const previousForm = form({ imageCount: 4 });
    previousPlan.marketingPlan.inputFingerprint = creationMarketingInputFingerprint(Object.fromEntries(previousForm), [{ filename: "gloves.png", base64: png }], { planningContractVersion: version + 1 });
    previousForm.set("effectivePlan", JSON.stringify(previousPlan));
    const previousImages = imageRequests.length;
    const previousGenerated = await post("/api/creation/generate", previousForm);
    assert.deepEqual(previousGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], previousGenerated.source);
    assert.equal(imageRequests.length, previousImages + 4);
    assert.equal(planningCalls, beforeLegacyPlanning, `version ${version} frozen plans retain their original fingerprint contract`);
  }

  persistRenderOverflow = true;
  const overflowing = await post("/api/creation/plan", form({ variationSeed: "overfilled-functional-renders" }));
  persistRenderOverflow = false;
  assert.equal(overflowing.response.status, 200, overflowing.source);
  const overflowPlan = JSON.parse(overflowing.source).plan;
  assert.equal(overflowPlan.marketingPlan.quality.repairRounds, 2);
  assert.deepEqual(overflowPlan.marketingPlan.quality.renderCorrections, [{ itemId: "ai-18", sourceIndex: 18 }, { itemId: "ai-19", sourceIndex: 19 }]);
  assert.equal(overflowPlan.items.length, 20);
  assert.equal(overflowPlan.items.filter((item) => item.marketingAssignment.creativeBrief.visual_form === "functional-render").length, 3);
  assert.equal(overflowPlan.items[17].textPolicy, "none");
  assert.equal(overflowPlan.items[17].marketingAssignment.creativeBrief.functional_role, undefined);
  assert.notEqual(overflowPlan.items[17].marketingAssignment.creativeBrief.action, overflowPlan.items[18].marketingAssignment.creativeBrief.action);
  assert.equal(overflowPlan.items[18].textPolicy, "none");

  const omittedRenders = await post("/api/creation/plan", form({ variationSeed: "omitted-functional-fields" }));
  assert.equal(omittedRenders.response.status, 200, omittedRenders.source);
  const recoveredRenders = JSON.parse(omittedRenders.source).plan;
  assert.deepEqual(recoveredRenders.marketingPlan.quality.functionalRenders.accepted.map(({ role, sourceIndex }) => [role, sourceIndex]),
    [["fusion", 2], ["independent", 16], ["independent", 17]]);
  assert.deepEqual(recoveredRenders.marketingPlan.quality.functionalRenders.missing, []);

  for (const aiMarketingEnabled of [false, true]) {
    duplicateSceneTasks = aiMarketingEnabled;
    sceneVisualForm = "product-photograph";
    const fields = { aiMarketingEnabled, imageCount: aiMarketingEnabled ? 4 : 18,
      variationSeed: `cross-mode-scene-${aiMarketingEnabled}`, productDescription: "卡其色一双手套；双路径场景回归" };
    const beforePlanCalls = planningCalls;
    const modePreview = await post("/api/creation/plan", form(fields));
    assert.equal(modePreview.response.status, 200, modePreview.source);
    const modePlan = buildCreationSubmittedPlan({ effectivePlan: JSON.stringify(JSON.parse(modePreview.source).plan) });
    assert.equal(planningCalls, beforePlanCalls + (aiMarketingEnabled ? 3 : 0));
    const sceneItems = modePlan.items.filter((item) => !item.evidenceBlocked && item.enabled !== false
      && (aiMarketingEnabled ? item.prompt.includes("SCENE DIRECTION:") : item.sceneAssignment));
    assert.ok(sceneItems.length > 0, `scene tasks exist with AI marketing ${aiMarketingEnabled}`);
    assert.ok(sceneItems.every((item) => item.prompt.includes("physically plausible")));
    if (aiMarketingEnabled) assert.equal(modePlan.pendingAdjustmentCount, 0);
    else assert.equal(new Set(sceneItems.map((item) => item.sceneAssignment.actionGroup)).size, sceneItems.length);
    const beforeModeImages = imageRequests.length;
    const confirmedCalls = planningCalls;
    const modeGenerated = await post("/api/creation/generate", form({ ...fields, imageCount: modePlan.imageCount, effectivePlan: JSON.stringify(modePlan) }));
    assert.deepEqual(modeGenerated.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], modeGenerated.source);
    assert.equal(imageRequests.length, beforeModeImages + modePlan.imageCount);
    assert.equal(planningCalls, confirmedCalls, "generation reuses the confirmed scene plan in both modes");
    for (const item of sceneItems) assert.ok(imageRequests.slice(beforeModeImages).some((request) => requestTexts(request).some((text) => text.includes(item.prompt))));
    const modeSet = modeGenerated.events.findLast((entry) => entry.event === "complete")?.data.set;
    assert.ok(modeSet, modeGenerated.source);
    const modeSaved = await store.readManifest(modeSet.setId);
    const scene = sceneItems[0];
    assert.equal(modeSaved.items.find((item) => item.itemId === scene.itemId).prompt, scene.prompt);
    await store.saveManifest({ ...modeSaved, items: modeSaved.items.map((item) => item.itemId === scene.itemId ? { ...item, status: "failed", error: "cross-mode repair test" } : item) });
    const beforeModeRepair = imageRequests.length;
    const modeRepaired = await post("/api/creation/repair", form({ ...fields, imageCount: modePlan.imageCount, setId: modeSet.setId, itemId: scene.itemId }));
    assert.deepEqual(modeRepaired.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], modeRepaired.source);
    assert.equal(imageRequests.length, beforeModeRepair + 1);
    assert.ok(requestTexts(imageRequests.at(-1)).some((text) => text.includes(scene.prompt)));
    assert.equal(planningCalls, confirmedCalls);
    if (aiMarketingEnabled) assert.ok(modePlan.items.every((item) => item.enabled !== false));
  }

  await t.test("three twenty-image suites share one analysis and only invalid references need repair", async () => {
    let releaseSecond;
    const firstEnqueued = new Promise((resolve) => { releaseSecond = resolve; });
    batchProbe = { analyses: [], plans: [], firstEnqueued };
    const batch = createCreationMarketingBatchState({ batchId: "batch-verification", count: 3, requestedImageCount: 20 });
    const fields = { imageCount: 20, clientSessionId: "marketing-e2e-batch", marketingBatchId: batch.batchId, marketingBatchSize: 3, marketingBatchPosition: 1, analysisValidated: false };
    const queue = [];
    const batchPlan = async (changes = {}, signal) => {
      const data = form({ ...fields, ...changes });
      if (changes.changedPhoto) data.set("referenceImages", new File([Buffer.concat([Buffer.from(png, "base64"), Buffer.from("different")])], "gloves.png", { type: "image/png" }));
      const response = await fetch(`${baseUrl}/api/creation/plan`, { method: "POST", headers: { Accept: "text/event-stream" }, body: data, signal });
      const source = await response.text();
      const result = events(source).findLast((event) => ["complete", "error"].includes(event.event));
      assert.ok(result, source);
      if (result.event === "error") throw new Error(result.data.message);
      return result.data.plan;
    };
    await runCreationMarketingBatch({ state: batch,
      generatePlan: ({ variationSeed, scheme }) => batchPlan({ variationSeed, marketingBatchPosition: scheme.index }, AbortSignal.timeout(5000)),
      enqueuePlan: async ({ planResult: plan, scheme }) => {
        if (scheme.index === 1) releaseSecond();
        else assert.ok(queue.some(({ schemeIndex }) => schemeIndex === 1));
        assert.equal(plan.imageCount, 20);
        assert.ok(plan.items.every((item) => item.enabled !== false));
        queue.push({ schemeIndex: scheme.index, plan });
      },
    });
    releaseSecond();
    assert.deepEqual(queue.map(({ schemeIndex }) => schemeIndex).sort(), [1, 2, 3], JSON.stringify(batch.schemes));
    assert.equal(batchProbe.analyses.length, 1);
    assert.equal(batchProbe.analyses[0].input[0].content.filter(({ type }) => type === "input_image").length, 1);
    assert.match(batchProbe.analyses[0].input[0].content[0].text, /product_insights\.storyboard_openings/);
    assert.match(batchProbe.analyses[0].input[0].content[0].text, /六图套通常写四步/);
    assert.match(batchProbe.analyses[0].input[0].content[0].text, /先逐格核对功能卖点图中的具体说明和对应局部/);
    assert.match(batchProbe.analyses[0].input[0].content[0].text, /用途事实要写明裸露的具体指尖与屏幕接触/);
    assert.doesNotMatch(batchProbe.analyses[0].input[0].content[0].text, /两步后续/);
    assert.ok(batchProbe.analyses[0].input[0].content.some(({ text }) => text?.includes("每套营销图位：20")));
    assert.match(batchProbe.analyses[0].input[0].content[0].text, /同一购买决策的不同取值集中到同一套内对照/);
    assert.equal(batchProbe.plans.length, 3, JSON.stringify(batchProbe.plans.flatMap(({ context }) =>
      (context.repair_request?.issues || []).map(({ code, sourceIndex }) => ({ code, sourceIndex })))));
    for (const { body, context } of batchProbe.plans) {
      assert.deepEqual(body.text.format.schema.required, ["suite_strategy", "items"]);
      assert.equal(body.input[0].content.filter(({ type }) => type === "input_image").length, 0);
      assert.ok(context.product_insights.confirmedFacts.some(({ id, text }) => id === "runtime" && /45°C/u.test(text)));
      const { plan } = queue.find(({ schemeIndex }) => schemeIndex === context.storyboard_start.slot);
      assert.deepEqual(plan.marketingPlan.quality.functionalRenders.accepted.filter(({ role }) => role === "independent")
        .map(({ focusFactId }) => focusFactId), context.independent_render_focus);
    }
    assert.ok(!batchProbe.plans.some(({ context }) => context.repair_request));
    assert.ok(queue.every(({ plan }) => !plan.marketingPlan.quality.issues.some(({ code }) => code.startsWith("batch-duplicate-"))));
    const repairedPlan = await batchPlan({ variationSeed: "invalid-reference", marketingBatchPosition: 2 });
    assert.equal(repairedPlan.imageCount, 20);
    const repair = batchProbe.plans.find(({ context }) => context.repair_request);
    const drafts = batchProbe.plans.filter(({ context }) => !context.repair_request);
    assert.match(drafts.find(({ context }) => context.variation_seed.endsWith("-1")).context.storyboard_start.opening, /工作台/);
    assert.match(drafts.find(({ context }) => context.variation_seed.endsWith("-2")).context.storyboard_start.opening, /车票/);
    assert.deepEqual(drafts.find(({ context }) => context.variation_seed.endsWith("-3")).context.storyboard_start,
      { slot: 3, sourceIndex: 2, factIds: ["control"] });
    assert.deepEqual(queue.find(({ schemeIndex }) => schemeIndex === 3).plan.marketingPlan.suiteStrategy.primaryFactIds, ["control"]);
    assert.match(repair.context.storyboard_start.opening, /车票/);
    for (const { context } of batchProbe.plans) {
      assert.equal(context.product_insights.storyboardOpenings, undefined);
      assert.equal(context.product_insights.usageScenarios, undefined);
      assert.ok(!JSON.stringify(context.product_insights).includes("用外观特写和真实操作"));
      assert.deepEqual(context.product_insights.marketingRecommendations[0].factIds, ["appearance", "fingers"]);
    }
    assert.deepEqual(repair.context.repair_request.target_item_ids, ["ai-4"]);
    assert.equal(repair.context.repair_request.issues[0].code, "item-invalid");
    assert.ok(JSON.stringify(repair.body).length < JSON.stringify(batchProbe.plans[0].body).length);
    assert.match(repairedPlan.items[3].prompt, /背包拉链/u);
    assert.deepEqual(queue[1].plan.items[4].marketingAssignment.creativeBrief.text_density, "minimal");
    assert.equal(queue[1].plan.items[4].marketingAssignment.creativeBrief.visual_form, "information-layout");

    const callsBeforeRepeat = batchProbe.plans.length;
    const repeat = await batchPlan({ variationSeed: "batch-verification-1" });
    assert.deepEqual(repeat.items, queue[0].plan.items);
    assert.equal(batchProbe.plans.length, callsBeforeRepeat, "identical plan input reuses the earlier response");
    for (const [index, changes] of [
      { marketingBatchId: "new-batch" }, { clientSessionId: "other-session" },
      { productDescription: "另一份商品资料" }, { changedPhoto: true }, { responsesModel: "different-text-route" },
    ].entries()) {
      await batchPlan({ ...changes, variationSeed: `isolation-${index}` });
      assert.equal(batchProbe.analyses.length, index + 2);
    }
    const applied = await batchPlan({ marketingBatchId: "applied", variationSeed: "applied-one", analysisValidated: true });
    assert.equal(applied.marketingPlan.requestTrace.analysis.source, "applied");
    assert.equal(batchProbe.analyses.length, 6);

    batchProbe.failAnalysis = true;
    const failure = { marketingBatchId: "failed-analysis", variationSeed: "failed-analysis-1" };
    await assert.rejects(batchPlan(failure), /HTTP 503/u);
    batchProbe.failAnalysis = false;
    const recovered = await batchPlan(failure);
    assert.equal(recovered.imageCount, 20);
    assert.equal(batchProbe.analyses.length, 8);

    batchProbe.splitInsights = true;
    const noAppliedFacts = {
      marketingBatchId: "applied-roles-without-facts", imageCount: 20, analysisValidated: true,
      productInsights: { confirmedFacts: [] },
    };
    const recoveredPlan = await batchPlan({ ...noAppliedFacts, variationSeed: "analysis-recovery-1" });
    assert.equal(recoveredPlan.imageCount, 20);
    assert.equal(recoveredPlan.marketingPlan.requestTrace.analysis.source, "batch");
    assert.ok(recoveredPlan.productInsights.confirmedFacts.some(({ id }) => id === "runtime"));
    assert.ok(!recoveredPlan.productInsights.confirmedFacts.some(({ id }) => id === "unverified"));
    assert.equal(recoveredPlan.productInsights.marketingRecommendations.length, 1);
    assert.equal(batchProbe.analyses.length, 9, "misplaced facts are recovered from one analyzed response");

    batchProbe.splitInsights = false;
    batchProbe.emptyAnalysis = true;
    const missingFacts = { ...noAppliedFacts, marketingBatchId: "persistent-missing-facts" };
    for (const index of [1, 2, 3]) {
      await assert.rejects(batchPlan({ ...missingFacts, variationSeed: `missing-facts-${index}` }), /可用事实/u);
    }
    assert.equal(batchProbe.analyses.length, 10, "subsequent slots reuse the completed no-facts outcome");
    batchProbe = null;
  });

  const fusionSet = generatedWithNineReferences.events.findLast((entry) => entry.event === "complete").data.set;
  const savedFusionSet = await store.readManifest(fusionSet.setId);
  await store.saveManifest({ ...savedFusionSet, items: savedFusionSet.items.map((item) => item.itemId === fusion.itemId ? { ...item, status: "failed", error: "local fusion repair test" } : item) });
  const fusionRepair = await post("/api/creation/repair", nineReferenceForm({ setId: fusionSet.setId, itemId: fusion.itemId }));
  assert.deepEqual(fusionRepair.events.filter((entry) => ["error", "item_failed"].includes(entry.event)), [], fusionRepair.source);
  assert.ok(requestTexts(imageRequests.at(-1)).some((text) => text.includes(fusion.prompt)));
  assert.equal(imageRequests.at(-1).input.flatMap((entry) => entry.content || []).filter((part) => part.type === "input_image").length, 9);

  await t.test("incomplete fusion is advisory and reaches the image route in its original slot", async () => {
    const fields = { imageCount: 4, targetLanguage: "de", variationSeed: "german-fusion-coverage" };
    const withSources = (extra = {}) => {
      const data = form({ ...fields, ...extra });
      for (let index = 2; index <= 12; index += 1) {
        data.append("referenceImages", new File([Buffer.from(png, "base64")], "source-" + index + ".png", { type: "image/png" }));
      }
      return data;
    };
    const preview = await post("/api/creation/plan", withSources());
    assert.equal(preview.response.status, 200, preview.source);
    const draft = JSON.parse(preview.source).plan;
    const fusionItem = draft.items.find(({ itemId }) => itemId === "ai-2");
    assert.equal(fusionItem.referenceSelection.referenceIndexes.length, 12);
    assert.equal(fusionItem.slotIndex, 2);
    assert.equal(fusionItem.evidenceBlocked, false);
    const fusionWarning = draft.warnings.find(({ code, itemId }) => code === "marketing-quality-functional-render-missing" && itemId === fusionItem.itemId);
    assert.match(fusionWarning.message, /参考图 9/);
    assert.match(fusionWarning.message, /参考图 7/);
    assert.equal(draft.marketingPlan.quality.repairRounds, 2);
    assert.equal(draft.marketingPlan.validation.pendingCount, 0);
    assert.equal(draft.imageCount, 4);
    const before = imageRequests.length;
    const generated = await post("/api/creation/generate", withSources({ effectivePlan: JSON.stringify(draft) }));
    assert.deepEqual(generated.events.filter(({ event }) => ["error", "item_failed"].includes(event)), [], generated.source);
    assert.equal(imageRequests.length - before, 4);
    const saved = generated.events.findLast(({ event }) => event === "complete").data.set;
    assert.ok(saved.items.every(({ status }) => status === "completed"));
    assert.equal(saved.items.find(({ itemId }) => itemId === fusionItem.itemId).slotIndex, 2);

    const { payload } = marketingPlanFixture(4);
    const productInsights = payload.product_insights;
    Object.assign(productInsights.confirmed_facts.find(({ id }) => id === "heat"), {
      text: "图片标注内置发热芯片，五指与手背加热。", reference_indexes: [9],
    });
    const referenceImageRoles = Array.from({ length: 12 }, (_, index) => ({
      index: index + 1, filename: index ? `source-${index + 1}.png` : "gloves.png",
      role: index ? index === 6 ? "scene" : "feature" : "reference-product",
      note: index === 6 ? "冬季骑行场景：黑色加热手套握住车把；英文写即充即戴即走、适用于电动滑板车/摩托/自行车、冬季骑行不再冻手。" : "",
    }));
    const applied = await post("/api/creation/plan", withSources({ analysisValidated: true, productInsights, referenceImageRoles }));
    assert.equal(applied.response.status, 200, applied.source);
    const reusedPlan = JSON.parse(applied.source).plan;
    assert.equal(reusedPlan.marketingPlan.requestTrace.analysis.source, "applied");
    assert.ok(reusedPlan.productInsights.confirmedFacts.some(({ kind, text, referenceIndexes }) =>
      kind === "usage" && referenceIndexes.includes(7) && /充电.*佩戴.*电动滑板车.*摩托车.*自行车/u.test(text)));
    assert.match(reusedPlan.warnings.find(({ code, itemId }) => code === "marketing-quality-functional-render-missing" && itemId === fusionItem.itemId).message, /参考图 7/u);
  });
});
