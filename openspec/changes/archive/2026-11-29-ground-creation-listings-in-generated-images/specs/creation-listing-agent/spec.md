## MODIFIED Requirements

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
