# Tradebilia requirements

## Existing application

Preserve the existing React, Express, tRPC, database, marketplace adapters, trade flow, categories, design, and repository history. This document records the requirements affected by the current repair; it is not a replacement specification for unrelated features.

## Visual identity and market use

A newly completed Sports Card comparison must return one final visual identity decision: **Match**, **No Match**, or **Inconclusive**. The visual panel must display that decision independently of the final pricing destination. Explanatory difference wording must not produce a second conflicting visual identity decision.

Same-identity holder style, label layout, extra non-conflicting descriptive label text, framing, cropping, and lighting are presentation differences, not material conflicts. Different card identity, number, actual issue year, grader, grade, designation, signature, printing, edition, set, lot, or graded/raw state remain material blockers. Missing, malformed, contradictory, or failed deciding evidence must remain inconclusive and cannot be admitted through a high metadata score.

Sports Card box product-format/type labels alone must not hard-exclude a candidate. Box and Wax Box use the same canonical format in scoring and metadata comparison; different format/type labels remain soft descriptions for visual review. Apply the user's pre-1994 wax-box naming convention as matching policy, not as proof of contents, a seal, or authentication. A cropped panel photo or box-bottom wording does not prove a detached piece is sold. The deciding visual reviewer must separately establish the same offered product and compatible contents, or a genuine identity/contents conflict. Unresolved contents and unsupported form-only negative decisions receive a bounded independent review and remain Inconclusive if not resolved; never turn them into a fabricated Match. Explicit sealed-state, authentication/BBCE, grading, identity, quantity and financial safeguards remain intact.

For Sports Cards / Unopened Product, when both target and candidate have explicit certification-company evidence, treat both Factory Sealed comparison values as **Yes**, overriding original No and Unknown/missing values. Apply this shared paired rule in metadata, deterministic filtering, native scoring, initial and every rebuilt retry prompt, and actual market-use flow. Preserve originals and label the certification-derived interpretation; do not rewrite inventory, provider facts, or the candidate-independent signed target. One-sided or uncertain certification does not seal the other side. Company equality, actual opened/unsealed/resealed/broken-seal or empty/loose-product evidence, FASC, grading, contents, quantity, identity and financial rules remain independent. Award only the existing five seal points once; certification-derived sealing alone never creates a visual Match or valuation permission.

Use the same structured decision through Sports Card sources, including eBay Active, eBay Sold-Comps, and Goldin. Preserve it across DTOs, candidate display, signed source facts, verification, market normalization, and valuation. Normalization must preserve verified optional source facts such as listing type and endpoint so a valid approval is not lost during reconstruction. Client-supplied changes cannot create server identity approval or change signed evidence.

A verified matching completed sale within 365 days may enter valuation subject to existing financial and identity safeguards. Matching older completed sales belong to Historic Market Context, not current value. Active listings remain current-market context, never completed-sale valuation. Comics Original Art retains its existing no-visual-comparison policy. Legacy records may keep their compatibility handling; they must not be shown as new final AI decisions without an actual response.

## Marketplace retrieval and metadata

Successful eBay Active retrieval must retain and display every unique listing through the existing population ledger, including held candidates; overlapping query observations must not inflate the listing count. A capped top-level selection is not the full display population. Text-evidence helpers must receive normalized candidates, not asserted raw provider objects. Unsupported object-valued metadata is not identity evidence and must not erase valid neighboring manufacturer or grade facts.

Preserve OPC/O-Pee-Chee equivalence and the Basketball/Hockey-only adjacent-season-year exception. Genuine manufacturer, sport, identity, grading, lot, and other material conflicts remain excluded from market use. Listing visibility does not itself establish a visual match, Current Market Context admission, or completed-sale valuation.

For those qualified seasons, both structured-year and title-only candidates must avoid a false year hard hold. Use the actual season evidence in the native single-card, set, and unopened-product scorer, awarding the existing year weight once; preserve a missing provider Year as Unknown and display the full season as soft title evidence. A separately declared outside-season original year or contrary original season range remains a conflict, including nested year aliases and arrays. Explicit nonqualifying sport remains authoritative. Keep the existing visual score threshold and candidate-count caps unchanged: metadata eligibility is not proof that a row was selected or visually matched.

## Safety and delivery

Every non-trivial correction requires automated regression coverage. Double-check the real route, signed transport, normalization, valuation, and rendered UI, not only a narrow helper. Do not write to the shared database, run migrations or seeds, switch repositories, push to public GitHub, publish, or change production domains for this repair. Save a dated, checked, unpublished WebDev checkpoint; the user decides when to publish.
