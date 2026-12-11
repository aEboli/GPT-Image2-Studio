# creation-listing-agent Specification

## Purpose
TBD - created by archiving change add-creation-listing-agent. Update Purpose after archive.
## Requirements
### Requirement: Listing output uses SKU subjects for variants and quantity
The system SHALL generate one parent listing draft for the Creation set, using distinct sellable SKU subjects as variant metadata and quantity evidence. If no SKU subjects exist, the system SHALL generate one main-product listing draft.

#### Scenario: Creation set has SKU subjects
- **WHEN** a Creation set manifest contains three `skuSubjects`
- **THEN** the Listing Agent generates one parent listing draft
- **AND** the draft preserves the three SKU subjects as variant metadata
- **AND** the draft title does not fall back to `1 Pack` when the subjects indicate three complete sellable units

#### Scenario: Creation set has no SKU subjects
- **WHEN** a Creation set manifest has no distinct SKU subjects
- **THEN** the Listing Agent generates one main-product listing draft

### Requirement: Listing generation degrades when generated images fail

Listing Agent SHALL attach the readable completed images of the requested Creation set as visual inputs to the configured model. File names, image captions, and planned items alone MUST NOT count as visual inputs. The agent SHALL keep each attachment associated with its manifest item ID and use specific, demonstrated primary use scenes to guide the listing when relevant and allowed by the platform. Image artwork alone MUST NOT establish measurements, material, performance, or safety claims. The draft SHALL record its actual evidence mode and fall back to product inputs and manifest metadata when no generated image can be read.

#### Scenario: Relevant generated images are available

- **WHEN** the Creation set has readable completed images
- **THEN** the Listing Agent attaches those pictures to the generation request
- **AND** the saved draft marks `evidenceMode` as `image-backed` if all completed pictures are readable and `mixed` if some are unreadable

#### Scenario: The completed images clearly demonstrate a primary use scene

- **WHEN** the attached images primarily show the product being used in a specific scene and the scene is relevant to shoppers
- **THEN** the generation instructions require that specific use in the title where platform rules allow it
- **AND** the generation instructions require the relevant selling points, description, search terms, and equivalent multilingual titles to use the same scene
- **AND** an observation can support a scene term during local cleanup only if it refers to attached image IDs

#### Scenario: Generated images fail

- **WHEN** all generated images for a Creation set fail or are unavailable for reading
- **THEN** the Listing Agent generates a conservative draft from the product inputs and saved metadata
- **AND** the saved draft marks `evidenceMode` as `input-only` and includes a warning that generated images were unavailable

### Requirement: Listing fields obey strict length limits
The system SHALL enforce a maximum of 500 characters for every generated field and every generated bullet item.

#### Scenario: Model returns overlong copy
- **WHEN** the model returns a title, description, backend search terms, selling point, pain point, keyword item, or bullet longer than 500 characters
- **THEN** the validator rejects or rewrites the output
- **AND** the final visible draft does not show any generated field or bullet over 500 characters

### Requirement: Listing drafts are reviewable and exportable
The system SHALL display listing drafts in Creation record details and SHALL provide copy and export actions without exposing local absolute paths or secrets.

#### Scenario: User reviews generated listings
- **WHEN** listing drafts exist for a Creation set
- **THEN** the Creation record detail shows each listing draft with title, selling points, pain points, five bullets, description, backend search terms, keyword buckets, package dimensions, product dimensions, evidence mode, warnings, and missing information
- **AND** package dimensions and product dimensions appear after keyword buckets at the bottom of the Listing

#### Scenario: User exports listing drafts
- **WHEN** the user exports listing drafts
- **THEN** the app downloads a structured JSON file for the selected Creation set
- **AND** each newly generated exported draft retains `packageDimensions`, `productDimensions`, and their Simplified Chinese counterparts
- **AND** the export excludes API keys and local absolute paths

### Requirement: Creation Mode supports direct Listing generation for every platform
The system SHALL allow Listing generation for all 19 canonical platforms and legacy manifests. Each request SHALL resolve the saved platform and locale, use that platform's Listing policy, and return one directly usable draft without publishing to any marketplace or changing the Creation image result.

#### Scenario: User enables Listing Agent before generation
- **WHEN** the user enables the Listing Agent switch before generating a Creation Mode set
- **THEN** the system attempts to generate a Listing draft after the Creation set finishes
- **AND** Listing generation does not block or fail the image-generation workflow

#### Scenario: User runs Listing Agent from a saved record
- **WHEN** the user opens a saved Creation set record and starts Listing generation
- **THEN** the system generates or rewrites a Listing draft for that selected set
- **AND** the generated draft is saved with the Creation set manifest

#### Scenario: User generates Listing for a supported platform
- **WHEN** the user enables Listing generation or starts it from a saved Creation record
- **THEN** the system uses that record's resolved platform, locale and current Listing policy
- **AND** platform-specific guidance changes the generated content rather than the outward field structure
- **AND** Listing failure does not turn a usable image set into a failed set

#### Scenario: User generates Listing for a legacy or unknown platform record
- **WHEN** platform metadata is missing or cannot be resolved
- **THEN** the system uses the conservative universal content policy
- **AND** it still returns the same old-style Listing field contract

### Requirement: Platform policies produce different content without changing fields
The system SHALL keep one versioned Listing policy for each canonical platform and SHALL use platform-specific title emphasis, conversion order, search intent, locale guidance and field content. Platform rules SHALL NOT rename, remove or reorder the shared outward fields. The existing title-through-keyword field order SHALL remain stable, followed by `packageDimensions` and `productDimensions` in that order.

#### Scenario: Title includes quantity but excludes dimensions
- **WHEN** an Amazon US Listing draft is generated from product input with a known quantity and dimension
- **THEN** the title begins with the quantity
- **AND** the title does not include size, dimensions, weight, hook size, model specs, or measurement values
- **AND** remaining title terms prioritize core search terms, long-tail terms, traffic terms, and descriptive terms

#### Scenario: Keyword output is generated
- **WHEN** backend search terms and keyword buckets are generated
- **THEN** backend search terms are non-empty and include relevant core, long-tail, traffic, and descriptive terms
- **AND** keyword buckets include exact, long-tail, traffic, and descriptive groups
- **AND** keywords are deduplicated case-insensitively
- **AND** competitor brand terms and unsupported claims are removed

#### Scenario: Two platforms receive the same product facts
- **WHEN** the same normalized product source is generated for two different canonical platforms
- **THEN** their prompts include different platform policy instructions
- **AND** their resulting field content may differ according to those policies
- **AND** both results expose identical shared field names and bilingual structure, including the two appended dimension fields

#### Scenario: Low-evidence platform policy is used
- **WHEN** a platform lacks reliable public evidence for an exact rule
- **THEN** the policy uses conservative writing guidance
- **AND** no validation or review state blocks the generated draft

### Requirement: New Listing drafts use the old-style bilingual field contract

The system SHALL request the old-style Listing contract with English content and German `deDisplay` and Simplified Chinese `zhDisplay` translations for every successfully generated or explicitly test-mocked Listing. After a real upstream response is parsed as a usable Listing object and normalized, the system SHALL retain and display the resulting draft as `completed` even when local field, bilingual, dimension, weight, content, provenance, length, or policy validation finds differences from that contract. A usable Listing object SHALL be a non-null, non-array JSON object with at least one non-empty known Listing content field at the top level or under `zhDisplay`. Local validation SHALL NOT discard, fail, retry, or prevent persistence of a successfully generated Listing. Existing output normalization and sanitization MAY transform public content without blocking the draft. If the first real response is empty, malformed, non-object, or lacks recognizable Listing content, the system SHALL make one retry for the Listing JSON shape. A failed real request, timeout, or second empty, malformed, non-object, or unrecognized Listing response SHALL NOT create a Listing draft.

#### Scenario: A new Listing is generated

- **WHEN** the model returns a parsed JSON object with old-style Listing fields
- **THEN** English content is stored in the available top-level old-style fields
- **AND** German content is stored in available `deDisplay` fields and Simplified Chinese content in available `zhDisplay` fields
- **AND** package dimensions precede product dimensions in display, full copy, and export when both fields are present
- **AND** the status is `completed`

#### Scenario: Local contract validation finds differences

- **WHEN** a parsed and normalized Listing differs from local bilingual, dimension, weight, provenance, content, length, or policy validation expectations
- **THEN** the system retains the generated draft as `completed`
- **AND** it does not return a Listing generation validation error
- **AND** it does not replace the response with a mock or deterministic Listing

#### Scenario: A response without Listing content is retried

- **WHEN** the first model response is empty, malformed, non-object, or has only unrecognized or empty fields
- **THEN** the system makes one additional upstream request that asks for the required Listing JSON shape
- **AND** it does not use local draft-validation findings as retry instructions

#### Scenario: A second response without Listing content fails

- **WHEN** the retry response is empty, malformed, non-object, or has no non-empty recognized Listing content
- **THEN** the system returns an explicit non-success error
- **AND** it does not normalize that response into a `completed` draft

#### Scenario: Low-risk terms are removed from generated content

- **WHEN** normalization finds an unsupported low-risk concrete attribute, material, color, shape, construction, mode, or use-context term
- **THEN** the system removes that term from public Listing fields before returning the draft
- **AND** empty search terms or keyword entries do not make the generation fail

#### Scenario: Blocking claim terms are removed from generated content

- **WHEN** a normalized Platform V1 response contains an unsupported compatibility, certification, ranking, social-proof, medical, safety, warranty, material, performance, price, discount, refund, or competitor-comparison match
- **THEN** the system removes the matched content from public Listing fields before returning the draft
- **AND** it preserves a match whose rule permits exact evidence and whose exact evidence exists in the source
- **AND** the matched keyword or claim does not cause Listing generation to fail

#### Scenario: Explicit test mock mode is used

- **WHEN** a test directly enables the explicit mock mode
- **THEN** the mock uses the old-style bilingual field contract including package and product dimensions
- **AND** a real request failure never enables that mode implicitly

#### Scenario: A historical draft without dimension fields is opened

- **WHEN** a completed stored draft predates the two dimension fields
- **THEN** the reader fills the missing response fields from corresponding set-level physical dimension evidence when available
- **AND** if the historical buyer-facing copy contains component-labeled product dimensions whose complete numeric-unit tokens exist in the source product evidence, the reader presents those dimensions as concise component groups in English and Simplified Chinese
- **AND** it does not concatenate an ambiguous sequence of detached Length and Width measurements or infer component pairings from their order
- **AND** it provides explicitly marked numeric estimates for dimension types without corresponding evidence
- **AND** display, copy and export receive package dimensions followed by product dimensions
- **AND** the historical stored draft is not rewritten automatically

#### Scenario: A historical V2 draft is opened

- **WHEN** a stored draft uses `buyerObjections`, `highlights` or `searchTerms`
- **THEN** the reader maps historical values for display, copy and export without rejecting the draft
- **AND** the historical stored draft is not rewritten automatically

#### Scenario: An old service returns a dimensionless success payload

- **WHEN** the browser receives a successful Listing generation response with missing English or Simplified Chinese dimension or weight fields
- **THEN** the browser accepts the response into current frontend state as a completed generation
- **AND** it does not report that the response must be discarded or that the service must be restarted

#### Scenario: A sourced package measurement has fewer than three axes

- **WHEN** package, packaging, packed, shipping, carton, color-box, outer-box, or visible package-box source evidence supplies only a length or a length and width
- **THEN** the system retains every supplied axis in order and derives only the missing package axes
- **AND** English and Simplified Chinese `packageDimensions` display length x width x height in the selected unit mode
- **AND** neither field receives `Estimated:` or `预估：`
- **AND** the completion does not make an accepted Listing retry, fail, or enter review

#### Scenario: Package evidence is absent

- **WHEN** no traceable package-scoped physical evidence exists, whether or not the usable Listing response supplies numeric package axes
- **THEN** the system supplies an `Estimated:` / `预估：` three-axis package dimension
- **AND** it retains a complete upstream tuple as accepted Listing content while adding the estimate marker or formatting it for the selected unit mode
- **AND** it bases a generated or completed estimate on available product dimensions, category, material, package contents, visible package-form evidence, and reference comparison-size evidence instead of a single generic size
- **AND** the estimate does not create another upstream request or reject the Listing

#### Scenario: An upstream package tuple has no traceable source evidence

- **WHEN** a usable Listing response contains an unmarked one-, two-, or three-axis `packageDimensions` value but no traceable package-scoped measurement exists in the Creation source
- **THEN** the system preserves a complete supplied tuple or completes a partial tuple to length x width x height
- **AND** it marks the English and Simplified Chinese package fields with `Estimated:` and `预估：`
- **AND** the marker and completion do not retry, fail, review, or prevent persistence of the accepted Listing

#### Scenario: A historical package value is incomplete

- **WHEN** a stored completed Listing contains a one- or two-axis `packageDimensions` value
- **THEN** the read response completes it to length x width x height using the same source-aware rules
- **AND** the stored Listing draft remains unchanged

### Requirement: Listing generation completes without validation or review gates

The system SHALL make one upstream model request for Platform V1 and MAY make exactly one additional request only when the first response cannot be parsed as a usable Listing object. It SHALL NOT perform validator-driven retries, manual review, `needs-review`, failed rewrite gates, status-based copy/export blocking, or local acceptance failures after a usable Listing response is normalized. After parsing and normalization, it SHALL remove unsupported low-risk evidence terms and every unsupported match from the blocking claim rules, then SHALL repair an emptied required title or description from remaining safe public content, a sanitized source product identity, or a neutral product identity. It SHALL accept local validation differences in title length, Bullet format, pain-point form, bilingual content or counts, keyword population, dimensions, weights, provenance, and policy content. If the real model request, timeout handling, two response-shape attempts, parsing, or normalization cannot produce a usable Listing response, the system SHALL return an explicit generation error and SHALL NOT create a mock or deterministic replacement Listing. Missing required API configuration SHALL remain an explicit configuration error.

#### Scenario: Model returns usable old-style JSON

- **WHEN** the first or retry model response can be parsed as a usable Listing object and normalized into a Listing draft
- **THEN** the system returns the normalized, sanitized, and minimally repaired draft as `completed`
- **AND** no local validator review or rejection occurs
- **AND** no second Platform V1 model request occurs after a usable first response

#### Scenario: Local validation differs from the response

- **WHEN** the parsed model response would previously fail an old-style or V2 local validation rule
- **THEN** the system returns the normalized draft as `completed`
- **AND** the validation result does not produce an upstream retry or a generation error

#### Scenario: Unsupported low-risk terms are recoverable

- **WHEN** the model response contains low-risk concrete attributes, materials, colors, shapes, construction details, modes, or use contexts that are absent from traceable source evidence
- **THEN** the system removes those terms from public Listing content
- **AND** it returns the remaining usable draft as `completed` without another model request

#### Scenario: Compatibility claim is recoverable

- **WHEN** a Platform V1 response contains an unsupported phrase such as `compatible with ...`, `works with every ...`, `兼容...`, or an equivalent configured compatibility match
- **THEN** the system removes the complete matched compatibility phrase in that language
- **AND** it returns the remaining direct response as `completed` without another model request
- **AND** it does not return `content contains unsupported claim "compatibility claim"`

#### Scenario: Blocking claim cleanup empties required text

- **WHEN** blocking-claim cleanup empties an English or Chinese title or description
- **THEN** the system fills the field from remaining safe same-language content, a sanitized source product identity, or `Product` / `商品`
- **AND** the cleanup does not cause Listing generation to fail
- **AND** the system does not reconstruct the removed claim or invent a replacement fact

#### Scenario: Non-critical formatting differs from the prompt target

- **WHEN** the normalized response uses a shorter title, legacy or non-unique Bullet labels, a non-five Bullet count, interrogative pain-point copy, unequal bilingual list counts, empty keyword buckets, unmarked estimates, incomplete non-package physical fields, or unmatched source-dimension tuples
- **THEN** the system returns the draft as `completed`
- **AND** none of those format differences produces a generation error

#### Scenario: Model request or parsing fails

- **WHEN** the upstream returns a rate limit, server error, timeout, or two empty, malformed, non-object, or unrecognized Listing responses
- **THEN** the system returns an explicit non-success error
- **AND** it does not return a mock, deterministic fallback or `completed` draft

#### Scenario: Model content fails acceptance

- **WHEN** two parsed model responses are empty, non-object, malformed, or contain no non-empty recognized Listing field
- **THEN** the system returns an explicit non-success error describing the unusable Listing response
- **AND** it does not return a mock, deterministic fallback or `completed` draft

#### Scenario: Regeneration fails for a record with an existing Listing

- **WHEN** a record already has `listingDrafts` and a regeneration request fails for an upstream or parsing error
- **THEN** the API returns the generation error
- **AND** the existing stored `listingDrafts` are not overwritten by mock, deterministic, partial, or empty output

#### Scenario: User copies or exports a completed draft

- **WHEN** any old-style draft is visible
- **THEN** single-field copy, full copy and structured export are available directly
- **AND** those actions do not inspect validation, review or access-gate state

### Requirement: All newly generated Listing content is brand-free
The system SHALL remove brand names, trademarks, store names, seller names and platform names from every English and Chinese content field. This requirement SHALL apply to accepted model outputs and explicitly test-mocked outputs as a product output transformation, not as a platform claim or review workflow.

#### Scenario: Source data contains prohibited identity terms
- **WHEN** product input, SKU data, reference notes or manifest text contains a prohibited identity term
- **THEN** source processing excludes the term from model-ready product facts
- **AND** the prompt instructs the model not to output it

#### Scenario: Generated output contains a prohibited identity term
- **WHEN** accepted model content or explicitly test-mocked content contains a prohibited identity term
- **THEN** the shared sanitizer removes or neutrally rewrites it before the draft is returned
- **AND** the final English and Chinese content fields do not contain the term
- **AND** the draft remains a direct `completed` result rather than entering review

#### Scenario: Platform metadata is retained
- **WHEN** a draft is saved for a named platform
- **THEN** canonical platform ID and policy version may remain in non-content metadata
- **AND** the platform name does not appear in any Listing content field or Chinese counterpart

### Requirement: Platform V1 non-title Listing fields provide complete objective information

The system SHALL instruct platform V1 generation to make `sellingPoints`, `painPoints`, `fiveBullets`, `description`, `backendSearchTerms`, `keywordBuckets`, and their Simplified Chinese counterparts complete, distinct, useful, natural, buyer-facing, and evidence-backed. The prompt SHALL prohibit internal workflow language, unsupported competitor comparisons, blocking claims, question-and-answer pain points, duplicate decision points, and unsupported outcomes. Count, label, sentence-form, bilingual-count, and keyword-population rules SHALL remain generation quality targets rather than direct-response failure gates. Before returning a usable response, the system SHALL remove unsupported low-risk evidence terms and every unsupported match from the configured blocking claim rules. A blocking-claim keyword, phrase, or emptied keyword field SHALL NOT reject the response.

#### Scenario: Evidence supports multiple non-title decision points
- **WHEN** Platform V1 product evidence contains at least four distinct supported facts or buyer-decision relationships
- **THEN** the prompt requests four to five distinct selling points and three to four declarative pain-point entries when limits permit
- **AND** each requested item connects supplied facts to supported buyer relevance without unsupported praise

#### Scenario: Buyer-visible copy does not expose internal workflow language
- **WHEN** Platform V1 generation instructions are built
- **THEN** they prohibit parent-listing, saved-record, supplied-configuration, reference-label, source-evidence, selected-quantity, and confirmed-selection narration
- **AND** they request natural storefront language in both languages

#### Scenario: Interrogative model output remains usable
- **WHEN** a Platform V1 model response contains an English or Chinese pain point with a question mark, rhetorical question, or interrogative opening
- **AND** the minimum bilingual shape remains after claim sanitization
- **THEN** the sentence form alone does not cause a generation error
- **AND** the direct model response is returned without a deterministic or mock replacement

#### Scenario: Bullet guidance divides supported facts by responsibility
- **WHEN** a Platform V1 prompt is built
- **THEN** it requests exactly five unique, product-relevant lead labels rather than the former fixed label script
- **AND** it assigns primary value, differentiating feature, use context or fit, supplied specification or construction, and variant, quantity, or package clarity to distinct bullets

#### Scenario: Description uses supported facts without padding
- **WHEN** evidence and platform limits permit a fuller description
- **THEN** the prompt organizes product identity, intended context, supported value, relevant details, selection guidance, and package contents as connected natural prose
- **AND** it prohibits repeated padding, provenance narration, and content beyond the applicable hard limit

#### Scenario: Image-only identifiers remain qualified
- **WHEN** a model, core, SKU, or variant identifier appears only as visible text or a reference annotation
- **THEN** the prompt permits describing it only as a visible marking
- **AND** it prohibits presenting it as a confirmed option without structured product or SKU evidence

#### Scenario: Search terms and keyword buckets have distinct coverage
- **WHEN** backend search terms and keyword buckets are generated
- **THEN** the prompt assigns exact category phrases, supported attribute long tails, broader directly relevant categories, and supported descriptive phrases to distinct search surfaces
- **AND** it excludes competitors, unsupported claims, irrelevant traffic terms, duplicates, and internal workflow terminology

#### Scenario: English and Chinese non-title fields correspond
- **WHEN** the bilingual Platform V1 prompt is built
- **THEN** it requests corresponding item counts, order, facts, quantities, units, buyer relevance, and proof
- **AND** normalization or claim removal may leave different list counts without rejecting an otherwise usable response

#### Scenario: Product evidence is insufficient for recommended completeness
- **WHEN** the source cannot support a direct benefit, category-friction response, recommended item count, or target length
- **THEN** the prompt instructs the model to state only the supplied attribute, return fewer entries, or shorten the content
- **AND** it prohibits duplication, invented technical outcomes, competitor comparisons, and generic filler

#### Scenario: Selling points explain why and where the product is useful
- **WHEN** product evidence supplies multiple differentiating features and directly supported buyer relevance
- **THEN** the prompt asks every selling point to identify one supplied feature, explain its practical relevance, and include concrete supplied proof
- **AND** it prohibits isolated labels, generic adjectives, and cross-field paraphrases

#### Scenario: Pain points resolve real category friction
- **WHEN** the exact product category and supplied evidence support a specific shopping or use friction
- **THEN** the prompt requests the friction, supplied product response, and supporting feature or specification in one natural declarative entry
- **AND** question form remains a quality target rather than a direct-response failure gate

#### Scenario: Comparative failure is unsupported
- **WHEN** generated copy says or implies that competitors fail or that this product is better than alternatives without exact comparative evidence
- **THEN** the system removes the configured unsupported-comparison match from the final public content
- **AND** the comparison does not cause the remaining normalizable direct response to fail

#### Scenario: Comparative failure is implied through a generic competitor class
- **WHEN** generated copy says that most alternatives, typical products, standard models, ordinary products, or an equivalent Chinese competitor class lacks, struggles, leaves a problem, or offers only a limitation
- **AND** exact comparative evidence is absent
- **THEN** the system removes the configured unsupported-comparison match before returning the response
- **AND** it does not fail the Listing solely because of that comparison

#### Scenario: Five bullets follow Amazon-style buyer decisions
- **WHEN** a Platform V1 prompt is built
- **THEN** it requests five unique product-relevant uppercase English lead labels followed by colons
- **AND** a different Bullet count or label format in the direct response does not alone cause a generation error

#### Scenario: Model reuses the legacy fixed Bullet script
- **WHEN** five bullets use the complete former `PRODUCT TYPE`, `PACK DETAILS`, `VISIBLE DETAILS`, `SPECIFICATIONS`, and `PACKAGE CONTENTS` label set
- **AND** the minimum bilingual shape remains after claim sanitization
- **THEN** the label choice alone does not cause a generation error
- **AND** the direct response is returned without a deterministic or mock replacement

#### Scenario: Deterministic fallback has buyer-decision evidence
- **WHEN** the model response is unavailable or fails a non-recoverable parsing or shape condition
- **AND** bounded buyer-decision evidence contains otherwise usable supported facts
- **THEN** the system returns an explicit generation error
- **AND** it does not convert that evidence into a deterministic or mock Listing

#### Scenario: English fallback receives localized product evidence
- **WHEN** an English Listing request fails for a non-recoverable upstream, parsing, or shape condition and the saved evidence contains Simplified Chinese
- **THEN** the system returns the generation error without constructing localized fallback copy
- **AND** no translated, generic, deterministic, or mock Listing is saved

#### Scenario: Fallback preserves the parent identity over a generic SKU title
- **WHEN** a failed request supplies a trusted parent `productName` and a generic SKU subject title
- **THEN** neither identity is used to construct a fallback Listing
- **AND** the caller receives the original generation error

### Requirement: Listing dimensions distinguish sourced facts from estimates
Every newly generated Listing SHALL provide package and product physical dimensions. The system SHALL reproduce corresponding explicit source dimensions without changing their factual meaning. When corresponding evidence is absent, it SHALL provide a conservative numeric estimate and SHALL mark the English value with `Estimated:` and the Simplified Chinese value with `预估：`. Product dimensions MUST NOT be presented as sourced package dimensions. Image pixel resolution MUST NOT be treated as a physical product or package dimension.

#### Scenario: Product dimensions are supplied but package dimensions are absent
- **WHEN** source product facts contain a physical product length, width, height, depth or diameter but no explicit packaging, packed, carton, color-box or outer-box dimensions
- **THEN** `productDimensions` reproduces the supplied physical dimension facts without an estimate marker
- **AND** `packageDimensions` contains a numeric conservative estimate marked `Estimated:`
- **AND** `zhDisplay.packageDimensions` contains the same estimate marked `预估：`

#### Scenario: Both dimension types are supplied
- **WHEN** source facts explicitly identify both product dimensions and package dimensions
- **THEN** both output fields reproduce the corresponding sourced values
- **AND** neither field relabels the other dimension type

#### Scenario: Neither dimension type is supplied
- **WHEN** source facts provide no physical product or package dimensions
- **THEN** both fields contain conservative numeric estimates
- **AND** both English values use `Estimated:` and both Simplified Chinese values use `预估：`

#### Scenario: Unit mode is selected
- **WHEN** Listing generation receives metric, imperial or both as the dimension unit mode
- **THEN** sourced and estimated dimension fields follow that selected mode
- **AND** the dimensions remain within the shared 500-character field ceiling

### Requirement: Listing drafts expose sourced or estimated weight fields

Every newly generated or explicitly test-mocked Listing SHALL contain non-empty `packageWeight` and `productWeight` strings and matching Simplified Chinese fields under `zhDisplay`. Explicit package/gross/shipping weight evidence SHALL populate `packageWeight`; explicit product/net/item weight evidence SHALL populate `productWeight`. When the corresponding evidence is absent, the system SHALL preserve a valid upstream numeric estimate when one is supplied; otherwise it SHALL generate a conservative product-aware numeric estimate derived from available category, construction/material, size, quantity, and package-context signals. The English field SHALL start with `Estimated:` and the Chinese field SHALL start with `预估：` for either estimated path. Weight fields SHALL follow the selected metric, imperial, or both unit mode and SHALL NOT be placed in the title.

#### Scenario: Product weight is supplied and package weight is absent
- **WHEN** source facts contain a product or net weight but no package, gross, packed, or shipping weight
- **THEN** `productWeight` reproduces the supplied weight in the selected unit mode without an estimate marker
- **AND** `packageWeight` contains a numeric conservative product-aware estimate marked `Estimated:`
- **AND** `zhDisplay.packageWeight` contains the same estimate marked `预估：`

#### Scenario: Package and product weights are supplied
- **WHEN** source facts explicitly identify both weight types
- **THEN** each field reproduces its corresponding source weight
- **AND** package weight is not copied into product weight or vice versa

#### Scenario: Neither weight type is supplied
- **WHEN** source facts provide no traceable weight value
- **THEN** both weight fields contain numeric estimates derived from the available product category, construction/material, size, quantity, and packaging signals
- **AND** the estimates are not required to equal one global constant across different product profiles
- **AND** both English values use `Estimated:` and both Chinese values use `预估：`

#### Scenario: Upstream supplies a valid estimated weight
- **WHEN** the parsed Listing contains a numeric `Estimated:` or `预估：` weight and no corresponding explicit source evidence exists
- **THEN** normalization preserves that estimate and does not replace it with the default baseline

#### Scenario: Historical Listing predates weight fields
- **WHEN** a completed stored Listing lacks one or more weight fields
- **THEN** the read response fills the missing fields from set-level weight evidence or the same product-aware estimate function
- **AND** the stored historical Listing is not rewritten automatically

#### Scenario: Weight is copied or exported
- **WHEN** a Listing is displayed, copied as full text, or exported as structured JSON
- **THEN** package dimensions and package weight appear in one package specification section
- **AND** product dimensions and product weight appear in one product specification section
- **AND** each section places dimensions before weight in English and Simplified Chinese
- **AND** structured JSON retains `packageDimensions`, `packageWeight`, `productDimensions`, and `productWeight` as independent fields with matching Simplified Chinese fields
- **AND** no combined display string replaces those source fields

### Requirement: Dimension evidence is label-scoped and tuple-complete
The system SHALL associate sourced package and product dimensions only with a non-negated clause containing the corresponding label and physical length tuple. Every unmarked generated dimension tuple SHALL match a complete corresponding source tuple, including every axis and any displayed unit conversion; sharing one numeric token SHALL NOT establish provenance.

#### Scenario: Package evidence is explicitly absent beside product dimensions
- **WHEN** source text says package dimensions are not provided and separately supplies product dimensions
- **THEN** the product tuple is accepted only as product evidence
- **AND** package dimensions remain an explicitly marked estimate

#### Scenario: A generated tuple changes sourced axes
- **WHEN** source evidence is `10 x 5 x 3 cm` and a generated field contains `10 x 999 x 999 cm`
- **THEN** validation rejects the generated field
- **AND** matching the first numeric token does not satisfy provenance

### Requirement: Dimension validation uses length units and the shared field ceiling
Dimension unit-mode validation SHALL count only physical length units, and every English and Simplified Chinese package or product dimension field SHALL remain within the shared 500-character ceiling on every generation path.

#### Scenario: Weight accompanies one length system
- **WHEN** both-unit mode receives `20 cm, 2 lb` without an imperial length
- **THEN** validation reports the missing imperial length system

#### Scenario: Legacy Platform V1 returns an overlong dimension
- **WHEN** an English or Simplified Chinese dimension field exceeds 500 characters
- **THEN** the Platform V1 response is rejected before it is returned or stored

### Requirement: Historical grouped dimensions retain every axis
The historical read compatibility layer SHALL recognize grouped `N x N [x N] unit` dimensions with a shared trailing unit and SHALL retain every axis while deriving concise component groups. It SHALL change only the read model and SHALL NOT rewrite stored history.

#### Scenario: Component dimensions share trailing units
- **WHEN** historical evidence contains `Main body: 194 x 35 mm; Keeper: 46 x 34 mm`
- **THEN** the hydrated display retains `194 x 35 mm` and `46 x 34 mm`
- **AND** neither leading axis is discarded

### Requirement: Listing review exposes unresolved generation context
Creation record details SHALL render non-empty Listing `warnings` and `missingInfo` after the public copy fields so reviewers can distinguish generated copy from unresolved evidence gaps.

#### Scenario: A saved Listing contains warnings and missing information
- **WHEN** the user opens that Listing in Creation record details
- **THEN** each non-empty warning and missing-information item is visible
- **AND** the fields remain excluded when their arrays are empty

### Requirement: Listing titles exclude internal part numbers

Newly generated and regenerated Listing drafts SHALL exclude internal product part numbers, SKU part numbers, and reference-only identifiers from `title` and `zhDisplay.title`. The generation prompt SHALL prohibit these identifiers in both titles, and normalization SHALL deterministically remove candidates derived from structured product and SKU sources before the completed draft is returned. This cleanup SHALL NOT remove or rewrite SKU IDs, reference filenames, associations, non-title Listing fields, or stored historical drafts.

#### Scenario: Product name contains an internal part number

- **WHEN** the source product name is `电动仿生米诺鱼饵 F4J16` and a generated response includes `F4J16` in both titles
- **THEN** the completed English `title` and Simplified Chinese `zhDisplay.title` do not contain `F4J16`
- **AND** the remaining product identity is retained and normalized without stray separators

#### Scenario: SKU metadata contains a reference-only identifier

- **WHEN** a SKU subject supplies an internal ID or reference filename containing a part-number token
- **THEN** the Listing prompt identifies that token as prohibited title content
- **AND** post-response normalization removes the token from both titles if the model returns it
- **AND** the SKU subject ID and reference filename remain available for internal association

#### Scenario: Historical Listing is opened

- **WHEN** a stored historical Listing title already contains an internal part number
- **THEN** merely opening or exporting that historical record does not rewrite the stored draft

#### Scenario: Part-number cleanup empties a generated title

- **WHEN** a generated title contains only a structured part number, including a compound identifier such as `F4J-16`
- **THEN** the system removes the complete identifier without leaving a numeric fragment
- **AND** it repairs the empty title from a sanitized source product identity or `Product` / `商品`

### Requirement: Listing claim filtering separates ordinary attributes from qualification-sensitive performance terms

The system SHALL treat sourced ordinary product attributes such as portable design and USB charging as usable Listing facts rather than configured blocking claims. These ordinary attributes SHALL still be removed from public English and Simplified Chinese Listing fields when they are absent from traceable source evidence. The evidence gate SHALL recognize configured conservative English and Simplified Chinese equivalents for these ordinary attributes. The system SHALL remove qualification-sensitive high-power, high-brightness, and waterproof wording and configured equivalents from every public V1 and V2 English and Simplified Chinese Listing field even when ordinary product text repeats that wording, because the system has no verified qualification-evidence object. Removing any such content SHALL NOT retry, reject, or replace an otherwise usable Listing response.

#### Scenario: Sourced ordinary attributes remain usable

- **WHEN** traceable English or Simplified Chinese source evidence supplies portable design or USB charging
- **THEN** the corresponding configured English and Simplified Chinese ordinary attribute may remain in public Listing content
- **AND** the attribute is not removed as a qualification-sensitive claim

#### Scenario: Unsupplied ordinary attribute remains unsupported

- **WHEN** a model response introduces portable design or USB charging without traceable source evidence
- **THEN** the unsupported concrete attribute is removed from English and Simplified Chinese content by the factual evidence gate
- **AND** it is not retained merely because the term is outside the qualification-sensitive list

#### Scenario: Qualification-sensitive performance wording is removed

- **WHEN** any public V1 or V2 Listing field contains high-power, high-brightness, waterproof, or a configured equivalent
- **THEN** the system removes the complete matched wording from English and Simplified Chinese content
- **AND** ordinary product text repeating the wording does not bypass the rule
- **AND** the remaining usable response is returned without another model request

### Requirement: Listing deadlines include response body consumption

Listing 上游请求的超时 SHALL 覆盖连接、响应头和正文读取，并在成功或失败后释放计时器。

#### Scenario: Provider sends headers and stalls the body
- **WHEN** 提供方先返回响应头但正文读取超过请求期限
- **THEN** 上游读取被取消且任务返回明确超时错误
- **AND** 不无限等待正文

### Requirement: Listing request protocol follows the configured endpoint

Listing Agent SHALL send a Responses API request when the configured endpoint is `responses` and SHALL send a Chat Completions request with a `messages` array when the configured endpoint is `chat/completions`.

#### Scenario: Chat Completions Listing generation

- **WHEN** a Listing request uses `endpointPath = chat/completions`
- **THEN** the upstream request contains `messages[0].role = user`
- **AND** the request contains Chat Completions `response_format.json_schema`
- **AND** the request does not depend on a Responses-only `input` field

### Requirement: Listing generation includes complete German translations

The system SHALL request and preserve a `deDisplay` object alongside existing Listing content and `zhDisplay` for every platform and generation entry point. German translations SHALL cover title, selling points, pain points, five bullets, description, backend search terms, all keyword buckets, package dimensions and weight, product dimensions and weight, warnings, and missing information. Translations SHALL preserve source facts, numeric values, list correspondence, and German characters without changing the selected marketplace. Existing nonblocking acceptance of usable model responses SHALL remain in effect.

#### Scenario: Generate and reload a trilingual Listing

- **WHEN** a model returns Listing content with German and Chinese translations
- **THEN** normalization, sanitization, persistence, reload, and supported schema conversion preserve the complete `deDisplay` mapping
- **AND** German umlauts and ß remain readable

#### Scenario: Historical Listing lacks German

- **WHEN** the system reads a historical draft without `deDisplay`
- **THEN** existing content remains available without an automatic model request or invented German content
- **AND** explicit regeneration requests German translations using the new contract

### Requirement: Listing 模型输入精简并保留关键证据

系统 SHALL 为 Listing 模型构建独立的精简输入，保留商品事实、SKU 数量与变体、尺寸重量及其来源或估算状态、语言单位、必要图片证据和内容限制。系统 MUST NOT 向模型重复提交整套画图 slots/items 规划或等价重复图片证据。完整本地来源 SHALL 继续用于归一化和内容校验，英文、德文、中文草稿契约 SHALL 保持一致。

#### Scenario: 已完成套图包含庞大的冻结计划
- **WHEN** 套图 effectivePlan 包含完整 slots 和 items，且已生成图片有对应证据元数据
- **THEN** 模型只收到 Listing 所需的事实投影和去重证据
- **AND** 本地原始计划、SKU 数量、完整尺寸轴、重量与禁用词边界得以保留
- **AND** 代表性大计划 fixture 的 source 序列化字符数至少减少 70%

#### Scenario: 图片全部失败
- **WHEN** 套图没有完成图片
- **THEN** 精简输入仍包含商品输入和必要的计划证据，并保留 input-only 标记及未知信息
- **AND** 系统不编造实际图片已经证明的事实

### Requirement: 所有 Listing 入口共享服务端有界并发与活动去重

同一服务进程的所有 Listing 入口 SHALL 共用上游活动请求上限为 3 的调度器，槽位 SHALL 持有至响应体消费与请求收尾完成。同套图、相同来源及模型配置的活动请求 SHALL 合并等待，不重复生成或保存。排队时间 MUST NOT 消耗单次上游请求截止时间。取消一个等待者 MUST NOT 中断仍有其他等待者的执行；取消与异常 SHALL 正确释放资源。

#### Scenario: 多页面同时生成不同套图
- **WHEN** 两个页面或自动/手动入口同时请求不同套图的 Listing
- **THEN** 最多三个 Listing 上游请求活动，其他请求保持可观察的等待状态
- **AND** 已占满三个槽位时，至少一个活动请求收尾后后续请求才能提交

#### Scenario: 相同 Listing 请求重复到达
- **WHEN** 同套图、来源和模型配置相同的请求在执行期间重复到达
- **THEN** 调度器复用同一活动执行并向仍连接的调用方返回同一结果
- **AND** 日志和响应不暴露原始认证信息

#### Scenario: 排队请求失去所有等待者
- **WHEN** 一个尚未开始的任务的所有调用方断开连接
- **THEN** 该任务不向上游发出 POST，后续有效任务仍能继续

### Requirement: Listing 临时限流共享冷却且重试预算有界

系统 SHALL 保留 Listing 上游的状态、错误码和有效 Retry-After，区分明确临时限流与认证/额度问题。明确临时拒绝 SHALL 在共享冷却后有限重试，单条 Listing 的参数兼容、格式修复和限流恢复合计 SHALL 最多产生 2 次上游 POST。冷却期间 MUST NOT 提交队列后续项。系统 MUST NOT 自动重放状态未知或已经收到部分回答的请求。

#### Scenario: 上游明确临时限流
- **WHEN** 上游明确返回临时限流并提供有效 Retry-After
- **THEN** 所有 Listing 等待至该提交时间后才可再次请求
- **AND** 当前条最多在剩余 POST 预算内恢复一次

#### Scenario: 429 正文表示额度耗尽
- **WHEN** 上游返回 429 且明确错误码或正文表示账号额度耗尽
- **THEN** 系统保留额度原因并停止本批剩余提交，不将其作为普通短暂并发限流循环重试

### Requirement: Listing 仅为标题增加西班牙语法语意大利语和波兰语

系统 SHALL 在现有 Listing 生成请求中增加 `titleTranslations` 对象，其中 `es`、`fr`、`it`、`pl` 分别为英文标题对应的自然西班牙语、法语、意大利语和波兰语译文。新增译文 SHALL 仅覆盖标题，并遵守既有标题的产品事实、数量、品牌、内部编号、尺寸规格和宣称限制。英文顶层字段、德文 `deDisplay`、简体中文 `zhDisplay`、其他 Listing 字段、目标平台、市场、调度和既有可用响应的非阻断接收方式 MUST 保持现有行为。系统 MUST NOT 为新增四种语言请求完整 Listing 或另行发起四次翻译请求。

#### Scenario: 任一既有入口生成新 Listing

- **WHEN** 用户通过任一现有 Listing 入口和现有 legacy、V1 或 V2 契约发起生成
- **THEN** 同一上游请求的提示词和结构化 schema 要求返回 `titleTranslations.es`、`titleTranslations.fr`、`titleTranslations.it`、`titleTranslations.pl` 四个标题字符串
- **AND** 新增四种语言不包含卖点、痛点、五点描述、商品描述、搜索词、关键词、尺寸重量、警告或缺失信息译文
- **AND** 原有英德中内容、平台规则及生成请求数量保持现有行为

#### Scenario: 标题译文经过清理保存和重新读取

- **WHEN** 模型返回四种新增语言的标题译文
- **THEN** 归一化、必要的旧式契约兼容、内容清理、保存和重新读取保留对应的 `titleTranslations` 值
- **AND** 西班牙语、法语、意大利语和波兰语的重音及特殊字符保持可读
- **AND** 译文不泄露源数据中的内部编号、不引入禁用品牌或无依据的新产品事实
- **AND** 非标题字段不因新增标题语言而改变

#### Scenario: 旧记录或可用响应缺少新增译文

- **WHEN** 历史草稿或可用模型响应没有 `titleTranslations` 或缺少其中某种语言
- **THEN** 系统继续保留并使用现有 Listing 内容
- **AND** 不以英文、德文或中文冒充缺失译文，不自动调用模型补译
- **AND** 缺失新增标题译文不触发额外重试或新的验收阻断
- **AND** 用户明确重新生成时请求新的标题语言契约

### Requirement: Platform V1 Listing 标题优先呈现有依据的核心商品词

系统 SHALL 按已解析的平台顺序和限制生成标题，优先呈现准确核心商品词，并从有依据的差异属性、数量、变体和相关使用场景中择要表达。标题 SHALL 使用目标语言自然组织，并依据产品事实表达买家价值。推荐长度 SHALL 作为写作指导。系统 SHALL 接受包含完整商品信息的自然短标题，并在同一次请求的标题转换中完成禁用词、内部编号和风险主张的清理。可用响应 SHALL 输出为 `completed`。

#### Scenario: 核心商品词靠前

- **WHEN** 来源提供明确的商品身份和多个有依据的属性
- **THEN** 提示要求按平台顺序尽早呈现核心商品词
- **AND** 按相关性选择差异属性和使用场景，合并同义及重复信息

#### Scenario: 证据较多但标题已完整

- **WHEN** 来源包含至少六项独立证据，模型返回少于 120 字符且商品信息完整的英文标题
- **THEN** 系统保留清理后的自然标题并直接返回可用草稿
- **AND** 其他 Listing 字段可独立承载相应详细信息

#### Scenario: 推荐长度大于自然标题长度

- **WHEN** 模型标题较短且已表达核心商品词与主要差异
- **THEN** 标题转换按已生成标题完成事实与风险清理
- **AND** 该标题独立于卖点、五点、痛点、描述和关键词字段的补长候选

#### Scenario: 平台限制要求精简

- **WHEN** 已解析的平台提供字符或 UTF-8 字节标题上限
- **THEN** 提示明确要求全部标题遵守相应限制
- **AND** 信息选择优先保留商品身份和最有区分度的已证实属性

#### Scenario: 来源支持的买家价值可进入标题

- **WHEN** 来源明确支持差异功能及其直接相关的使用价值
- **THEN** 模型可在商品词之后简洁表达该功能或价值
- **AND** 每项主张受对应证据和风险规则约束

#### Scenario: 手动卖点为空而套图资料有证据

- **WHEN** 手动商品描述和卖点为空，套图提供可追溯的结构、场景或使用资料
- **THEN** 提示使用有来源角色的去重证据选择标题信息
- **AND** 存疑或缺失信息按未知信息处理

#### Scenario: 翻开指尖有结构证据

- **WHEN** 来源只明确支持拇指与食指翻开后露出指尖操作手机
- **THEN** 提示要求使用对应的指尖开口结构描述
- **AND** 触屏面料能力须由对应功能资料支持

#### Scenario: 事实清理后标题为空

- **WHEN** 风险和身份清理移除了标题的全部可读内容
- **THEN** 系统通过现有安全商品身份路径修复标题
- **AND** 可用草稿经同一次响应转换后返回

#### Scenario: 非标题字段表达有依据的价值

- **WHEN** 卖点、痛点、五点或描述包含有依据的功能与使用价值
- **THEN** 各字段执行对应事实与风险规则
- **AND** 可用响应直接返回

#### Scenario: 标题使用无依据的具体属性或场景

- **WHEN** 模型加入来源不支持的具体属性、结构、颜色、材质或使用场景
- **THEN** 系统通过已有事实校验清理已识别的无依据内容
- **AND** 可用响应直接返回

#### Scenario: 生成服务失败

- **WHEN** Listing 请求因上游错误失败
- **THEN** 系统返回实际错误
- **AND** 现有草稿保持可用

### Requirement: 普通商品前缀经品牌清理后保留核心搜索词

系统 SHALL 将 `Heated`、`Rechargeable` 等受支持的普通商品描述前缀作为商品词处理，并在同词被来源明确声明为品牌或被用户列入禁用词时执行明确身份与禁用规则。

#### Scenario: 加热手套名称以大写普通词开头

- **WHEN** 商品名称为 `Heated Gloves` 且来源支持加热功能
- **THEN** 普通前缀推断保留 `Heated` 核心商品词
- **AND** 输出标题可使用 `Heated Gloves`

#### Scenario: 普通前缀被明确禁用

- **WHEN** 来源明确将某词声明为品牌或用户在 `forbiddenTerms` 中禁用该词
- **THEN** 标题清理执行该明确限制
- **AND** 普通商品前缀集合的成员资格服从明确限制

### Requirement: 全部 Listing 标题语言执行本地化风险清理

系统 SHALL 对 `title`、`deDisplay.title`、`zhDisplay.title` 和 `titleTranslations.es/fr/it/pl` 应用标题写作限制。促销、免费配送及主观排名的常见本地化短语 SHALL 被移除，认证、医疗、安全、兼容、性能及其他已有风险规则 SHALL 按对应证据条件处理。清理 SHALL 使用词或完整短语边界，并保留可读的正常商品内容、数量和语言字符。

#### Scenario: 七语标题包含主观排名或配送促销

- **WHEN** 任一标题包含其语言中的最佳、销量第一或免费配送等常见表达
- **THEN** 系统移除完整匹配的风险短语
- **AND** 其余可读商品内容作为同一次请求的标题结果返回

#### Scenario: 标题包含须按证据处理的主张

- **WHEN** 某语种标题包含对应已配置认证、医疗、安全、兼容或性能规则的表述
- **THEN** 系统执行该规则的证据条件和完整短语清理
- **AND** 清理结果纳入可用草稿

#### Scenario: 普通商品事实与本地字符保留

- **WHEN** 来源支持加热、充电或可翻开指尖，标题使用自然当地表达及重音字符
- **THEN** 风险清理保留对应正常商品事实、数量和可读语言字符
- **AND** 保存、读取和导出保留清理后的各语言标题
