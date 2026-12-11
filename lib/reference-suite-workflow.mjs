import { runWithConcurrency } from "./limited-concurrency.mjs";
import { readSubjectFacts, planReferencePage, reviewReferencePage } from "./reference-suite-planner.mjs";
import { addReferenceBlendMargins, applyReferenceEdits, buildReferenceEditPng, constrainReferenceRepairRegions, finalizeReferencePage, mapReferenceRegion, prepareReferenceCanvas, previewReferenceImage, restoreReferenceSubjectPlacement } from "./reference-suite-render.mjs";
import { isFatalUpstreamError } from "./upstream-fatal-error.mjs";

export async function generateReferenceSuite({ set, designs, subjects, visionConfig, width, height,
  maxSubjectImages = subjects.length, useEditMask = false, store, concurrency, delay, session, scope, gates, waitForSlot, releaseSlot, generatePage }) {
  const { facts, params: { targetLanguage: language, format } } = set;
  const lease = gates.acquireScope(session, scope, delay);
  try {
    await store.setPhase(set.id, "analyzing_subjects");
    const [catalog, subjectPreviews] = await Promise.all([
      readSubjectFacts({ config: visionConfig, facts, subjects, language }),
      Promise.all(subjects.map(subject => previewReferenceImage(subject))),
    ]);
    await store.setPhase(set.id, "processing_pages");
    await runWithConcurrency(designs, concurrency, async (design, index, controls) => {
      const taskId = set.id + "-" + index;
      let claimed = false;
      try {
        if (controls.getAbortReason()) throw new Error(controls.getAbortReason());
        await waitForSlot(session, taskId, scope, { maxParallelTasks: concurrency, isActive: () => !controls.getAbortReason() });
        claimed = true;
        await store.setPageStage(set.id, index, "planning");
        if (controls.getAbortReason()) throw new Error(controls.getAbortReason());
        const layout = await planReferencePage({ config: visionConfig, design, catalog, subjectPreviews, maxSubjectImages, language });
        const { design: canvas, frame } = await prepareReferenceCanvas({ design, width, height });
        const mapRegions = regions => regions.map(region => mapReferenceRegion(region, frame));
        const editRegions = addReferenceBlendMargins(mapRegions(layout.editRegions), frame, width, height);
        const mappedLayout = { ...layout, editRegions,
          protectedRegions: mapRegions(layout.protectedRegions), blocks: mapRegions(layout.blocks) };
        const indexes = subjects.length <= maxSubjectImages
          ? [...new Set([...layout.subjectIndexes, ...subjects.keys()])]
          : layout.subjectIndexes;
        const inputSubjects = indexes.map(i => ({ image: subjects[i], sourceIndex: i }));
        const reviewDesign = await previewReferenceImage(canvas, 1280);
        const generateCandidate = async (pageLayout, issues = []) => {
          if (controls.getAbortReason()) throw new Error(controls.getAbortReason());
          const mask = useEditMask ? await buildReferenceEditPng({
            design: canvas.buffer, editRegions: pageLayout.editRegions, textRegions: pageLayout.blocks,
            protectedRegions: pageLayout.protectedRegions, frame,
          }) : null;
          await store.setPageStage(set.id, index, "waiting_turn");
          const granted = await gates.waitForTurn(session, scope, delay, { isActive: () => !controls.getAbortReason() });
          if (!granted || controls.getAbortReason()) throw new Error(controls.getAbortReason());
          await store.setPageStage(set.id, index, "awaiting_image");
          if (controls.getAbortReason()) throw new Error(controls.getAbortReason());
          const buffer = await generatePage(pageLayout, { design: canvas, subjects: inputSubjects, issues, mask });
          return { buffer, preview: await previewReferenceImage({ buffer }, 1280) };
        };
        const reviewEdit = async (candidate, pageLayout) => {
          const edit = {
            design: canvas.buffer, image: candidate.buffer, editRegions: pageLayout.editRegions, textRegions: pageLayout.blocks,
            protectedRegions: pageLayout.protectedRegions, frame, width, height,
          };
          const primarySubject = pageLayout.subjectIndexes.length === 1 ? subjects[pageLayout.subjectIndexes[0]] : null;
          const restored = await restoreReferenceSubjectPlacement({ ...edit, subject: primarySubject?.buffer });
          const image = restored || await applyReferenceEdits(edit);
          const preview = await previewReferenceImage({ buffer: image }, 1280);
          const assessment = await reviewReferencePage({ config: visionConfig, design: reviewDesign, candidate: preview,
            generated: restored ? preview : candidate.preview, subjectPreviews, layout: pageLayout, language });
          return { image, ...assessment };
        };
        const candidate = await generateCandidate(mappedLayout);
        let result = await reviewEdit(candidate, mappedLayout);
        const corrections = result.aligned && result.issues.length
          ? constrainReferenceRepairRegions(mappedLayout.editRegions, result.repairRegions, frame) : [];
        const repairLayout = { ...mappedLayout, editRegions: [...mappedLayout.editRegions, ...corrections] };
        if (corrections.length) result = await reviewEdit(candidate, repairLayout);
        if (!result.aligned || result.issues.length) {
          const retryLayout = result.aligned ? repairLayout : mappedLayout;
          const issues = result.aligned ? result.issues : [
            "Restore image 1's exact framing, inset margins, subject placement, and panel alignment before applying the local replacement.",
            ...result.issues,
          ];
          const repair = await generateCandidate(retryLayout, issues);
          result = await reviewEdit(repair, retryLayout);
        }
        if (!result.aligned) throw new Error("候选图的取景或分格与参考底稿无法对齐" +
          (result.issues.length ? "：" + result.issues.join(" ") : ""));
        if (result.issues.length) throw new Error("成品核对未通过：" + result.issues.join(" "));
        await store.setPageStage(set.id, index, "finalizing");
        const buffer = await finalizeReferencePage({ image: result.image, width, height, format });
        await store.finish(set.id, index, { buffer, subjectIndex: layout.subjectIndexes[0] });
      } catch (error) {
        if (isFatalUpstreamError(error.message)) controls.abortRemaining(error.message);
        await store.finish(set.id, index, { error: error.message });
      } finally { if (claimed) releaseSlot(session, taskId, scope); }
    });
  } catch (error) {
    await store.failUnfinished(set.id, error.message);
  } finally { gates.releaseScope(lease); }
}
