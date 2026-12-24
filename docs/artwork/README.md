# Artwork for Harbor Studio

**If someone asks what to send an artist, give them both PDFs.** They serve different purposes.

| Document | What to use it for |
| --- | --- |
| [Harbor-Studio-Artist-Brief.pdf](Harbor-Studio-Artist-Brief.pdf) · 2 pages | A quote request and delivery checklist for a speaking character. It includes a proposed paid test, layer names, joints, face drawings and file formats. |
| [BOM-DIA-Artwork-Guide.pdf](BOM-DIA-Artwork-Guide.pdf) · 10 pages | The illustrated example. Pages 2–4 show character parts, 5–7 show scenery, 8–9 show motion and effects, and 10 shows the final composition. [Watch the 16-second film](https://github.com/ShootPara/harbor-studio/releases/download/v1.2.0/BOM-DIA.mp4). |

Send the storyboard, reference art, palette, dimensions, required actions, intended uses and deadline with the PDFs. Specify which views and extras are in scope. The speaking brief is the default for a recurring speaking character. **BOM DIA!** used a shared vector profile, six palettes and six headpieces. Its characters never speak. The labeled breakdowns show how the renderer builds them. There were no original PSDs to extract.

## Instructions for an agent

If the director asks for a usable character, handle the design, file preparation, mapping, test and library placement that your tools support. Start from supplied work. Preserve the originals and any accepted design. Report exactly which steps you verified. A concept image proves the look. A successful second placement proves reuse.

- [Plan the art from the boards](#1-plan-the-art-from-the-boards)
- [Design one repeatable model](#2-design-one-repeatable-model)
- [Build the files](#3-build-the-files)
- [Choose how the character moves](#4-choose-how-the-character-moves)
- [Map expressions and speech](#5-map-expressions-and-speech)
- [Stage and reuse the artwork](#6-stage-and-reuse-the-artwork)
- [Check the result](#7-check-the-result)
- [Run a small example](example.md)

These instructions describe **Harbor Studio 1.2.0**. File naming, design notes and review sheets below are production conventions. Only the documented editor inputs and versioned project operations are machine inputs. The app does not read an arbitrary storyboard, PDF or folder of drawings as a finished rig.

## 1. Plan the art from the boards

Read all panels before drawing. Record explicit direction separately from your assumptions. Pin the character reference, allowed changes, frame rate, intended output, largest close-up, camera movement and any off-screen entrances. Preserve the requested identities, counts, asymmetries, lettering and exclusions. Reuse an existing approved character or set revision when it fits.

Make one row per distinct demand on the art. A second shot of the same view usually needs another placement, not another drawing. Split the row when the silhouette, visible side, costume, occlusion or prop grip changes.

| Panel and time | What must read | Draw once | Animate or vary | Check |
| --- | --- | --- | --- | --- |
| BOM DIA! · [0, 125) | Four distinct guests walking right | Profile, four independently moving legs, paws, hip patch, jungle trail, foreground | Coat and accessory per guest, staggered strides, camera, leaves | Hat stays with Bento. Paws read clearly against the sand. |
| Spring · [125, 312) | Two hosts waiting, four staggered entries | Pool and banks, falls, steam, two more accessories, closed eye, waterline and splash shapes | Mirror hosts, clip submerged bodies, move the waterline, stagger contacts at 151, 182, 213, 244 | Six separate silhouettes. A ripple must not obscure a nearer face. |
| Greeting · [312, 384) | All six resting under the title | Reuse the set and cast. Keep title separate. | Raise and scale the lettering | Read “BOM DIA!” at delivery size. No voices or speaking mouths. |

These are zero-based episode frames at 24 fps. The end is excluded. In the spring shot subtract 125 to get a local frame, so Caju contacts water at local frame 26. See [the original staging](../../production/director/stage.mjs) and [artwork](../../production/director/art.mjs). The prepared show also supplies custom gait, water and effect logic. A new animal illustration needs its own movement plan.

For a new location, sketch the camera's widest and closest framing first. Paint background beyond the widest pan, leave usable floor under feet and fill what the cast hides. Separate far scenery, walkable surface, movable props, foreground occluders, atmosphere and titles. Save a clean set and an assembled frame with the cast. Keep signage with readable text on its own layer. For effects, label the contact point, first visible frame, peak, end and which actor goes in front.

## 2. Design one repeatable model

Start with the most informative view, usually three-quarter for a speaker or profile for a walker. If the director supplied an accepted design, use it directly. For exploratory work, show the assembled pilot before multiplying variants. If authorized to finish autonomously, compare the pilot to the brief yourself and record the choice.

1. **Silhouette.** Draw the character standing at rest with readable gaps between moving parts. Reduce it to the smallest shot size and fill the silhouette in one color. Can you tell who it is, which way it faces and what it holds? Fix the contour before adding texture.
2. **Proportions.** Record crown, eye line, chin, shoulders, hips, soles and accessory anchors on one canvas. Use ratios or pixels. Match height, skull volume, limb lengths and costume seams across views. Turn the form in space. A narrower profile should still have the same skull height.
3. **Color and finish.** Record outline, highlight, main color, shadow, deepest shadow, accent and light direction. Specify line thickness at master size, corners, shading edges and texture density. Carry marks on the part they belong to. Keep cast shadows separate. Test the outline against both light and dark scenery.
4. **Identity.** Record anatomical left and right from the character’s perspective. Mark the side of each patch, pin, scar, prop or inscription. Mirror only when every visible detail survives. Otherwise draw the opposite side or replacement. When several characters share a body, vary readable features before adding detail.
5. **Scale.** Budget pixels for the largest crop. If the head fills 720 output pixels and occupies one third of the source height, allow at least 2160 source pixels vertically before extra camera zoom. A 1920 × 1080 episode does not prescribe the artist’s canvas size.

Keep this information beside the master. For example, Caju’s four coat colors run from `#FFD794` through `#EF9E51` and `#BF643B` to `#883D32`. His identifier is the orange with a leaf. Preserve its position above the ears when the head nods. Do not put that orange on the other five animals.

### A reusable art direction prompt

Substitute the real design facts. Attach the approved reference when the tool accepts it. Request one output per pass. Use an image tool for a design or replacement drawing, a layer-aware tool for PSD assembly and the editor or a validated project operation for animation.

> Draw [character and view] for [panel and action]. Match [reference revision], especially [three silhouette landmarks], [anatomical side detail], [palette], [line weight] and [light direction]. Use a [width × height] transparent canvas. Put the soles at [ground point] and match the eye and shoulder guides. Keep hands clear of the torso. Show [neutral expression and costume]. Leave the background, shadow, labels and guides out of the export.
>
> For a replacement pass, draw only [part] in the same position, covering [hidden overlap] through [angle or gesture]. Preserve the approved outline, scale and all other parts. Return one transparent part and a separate assembled proof.

Inspect the alpha channel and actual pixel dimensions. A painted checkerboard is opaque. If a tool drifts, keep the accepted base and align or redraw the affected piece against it. Do not regenerate the whole cast to fix a single eyelid. In the in-app generator, review a paid request before submitting it. Load saved artwork to resume without another generation.

## 3. Build the files

**Master.** Keep editable native sources. For delivery, make one assembled 8-bit RGB PSD per view with transparent background, uniquely named pixel layers, correct stacking and the neutral combination visible. Render masks, adjustments and complex effects into the individual affected pieces in a delivery copy. Preserve hidden alternatives. A single composite pasted into a PSD cannot expose a covered joint.

**Registration.** Use the same canvas, origin, scale and ground point for every view. Put the feet at bottom center for Harbor. For matching PNG parts export the full canvas, including transparent margins. If the artist supplies trimmed parts, restore each onto the original canvas using its exact top-left offset. Never center each cropped part independently. Square aligned exports simplify facial overlays.

| Artist file stem | Harbor view key | Screen direction |
| --- | --- | --- |
| `front` | `front` | Toward camera |
| `three-quarter-screen-right` | `right` | Three-quarter toward screen right |
| `profile-screen-right` | `profile` | Side toward screen right |
| `back` | `back` | Away from camera |
| Extra three-quarter and profile | `left`, `leftProfile` | Screen left, when needed |

For each stem supply the PSD and a matching `-reference.png` that shows the assembled neutral pose. Also supply `mouth-contact-sheet.png` for a speaker and `notes.txt` for identity, rights/credits, asymmetries, intended bends, shared drawings and exceptions. Use short view keys for batch PNG filenames. **Import set** matches the end of the filename. A file ending in `profile-screen-right.png` can be read as `right`. Export `caju-profile.png` or map it individually.

**Breakdown.** Group by movement. For a person, separate head, neck, torso, hips, upper arms, forearms, hands, thighs, shins and feet. For a quadruped, split fore/hind and near/far legs and paws where independent motion is needed. Keep ears, tails, hats and straps separate if they need secondary motion. Use names such as `head_base`, `upper_arm_L`, `forearm_L`, `hand_L_relaxed`, `hand_L_open` and `hand_L_point`. Preserve IDs and names across revisions.

- Paint past the elbow, shoulder, hip and neck pivot. Round the hidden end under the neighboring piece. Rotate through the storyboard extremes. Fix holes and double outlines in the art.
- Leave a clean face under swappable eyes, brows and mouth. Include open and closed eyes for each visible side. A profile can omit the hidden eye. Keep the brows independent. Hide variants at the layer itself and check parent group visibility.
- Match the neutral file to its reference PNG after reopening the actual delivery PSD. Toggle each variant by itself. Compare alpha edges over contrasting colors. Record the structure, pixel sizes, pivot positions and tested motions. Keep labels on the proof only.

### When the agent is making the PSD

1. Inventory the actual pixel sources. For each leaf record its name, parent, stacking position, canvas offset, visibility and replacement role. Keep this inventory beside the original files as working notes. It is not a Harbor import manifest.
2. Write an assembled layer tree with a PSD-capable tool. The [PSD review fixture](../../production/psd-review.test.mjs) demonstrates how to write named pixel layers with offsets and hidden groups using `ag-psd`. Use separate canvases for the artwork on each leaf. Keep the visible composite as the preview, outside the moving layer stack. Harbor reads the layers and skips the composite.
3. Reopen the file with a layer reader. Compare the names, count, bounds and visibility against the inventory. Composite the visible leaves again and compare them with the reference. Hide the arm and confirm the torso underneath is complete. Enable each alternate mouth with the rest layer hidden and check the jaw position.
4. Test the actual file in Rig when available. The [frame-sequence PSD encoder](../../packages/export/src/psd.ts) makes one visible frame and hides later frames. That is useful for cels. A character master needs multiple visible parts forming one pose. If only flat drawings are available, identify the parts still needing separation or repainting.

## 4. Choose how the character moves

| Material and goal | Route | What you get |
| --- | --- | --- |
| One assembled transparent drawing | Library → Import artwork → Type **image** → choose the view → Accept artwork | Position, scale, rotation, hold, sway and lean. Register a second view for turns. |
| Body and detachable parts for simple movements | Import the body, select it, then **Build cutout** | Live controls for up to two arms, two single-segment legs and one head per registered view. |
| Named PSD layers, a bent elbow, a four-legged gait or a moving tail | **Rig** → **+ Image** → select PSD | Slots and editable bones. Author and bake the selected motion for the shot. |
| A new four-view character with mapped facial artwork | Library → **Create character** → Concept → Views → Face parts → Review → Add to shot | An image actor. Map limbs separately. Locally supplied art works here. All four body views must be accepted. |
| An exact hand-drawn transition | **Draw cel** → whole actor → **Sequence** | Time-limited replacement drawings. Test the frames on either side of the exposure. |

### Simple cutout

Export a body **without** the detached parts. Derive single-piece arm or leg PNGs from the master if the simple control is sufficient. Keep the segmented originals. In **Build cutout**, select the registered view, load one matching transparent part, set **Pivot** at the joint and click the endpoint at the hand or sole. For the head, set the neck pivot. Use **Test rotation**, then **Apply to shot**. Repeat for every used view.

The back-to-front draw order is rear arm, rear leg, front leg, body, head, front arm. **Front arm** enables Wave and Point, **Head** enables Nod, and both legs on the same view enable Walk. Check the current facing before placing an action. These are drawing roles. A near arm can be anatomically left or right. If you need a different stacking order, more joints or four independent feet, use Rig.

### Layered PSD

1. Start in an empty test shot with **Create a rig** for a new actor. For an existing actor, select it and choose **Rig**. Check the target first. Importing into a populated rig adds layers.
2. Choose **+ Image** and the PSD. Use **Match the PSD**, **Import them hidden** for alternatives, and **Groups → Become bones** for a prepared hierarchy. **Auto-rig** infers a humanoid skeleton from naming and overlap. For a capybara set the unusual joints yourself. A group center rarely coincides with the desired joint.
3. In Setup, check slot order, bone parenting and pivots. For Caju, parent the face, ears and orange to the head. Put the far legs behind the torso, the near legs in front and the hip patch above the hind leg. Test the paws individually, then the head. Hidden alternatives start inactive.
4. In Animate, author a short cycle. Check the last-to-first join and planted feet. **Use in shot** retains the rig document and renders the selected performance for playback. Version 1.2.0 supports one active baked facing per actor, up to **two seconds and 32 MiB per bake**. Other registered cutout views can still move. Keep separate source animations and test a different bake on an independent instance.
5. For revised pixels, use **Update PSD**, inspect the matches, remap renamed layers, select only intended replacements and compare the preview. Import genuinely new parts separately. **Apply selected** supports Undo. Re-bake and publish a new revision deliberately. Keep the source PSD outside the project archive too.

The custom capybara renderer also clips submerged bodies and times spray and ripples. Importing a PSD cannot assign that behavior. For an original cast plan separate wet poses, foreground water and timed effects, or scope a custom renderer separately. Do not declare an arbitrary image to be a built-in `capybara`.

## 5. Map expressions and speech

The PSD importer preserves layers. **Speech readiness comes from the view’s facial mappings.** Export registered transparent PNG overlays from the master. For each view, combine all visible eyes for one state into a single eyes overlay, and do the same for brows. Keep individual anatomical layers in the PSD. Remove those features from the underlying body, head or bake if overlays will provide them.

| Master layer | Batch PNG suffix | Visual test |
| --- | --- | --- |
| `mouth_X_rest` | `-X.png` | Relaxed rest, visible by default |
| `mouth_A_closed` | `-A.png` | Firm M/B/P closure |
| `mouth_B_narrow` | `-B.png` | Teeth close together |
| `mouth_C_open` | `-C.png` | Moderate opening |
| `mouth_D_wide` | `-D.png` | Widest vowel |
| `mouth_E_round` | `-E.png` | Rounded opening |
| `mouth_F_pucker` | `-F.png` | Pursed lips |
| Optional `mouth_G_teeth_lip`, `mouth_H_tongue` | `-G.png`, `-H.png` | F/V and L when the design supports them |
| `eye_L_open`, `eye_R_open` and closed variants | `-neutral.png`, `-blink.png` | One aligned pair per state, or the visible eye only |
| Separate brow layers or repositioned copies | `-neutral.png`, `-raised.png`, `-lowered.png` | Brows move without taking the eyes with them |

Open **Draw cel → Register views**. Choose the view, then Mouth, Eyes or Brows. Import each channel separately, align it on the base and choose **Apply views**. For a batch, the last filename token selects the shape. Use `mira-mouth-D.png`, not `mouth_D_wide.png`. Keep eye and brow exports in different folders. In **Create character**, use square transparent face files. This path accepts at most 4096 pixels per side and 24 MiB per source image.

Check `mouthShapes` for X and A–F in **each speaking view**, `eyeShapes` for neutral/blink and `browShapes` for neutral/raised/lowered. All seven mouth keys need actual image sources, even when two intentionally use the same drawing. Back views omit the face. Test a blink and jaw opening while nodding. If the head moves inside a baked sequence, inspect overlay alignment throughout. A dedicated cel can override a mapped part. Check existing holds before replacing a correct overlay.

## 6. Stage and reuse the artwork

**In the editor.** Use **Actor → + Action** to preview supported motion. Set travel once and check feet against a fixed floor mark. Keep a clean character instance. Select **Publish → Publish to library**. In another shot open **Library → Place**. Save actions or sets separately when they need to be reused. Publishing a character here means saving to the director’s asset library.

**Through MCP.** Follow [the live editor guide](../../production/HOST.md) and the current `tools/list` schema. The studio bridge and the underlying OpenBone editor have different operations. There is no Studio v1 command to turn an arbitrary PSD into a rig in one call. Use the Rig UI for PSD import or prepare registered PNGs and a [version 1 plan](example.md). Do not ask the director to perform setup the available tools can handle.

1. Read `studio_status` and `studio_inspect`. Check the project, shot, library, actor IDs, current revision, locks and existing artwork. Use `studio_library` to look up pinned assets first. Keep unrelated work intact.
2. For new mapped art, use `studio_plan` with `dryRun: true` and the smallest merge. Review the result. Submit the real edit with a fresh request ID and current revision. Preserve existing views and cutout maps if updating an actor. Nested maps can be replaced as a unit. Send embedded image data, never a local path in `src`.
3. Read back the result. For a still, use `studio_render` with preset `frame`, shot ID and local frame. For timing, render a review and poll `studio_status` for completion. Inspect the pixels. `studio_preview` previews a checkpoint.
4. To keep a clean reusable actor, call `studio_capture` with type `character`, project and shot IDs, actor ID, expected revision, request ID, library ID, new asset ID, name and revision. This excludes shot keys, clips, cels and attachments. Capture an `action` separately for a complete clip or an authored range.
5. Confirm the library record, then use `studio_place` with library ID, asset ID, pinned asset revision, a fresh instance ID and destination shot. Include the current project ID, expected revision and a fresh request ID. Reinspect before each write. Reuse a request ID only to retry an identical request after a lost reply.

Keep prepared shows in [Director Mode](../../production/DIRECTOR.md) separate from new artwork intake. A library character does not automatically become a casting option in **Make a short**.

## 7. Check the result

Use an isolated test project for experiments. As a first 48-frame test at 24 fps, hold the neutral pose, rotate or lift one limb, blink, swap a mouth if speaking, then return to neutral. Check each used angle, the most extreme pose, a cut, a loop boundary and the tightest camera crop. Review at playback speed as well as frame by frame.

| Symptom | First correction |
| --- | --- |
| Double arm or mouth | Hide the baked-in copy on the underlying layer. Check cel overrides. |
| Part jumps or changes size | Restore the shared canvas and crop offsets. Verify view key, origin and registration. |
| Joint opens or limb crosses the face | Repair hidden paint, move the pivot or correct stacking. |
| Walk missing or sliding | Check both leg mappings on the active view, then travel, stride, speed and duplicate position keys. |
| Speech missing in profile | Check X and A–F on that view. Verify suffixes, alpha and alignment. |
| Loop disappears on a turn | Inspect the baked facing and the other view’s own controls. |
| Revision conflict or missing source | Reinspect and reconcile changes. Keep the last working revision and identify the missing item. |

Finish with a second placement, save, reopen and verify that changing the new instance leaves the first intact. Report the artwork files, editable project, asset IDs and revisions, views and actions tested, review frames, remaining gaps and assumptions. Distinguish an exported proof from a tested library character.

**Implementation references.** [Character creation](../../apps/editor/src/artwork.js), [PSD import](../../apps/editor/src/psd-import.ts), [PSD updates](../../apps/editor/src/psd-review.ts), [cutout controls](../../apps/editor/src/actions.js), [face mapping](../../apps/editor/src/drawings.js), [rig handoff](../../apps/editor/src/rig.tsx), [rendering and starters](../../production/visual.mjs), [plan merges](../../production/plan.mjs), [validation](../../production/storage.mjs) and [library operations](../../production/commands.mjs). See also [visual editing](../../production/VISUAL.md) and [the project contract](../../production/CONTRACT.md).
